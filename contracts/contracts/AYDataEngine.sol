// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title AYDataEngine
/// @notice Educational decentralized-storage demo engine. Tracks client
/// file uploads, node fragment claims, and Merkle-proof verification
/// rounds. Not intended for production use.
contract AYDataEngine is Ownable {
    uint256 public constant SIGNUP_COLLATERAL = 0.02 ether;
    uint256 public constant CLIENT_FILE_FEE = 2 ether;
    uint256 public constant ADMIN_CUT = 0.2 ether;
    uint256 public constant AWARD_AMOUNT = 0.1 ether; // AYD units (18 decimals)
    uint256 public constant SLASH_AMOUNT = 0.1 ether;
    uint8 public constant FRAGMENTS_PER_FILE = 16;
    uint8 public constant GROUPS_PER_FILE = 4;

    IERC20 public immutable aydToken;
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

    constructor(address initialOwner, address tokenAddress) Ownable(initialOwner) {
        admin = initialOwner;
        aydToken = IERC20(tokenAddress);
    }

    // ---------------------------------------------------------------------
    // Node signup
    // ---------------------------------------------------------------------

    function registerNode() external payable {
        require(msg.value == SIGNUP_COLLATERAL, "incorrect collateral");
        require(!nodes[msg.sender].registered, "already registered");

        nodes[msg.sender].registered = true;
        allNodes.push(msg.sender);

        // ETH stays in this contract's balance (non-withdrawable escrow).
        // Node is credited the AYD equivalent from the contract's own
        // pre-funded balance as a real ERC20 transfer.
        require(aydToken.transfer(msg.sender, SIGNUP_COLLATERAL), "AYD transfer failed");

        emit NodeRegistered(msg.sender, msg.value, SIGNUP_COLLATERAL);
    }

    function isRegisteredNode(address node) external view returns (bool) {
        return nodes[node].registered;
    }

    // ---------------------------------------------------------------------
    // Client upload
    // ---------------------------------------------------------------------

    function uploadFile(uint256 sizeBytes, bytes32 merkleRoot) external payable returns (uint256 fileId) {
        require(msg.value == CLIENT_FILE_FEE, "incorrect file fee");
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
        // remaining (CLIENT_FILE_FEE - ADMIN_CUT) stays in this contract's balance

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
        require(fragmentIndex < FRAGMENTS_PER_FILE, "invalid fragment index");
        fragmentToVerify = fragmentIndex;
        roundId += 1;
        emit FragmentToVerifySet(roundId, fragmentIndex);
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

        uint8 group = fragmentToVerify / GROUPS_PER_FILE;
        require(f.groupOwner[group] == msg.sender, "not the owner of this fragment group");

        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(fragmentToVerify, fragmentHash))));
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
                    require(aydToken.transfer(node, AWARD_AMOUNT), "reward transfer failed");
                    reliability[node].successCount += 1;
                    emit Rewarded(node, fileId, AWARD_AMOUNT);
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
}
