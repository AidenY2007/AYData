// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts/proxy/ERC1967/ERC1967Utils.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title AYDataEngine
/// @notice Educational decentralized-storage demo engine. Tracks client
/// file uploads, node fragment claims, and Merkle-proof verification
/// rounds. Not intended for production use.
///
/// Deployed behind a UUPS proxy (ERC1967Proxy) — all state (files, nodes,
/// balances-of-record, round data) lives in the PROXY's storage, so the
/// admin can upgrade the logic (this implementation contract) without
/// losing any existing state. See contracts/scripts/deployProxy.js and
/// contracts/scripts/upgrade.js.
contract AYDataEngine is Initializable, OwnableUpgradeable, UUPSUpgradeable {
    // Admin-adjustable economic parameters (see setSignupCollateral,
    // setClientFileFee, setAwardAmount below). Defaults are set in
    // initialize() below, NOT via inline field initializers — inline
    // initializers only run in a constructor, which never executes against
    // a proxy's storage, so they'd silently leave these at zero.
    uint256 public signupCollateral;
    uint256 public clientFileFee;
    uint256 public awardAmount; // AYD units (18 decimals)

    uint256 public constant ADMIN_CUT = 0.2 ether;
    uint256 public constant SLASH_AMOUNT = 0.1 ether;
    uint8 public constant FRAGMENTS_PER_FILE = 16;
    uint8 public constant GROUPS_PER_FILE = 4;
    uint8 public constant FRAGMENTS_PER_GROUP = 4;

    IERC20 public aydToken;
    address public admin;

    uint256 public totalGbStoredBytes;
    uint256 public fileCount;

    struct FileRecord {
        address client;
        uint256 sizeBytes;
        bytes32 merkleRoot;
        address[4] groupOwner; // address(0) = unclaimed
        uint8 groupsClaimed;
        bool fullyClaimed;
        bool exists;
    }
    mapping(uint256 => FileRecord) public files;

    struct NodeInfo {
        bool registered;
        uint256[] fileIds;
    }
    mapping(address => NodeInfo) private nodes;
    address[] public allNodes;

    struct NodeStats {
        uint256 successCount;
        uint256 totalCount;
    }
    mapping(address => NodeStats) public reliability;

    // Local slot (0 to FRAGMENTS_PER_GROUP-1) within each node's own 4
    // claimed fragments — NOT a global 0-15 index into the file's 16
    // fragments. Every node storing a fully-claimed file maps this to
    // their own global index as (theirGroup * FRAGMENTS_PER_GROUP + this),
    // so all 4 nodes storing a file are auditable in the same round, each
    // proving a different global fragment.
    uint8 public fragmentToVerify;
    uint256 public roundId;

    // roundId => node => fileId => submitted?
    mapping(uint256 => mapping(address => mapping(uint256 => bool))) public submittedThisRound;
    // roundId => node => fileId => was the submitted proof correct?
    mapping(uint256 => mapping(address => mapping(uint256 => bool))) public verifiedCorrectThisRound;

    event NodeRegistered(address indexed node, uint256 collateralWei, uint256 aydCredited);
    event FileUploaded(uint256 indexed fileId, address indexed client, uint256 sizeBytes, bytes32 merkleRoot);
    event GroupClaimed(uint256 indexed fileId, address indexed node, uint8 groupIndex);
    event FileFullyClaimed(uint256 indexed fileId);
    event FragmentToVerifySet(uint256 indexed roundId, uint8 fragmentIndex);
    event ProofSubmitted(uint256 indexed roundId, address indexed node, uint256 indexed fileId, bool valid);
    event RoundVerified(uint256 indexed roundId, uint256 nodesChecked, uint256 filesChecked);
    event Rewarded(address indexed node, uint256 indexed fileId, uint256 amount);
    event Slashed(address indexed node, uint256 indexed fileId, uint256 amount);
    event ETHWithdrawn(address indexed to, uint256 amount);
    event AYDWithdrawn(address indexed to, uint256 amount);
    event TotalGbStoredReset();
    event SignupCollateralUpdated(uint256 newValue);
    event ClientFileFeeUpdated(uint256 newValue);
    event AwardAmountUpdated(uint256 newValue);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        // Prevents the implementation contract itself (as opposed to any
        // proxy pointing at it) from ever being initialized/used directly.
        _disableInitializers();
    }

    function initialize(address initialOwner, address tokenAddress) public initializer {
        __Ownable_init(initialOwner);

        admin = initialOwner;
        aydToken = IERC20(tokenAddress);

        signupCollateral = 0.2 ether;
        clientFileFee = 2 ether;
        awardAmount = 0.1 ether;
    }

    /// @dev Required by UUPSUpgradeable — restricts who can point this
    /// proxy at a new implementation contract.
    function _authorizeUpgrade(address newImplementation) internal override onlyOwner {}

    // ---------------------------------------------------------------------
    // Node signup
    // ---------------------------------------------------------------------

    function registerNode() external payable {
        require(msg.value == signupCollateral, "incorrect collateral");
        require(!nodes[msg.sender].registered, "already registered");

        nodes[msg.sender].registered = true;
        allNodes.push(msg.sender);

        // ETH stays in this contract's balance (non-withdrawable escrow).
        // Node is credited the AYD equivalent from the contract's own
        // pre-funded balance as a real ERC20 transfer.
        require(aydToken.transfer(msg.sender, signupCollateral), "AYD transfer failed");

        emit NodeRegistered(msg.sender, msg.value, signupCollateral);
    }

    function isRegisteredNode(address node) external view returns (bool) {
        return nodes[node].registered;
    }

    // ---------------------------------------------------------------------
    // Client upload
    // ---------------------------------------------------------------------

    function uploadFile(uint256 sizeBytes, bytes32 merkleRoot) external payable returns (uint256 fileId) {
        require(msg.value == clientFileFee, "incorrect file fee");
        require(sizeBytes > 0, "size must be > 0");

        fileId = fileCount++;
        FileRecord storage f = files[fileId];
        f.client = msg.sender;
        f.sizeBytes = sizeBytes;
        f.merkleRoot = merkleRoot;
        f.exists = true;

        totalGbStoredBytes += sizeBytes;

        (bool sent, ) = payable(admin).call{value: ADMIN_CUT}("");
        require(sent, "admin cut transfer failed");
        // remaining (clientFileFee - ADMIN_CUT) stays in this contract's balance

        emit FileUploaded(fileId, msg.sender, sizeBytes, merkleRoot);
    }

    // ---------------------------------------------------------------------
    // Node claim flow
    // ---------------------------------------------------------------------

    function claimGroup(uint256 fileId) external returns (uint8 groupIndex) {
        require(nodes[msg.sender].registered, "not a registered node");
        FileRecord storage f = files[fileId];
        require(f.exists, "file does not exist");
        require(!f.fullyClaimed, "file already fully claimed");

        groupIndex = f.groupsClaimed;
        f.groupOwner[groupIndex] = msg.sender;
        f.groupsClaimed += 1;

        nodes[msg.sender].fileIds.push(fileId);

        emit GroupClaimed(fileId, msg.sender, groupIndex);

        if (f.groupsClaimed == GROUPS_PER_FILE) {
            f.fullyClaimed = true;
            emit FileFullyClaimed(fileId);
        }
    }

    function getNodeFiles(address node) external view returns (uint256[] memory) {
        return nodes[node].fileIds;
    }

    function getFileGroupOwners(uint256 fileId) external view returns (address[4] memory) {
        return files[fileId].groupOwner;
    }

    // ---------------------------------------------------------------------
    // Verification round
    // ---------------------------------------------------------------------

    function setFragmentToVerify(uint8 fragmentIndex) external onlyOwner {
        require(fragmentIndex < FRAGMENTS_PER_GROUP, "invalid fragment index");
        fragmentToVerify = fragmentIndex;
        roundId += 1;
        emit FragmentToVerifySet(roundId, fragmentIndex);
    }

    function _groupOf(FileRecord storage f, address node) private view returns (uint8) {
        for (uint8 g = 0; g < GROUPS_PER_FILE; g++) {
            if (f.groupOwner[g] == node) return g;
        }
        revert("node does not store this file");
    }

    function submitProof(
        uint256 fileId,
        bytes32 fragmentHash,
        bytes32[] calldata proof
    ) external {
        require(nodes[msg.sender].registered, "not a registered node");
        FileRecord storage f = files[fileId];
        require(f.fullyClaimed, "file not under verification protocol");
        require(!submittedThisRound[roundId][msg.sender][fileId], "already submitted this round");

        uint8 group = _groupOf(f, msg.sender);
        uint8 globalFragmentIndex = group * FRAGMENTS_PER_GROUP + fragmentToVerify;

        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(globalFragmentIndex, fragmentHash))));
        bool valid = MerkleProof.verify(proof, f.merkleRoot, leaf);

        submittedThisRound[roundId][msg.sender][fileId] = true;
        verifiedCorrectThisRound[roundId][msg.sender][fileId] = valid;

        emit ProofSubmitted(roundId, msg.sender, fileId, valid);
    }

    /// @notice Applies awards/slashes for every registered node's every
    /// fully-claimed file for the current round. Nodes must have
    /// previously approved this contract to spend their AYD (see
    /// AYDToken.approve) so slashes can pull tokens back on-chain.
    function verify() external onlyOwner {
        uint256 nodesChecked;
        uint256 filesChecked;

        for (uint256 n = 0; n < allNodes.length; n++) {
            address node = allNodes[n];
            uint256[] storage nodeFiles = nodes[node].fileIds;
            bool touchedNode = false;

            for (uint256 i = 0; i < nodeFiles.length; i++) {
                uint256 fileId = nodeFiles[i];
                if (!files[fileId].fullyClaimed) continue;

                touchedNode = true;
                filesChecked += 1;

                bool submitted = submittedThisRound[roundId][node][fileId];
                bool correct = submitted && verifiedCorrectThisRound[roundId][node][fileId];

                if (correct) {
                    require(aydToken.transfer(node, awardAmount), "reward transfer failed");
                    reliability[node].successCount += 1;
                    emit Rewarded(node, fileId, awardAmount);
                } else {
                    uint256 balance = aydToken.balanceOf(node);
                    uint256 slashAmount = balance < SLASH_AMOUNT ? balance : SLASH_AMOUNT;
                    if (slashAmount > 0) {
                        require(
                            aydToken.transferFrom(node, address(this), slashAmount),
                            "slash transfer failed - node must approve engine"
                        );
                    }
                    emit Slashed(node, fileId, slashAmount);
                }

                reliability[node].totalCount += 1;
            }

            if (touchedNode) nodesChecked += 1;
        }

        emit RoundVerified(roundId, nodesChecked, filesChecked);
    }

    function reliabilityRate(address node) external view returns (uint256 successCount, uint256 totalCount) {
        NodeStats storage s = reliability[node];
        return (s.successCount, s.totalCount);
    }

    function getAllNodes() external view returns (address[] memory) {
        return allNodes;
    }

    // ---------------------------------------------------------------------
    // Admin controls
    // ---------------------------------------------------------------------

    /// @notice Sends an arbitrary amount of this contract's own ETH balance
    /// to any address. Admin-only escape hatch for this educational demo.
    function withdrawETH(address payable to, uint256 amount) external onlyOwner {
        require(amount <= address(this).balance, "insufficient contract ETH balance");
        (bool sent, ) = to.call{value: amount}("");
        require(sent, "ETH transfer failed");
        emit ETHWithdrawn(to, amount);
    }

    /// @notice Sends an arbitrary amount of this contract's own AYD balance
    /// to any address. Admin-only escape hatch for this educational demo.
    function withdrawAYD(address to, uint256 amount) external onlyOwner {
        require(aydToken.transfer(to, amount), "AYD transfer failed");
        emit AYDWithdrawn(to, amount);
    }

    function resetTotalGbStored() external onlyOwner {
        totalGbStoredBytes = 0;
        emit TotalGbStoredReset();
    }

    function setSignupCollateral(uint256 newValue) external onlyOwner {
        require(newValue > 0, "must be > 0");
        signupCollateral = newValue;
        emit SignupCollateralUpdated(newValue);
    }

    function setClientFileFee(uint256 newValue) external onlyOwner {
        require(newValue >= ADMIN_CUT, "fee must cover the fixed admin cut");
        clientFileFee = newValue;
        emit ClientFileFeeUpdated(newValue);
    }

    function setAwardAmount(uint256 newValue) external onlyOwner {
        require(newValue > 0, "must be > 0");
        awardAmount = newValue;
        emit AwardAmountUpdated(newValue);
    }

    /// @notice Reports the currently running implementation contract's
    /// address (i.e. the logic this proxy is delegating to right now).
    function implementationVersion() external view returns (address) {
        return ERC1967Utils.getImplementation();
    }

    // Reserved storage slots for future upgrades — lets new state variables
    // be appended in a later implementation without shifting the storage
    // layout of existing variables above.
    uint256[50] private __gap;
}
