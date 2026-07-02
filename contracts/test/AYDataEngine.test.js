const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");
const { buildFragmentTree, getProofForIndex } = require("./helpers/merkle");

const SIGNUP_COLLATERAL = ethers.parseEther("0.2");
const CLIENT_FILE_FEE = ethers.parseEther("2");
const ADMIN_CUT = ethers.parseEther("0.2");
const AWARD_AMOUNT = ethers.parseEther("0.1");
const SLASH_AMOUNT = ethers.parseEther("0.1");

async function deployFixture() {
  const [admin, client, node1, node2, node3, node4, stranger] = await ethers.getSigners();

  const Token = await ethers.getContractFactory("AYDToken");
  const token = await Token.deploy(admin.address);

  // Deployed behind a UUPS proxy — all contract state lives in the proxy's
  // storage. `engine` here is an ethers Contract pointed at the PROXY
  // address, which is what every test interacts with.
  const Engine = await ethers.getContractFactory("AYDataEngine");
  const engine = await upgrades.deployProxy(Engine, [admin.address, await token.getAddress()], {
    kind: "uups",
  });
  await engine.waitForDeployment();

  // fund the engine (proxy) with the full fixed AYD supply, per locked design
  await token.connect(admin).transfer(await engine.getAddress(), ethers.parseEther("100"));

  return { admin, client, node1, node2, node3, node4, stranger, token, engine, Engine };
}

async function registerNode(engine, signer) {
  await engine.connect(signer).registerNode({ value: SIGNUP_COLLATERAL });
}

describe("AYDataEngine", function () {
  describe("registerNode", function () {
    it("requires exact collateral", async function () {
      const { engine, node1 } = await deployFixture();
      await expect(
        engine.connect(node1).registerNode({ value: ethers.parseEther("0.01") })
      ).to.be.revertedWith("incorrect collateral");
    });

    it("credits the node real AYD equal to the collateral and holds the ETH in the contract", async function () {
      const { engine, token, node1 } = await deployFixture();
      const engineAddress = await engine.getAddress();

      await registerNode(engine, node1);

      expect(await token.balanceOf(node1.address)).to.equal(SIGNUP_COLLATERAL);
      expect(await ethers.provider.getBalance(engineAddress)).to.equal(SIGNUP_COLLATERAL);
      expect(await engine.isRegisteredNode(node1.address)).to.equal(true);
    });

    it("reverts on double registration", async function () {
      const { engine, node1 } = await deployFixture();
      await registerNode(engine, node1);
      await expect(registerNode(engine, node1)).to.be.revertedWith("already registered");
    });
  });

  describe("uploadFile", function () {
    it("requires exact fee, splits it between admin and the contract, and tallies gb stored", async function () {
      const { engine, admin, client } = await deployFixture();
      const engineAddress = await engine.getAddress();
      const adminBalanceBefore = await ethers.provider.getBalance(admin.address);

      const merkleRoot = ethers.keccak256(ethers.toUtf8Bytes("root"));
      const sizeBytes = 1_000_000;

      await expect(
        engine.connect(client).uploadFile(sizeBytes, merkleRoot, { value: CLIENT_FILE_FEE })
      )
        .to.emit(engine, "FileUploaded")
        .withArgs(0, client.address, sizeBytes, merkleRoot);

      expect(await engine.totalGbStoredBytes()).to.equal(sizeBytes);
      expect(await ethers.provider.getBalance(engineAddress)).to.equal(CLIENT_FILE_FEE - ADMIN_CUT);

      const adminBalanceAfter = await ethers.provider.getBalance(admin.address);
      expect(adminBalanceAfter - adminBalanceBefore).to.equal(ADMIN_CUT);
    });

    it("reverts on incorrect fee", async function () {
      const { engine, client } = await deployFixture();
      const merkleRoot = ethers.keccak256(ethers.toUtf8Bytes("root"));
      await expect(
        engine.connect(client).uploadFile(100, merkleRoot, { value: ethers.parseEther("1") })
      ).to.be.revertedWith("incorrect file fee");
    });
  });

  describe("claimGroup", function () {
    it("assigns sequential groups and flips fullyClaimed at the 4th claim", async function () {
      const { engine, client, node1, node2, node3, node4 } = await deployFixture();
      const merkleRoot = ethers.keccak256(ethers.toUtf8Bytes("root"));
      await engine.connect(client).uploadFile(1000, merkleRoot, { value: CLIENT_FILE_FEE });

      for (const node of [node1, node2, node3, node4]) {
        await registerNode(engine, node);
      }

      await expect(engine.connect(node1).claimGroup(0)).to.emit(engine, "GroupClaimed").withArgs(0, node1.address, 0);
      await engine.connect(node2).claimGroup(0);
      await engine.connect(node3).claimGroup(0);
      await expect(engine.connect(node4).claimGroup(0))
        .to.emit(engine, "FileFullyClaimed")
        .withArgs(0);

      const owners = await engine.getFileGroupOwners(0);
      expect(owners).to.deep.equal([node1.address, node2.address, node3.address, node4.address]);
    });

    it("reverts claiming an already fully-claimed file", async function () {
      const { engine, client, node1, node2, node3, node4, stranger } = await deployFixture();
      const merkleRoot = ethers.keccak256(ethers.toUtf8Bytes("root"));
      await engine.connect(client).uploadFile(1000, merkleRoot, { value: CLIENT_FILE_FEE });

      for (const node of [node1, node2, node3, node4]) {
        await registerNode(engine, node);
        await engine.connect(node).claimGroup(0);
      }

      await registerNode(engine, stranger);
      await expect(engine.connect(stranger).claimGroup(0)).to.be.revertedWith("file already fully claimed");
    });

    it("reverts for unregistered callers", async function () {
      const { engine, client, node1 } = await deployFixture();
      const merkleRoot = ethers.keccak256(ethers.toUtf8Bytes("root"));
      await engine.connect(client).uploadFile(1000, merkleRoot, { value: CLIENT_FILE_FEE });
      await expect(engine.connect(node1).claimGroup(0)).to.be.revertedWith("not a registered node");
    });
  });

  describe("setFragmentToVerify", function () {
    it("is onlyOwner and increments roundId", async function () {
      const { engine, node1 } = await deployFixture();
      await expect(engine.connect(node1).setFragmentToVerify(3)).to.be.reverted;

      await expect(engine.setFragmentToVerify(3)).to.emit(engine, "FragmentToVerifySet").withArgs(1, 3);
      expect(await engine.fragmentToVerify()).to.equal(3);
      expect(await engine.roundId()).to.equal(1);
    });

    it("reverts for out-of-range fragment index", async function () {
      const { engine } = await deployFixture();
      await expect(engine.setFragmentToVerify(4)).to.be.revertedWith("invalid fragment index");
    });
  });

  describe("submitProof + verify", function () {
    async function fullyClaimedFileFixture() {
      const fixture = await deployFixture();
      const { engine, token, admin, client, node1, node2, node3, node4 } = fixture;

      const fileBuffer = Buffer.from("A".repeat(1600), "utf8");
      const { fragmentHashes, tree } = buildFragmentTree(fileBuffer, 16);
      const merkleRoot = tree.root;

      await engine.connect(client).uploadFile(fileBuffer.length, merkleRoot, { value: CLIENT_FILE_FEE });

      const nodes = [node1, node2, node3, node4];
      for (const node of nodes) {
        await registerNode(engine, node);
        // required one-time approval so verify() can slash via transferFrom
        await token.connect(node).approve(await engine.getAddress(), ethers.MaxUint256);
        await engine.connect(node).claimGroup(0);
      }

      return { ...fixture, fileBuffer, fragmentHashes, tree, nodes };
    }

    it("verifies a correct proof using the caller's own group-relative global index", async function () {
      const { engine, fragmentHashes, tree, nodes } = await fullyClaimedFileFixture();
      // nodes[0] owns group 0 (global fragments 0-3); local slot 1 => global index 1
      await engine.setFragmentToVerify(1);

      const proof = getProofForIndex(tree, 1);
      await expect(engine.connect(nodes[0]).submitProof(0, fragmentHashes[1], proof))
        .to.emit(engine, "ProofSubmitted")
        .withArgs(1, nodes[0].address, 0, true);

      expect(await engine.verifiedCorrectThisRound(1, nodes[0].address, 0)).to.equal(true);
    });

    it("lets every node storing the file submit for the same local slot, each against their own global fragment", async function () {
      const { engine, fragmentHashes, tree, nodes } = await fullyClaimedFileFixture();
      await engine.setFragmentToVerify(2); // local slot 2

      // nodes[0] owns group 0 -> global 2; nodes[1] owns group 1 -> global 6
      const proof0 = getProofForIndex(tree, 2)
      const proof1 = getProofForIndex(tree, 6)

      await expect(engine.connect(nodes[0]).submitProof(0, fragmentHashes[2], proof0))
        .to.emit(engine, "ProofSubmitted")
        .withArgs(1, nodes[0].address, 0, true)
      await expect(engine.connect(nodes[1]).submitProof(0, fragmentHashes[6], proof1))
        .to.emit(engine, "ProofSubmitted")
        .withArgs(1, nodes[1].address, 0, true)
    });

    it("reverts if the submitting node does not store this file at all", async function () {
      const { engine, token, fragmentHashes, tree, stranger } = await fullyClaimedFileFixture();
      await engine.setFragmentToVerify(0);
      await registerNode(engine, stranger);
      await token.connect(stranger).approve(await engine.getAddress(), ethers.MaxUint256);

      const proof = getProofForIndex(tree, 0);
      await expect(
        engine.connect(stranger).submitProof(0, fragmentHashes[0], proof)
      ).to.be.revertedWith("node does not store this file");
    });

    it("rejects double submission in the same round", async function () {
      const { engine, fragmentHashes, tree, nodes } = await fullyClaimedFileFixture();
      await engine.setFragmentToVerify(0);
      const proof = getProofForIndex(tree, 0);
      await engine.connect(nodes[0]).submitProof(0, fragmentHashes[0], proof);
      await expect(
        engine.connect(nodes[0]).submitProof(0, fragmentHashes[0], proof)
      ).to.be.revertedWith("already submitted this round");
    });

    it("awards correct submitters and slashes missing/incorrect ones, updating reliability", async function () {
      const { engine, token, fragmentHashes, tree, nodes } = await fullyClaimedFileFixture();
      await engine.setFragmentToVerify(0); // local slot 0

      // nodes[0] (group 0) submits correctly against global index 0
      const proof0 = getProofForIndex(tree, 0);
      await engine.connect(nodes[0]).submitProof(0, fragmentHashes[0], proof0);
      // nodes[1..3] never submit this round -> missing, should be slashed when verify() runs.

      const node0BalanceBefore = await token.balanceOf(nodes[0].address);
      const node1BalanceBefore = await token.balanceOf(nodes[1].address);

      await expect(engine.verify()).to.emit(engine, "RoundVerified");

      expect(await token.balanceOf(nodes[0].address)).to.equal(node0BalanceBefore + AWARD_AMOUNT);
      // slash floors at the node's current balance rather than going negative
      // (exercised explicitly by the dedicated flooring test below).
      const expectedSlash = node1BalanceBefore < SLASH_AMOUNT ? node1BalanceBefore : SLASH_AMOUNT;
      expect(await token.balanceOf(nodes[1].address)).to.equal(node1BalanceBefore - expectedSlash);

      const [success0, total0] = await engine.reliabilityRate(nodes[0].address);
      expect(success0).to.equal(1);
      expect(total0).to.equal(1);

      const [success1, total1] = await engine.reliabilityRate(nodes[1].address);
      expect(success1).to.equal(0);
      expect(total1).to.equal(1);
    });

    it("floors slashes at the node's current balance instead of reverting", async function () {
      const { engine, token, nodes } = await fullyClaimedFileFixture();
      await engine.setFragmentToVerify(0);

      // drain node[1]'s balance down to less than SLASH_AMOUNT
      const balance = await token.balanceOf(nodes[1].address);
      await token.connect(nodes[1]).transfer(nodes[2].address, balance - ethers.parseEther("0.01"));
      expect(await token.balanceOf(nodes[1].address)).to.equal(ethers.parseEther("0.01"));

      await engine.verify();

      expect(await token.balanceOf(nodes[1].address)).to.equal(0);
    });
  });

  describe("end-to-end scenario", function () {
    it("runs a full signup -> upload -> claim -> verify cycle across 4 nodes and 1 file", async function () {
      const { engine, token, client, node1, node2, node3, node4 } = await deployFixture();
      const nodes = [node1, node2, node3, node4];

      const fileBuffer = Buffer.from("B".repeat(1600), "utf8");
      const { fragmentHashes, tree } = buildFragmentTree(fileBuffer, 16);

      await engine.connect(client).uploadFile(fileBuffer.length, tree.root, { value: CLIENT_FILE_FEE });

      for (const node of nodes) {
        await registerNode(engine, node);
        await token.connect(node).approve(await engine.getAddress(), ethers.MaxUint256);
        await engine.connect(node).claimGroup(0);
      }

      await engine.setFragmentToVerify(1); // local slot 1; nodes[1] owns group 1 -> global index 5

      const proof = getProofForIndex(tree, 5);
      await engine.connect(nodes[1]).submitProof(0, fragmentHashes[5], proof);

      await engine.verify();

      const [success1] = await engine.reliabilityRate(nodes[1].address);
      const [success0] = await engine.reliabilityRate(nodes[0].address);
      expect(success1).to.equal(1);
      expect(success0).to.equal(0);

      expect(await engine.totalGbStoredBytes()).to.equal(fileBuffer.length);
    });
  });

  describe("admin controls", function () {
    it("withdrawETH sends contract ETH to any address, onlyOwner", async function () {
      const { engine, admin, node1, stranger } = await deployFixture();
      await registerNode(engine, node1); // funds the contract with SIGNUP_COLLATERAL ETH

      const strangerBalanceBefore = await ethers.provider.getBalance(stranger.address);
      await expect(
        engine.connect(admin).withdrawETH(stranger.address, SIGNUP_COLLATERAL)
      )
        .to.emit(engine, "ETHWithdrawn")
        .withArgs(stranger.address, SIGNUP_COLLATERAL);
      expect(await ethers.provider.getBalance(stranger.address)).to.equal(
        strangerBalanceBefore + SIGNUP_COLLATERAL
      );

      await expect(
        engine.connect(node1).withdrawETH(stranger.address, 1)
      ).to.be.reverted;
    });

    it("withdrawETH reverts if amount exceeds contract balance", async function () {
      const { engine, admin, stranger } = await deployFixture();
      await expect(
        engine.connect(admin).withdrawETH(stranger.address, ethers.parseEther("1"))
      ).to.be.revertedWith("insufficient contract ETH balance");
    });

    it("withdrawAYD sends contract AYD to any address, onlyOwner", async function () {
      const { engine, token, admin, stranger } = await deployFixture();
      await expect(engine.connect(admin).withdrawAYD(stranger.address, AWARD_AMOUNT))
        .to.emit(engine, "AYDWithdrawn")
        .withArgs(stranger.address, AWARD_AMOUNT);
      expect(await token.balanceOf(stranger.address)).to.equal(AWARD_AMOUNT);

      await expect(engine.connect(stranger).withdrawAYD(stranger.address, 1)).to.be.reverted;
    });

    it("resetTotalGbStored zeroes the stat, onlyOwner", async function () {
      const { engine, admin, client, stranger } = await deployFixture();
      const merkleRoot = ethers.keccak256(ethers.toUtf8Bytes("root"));
      await engine.connect(client).uploadFile(1000, merkleRoot, { value: CLIENT_FILE_FEE });
      expect(await engine.totalGbStoredBytes()).to.equal(1000);

      await expect(engine.connect(stranger).resetTotalGbStored()).to.be.reverted;

      await expect(engine.connect(admin).resetTotalGbStored()).to.emit(
        engine,
        "TotalGbStoredReset"
      );
      expect(await engine.totalGbStoredBytes()).to.equal(0);
    });

    it("getAllNodes returns every registered node", async function () {
      const { engine, node1, node2 } = await deployFixture();
      await registerNode(engine, node1);
      await registerNode(engine, node2);
      const all = await engine.getAllNodes();
      expect(all).to.deep.equal([node1.address, node2.address]);
    });
  });

  describe("adjustable economic parameters", function () {
    it("defaults match the deployed values", async function () {
      const { engine } = await deployFixture();
      expect(await engine.signupCollateral()).to.equal(SIGNUP_COLLATERAL);
      expect(await engine.clientFileFee()).to.equal(CLIENT_FILE_FEE);
      expect(await engine.awardAmount()).to.equal(AWARD_AMOUNT);
    });

    it("setSignupCollateral updates the value used by registerNode, onlyOwner", async function () {
      const { engine, admin, node1, stranger } = await deployFixture();
      await expect(engine.connect(stranger).setSignupCollateral(ethers.parseEther("0.5"))).to.be
        .reverted;

      await expect(engine.connect(admin).setSignupCollateral(ethers.parseEther("0.5")))
        .to.emit(engine, "SignupCollateralUpdated")
        .withArgs(ethers.parseEther("0.5"));
      expect(await engine.signupCollateral()).to.equal(ethers.parseEther("0.5"));

      // old collateral amount now rejected, new amount required
      await expect(
        engine.connect(node1).registerNode({ value: SIGNUP_COLLATERAL })
      ).to.be.revertedWith("incorrect collateral");
      await engine.connect(node1).registerNode({ value: ethers.parseEther("0.5") });
      expect(await engine.isRegisteredNode(node1.address)).to.equal(true);
    });

    it("setSignupCollateral reverts for zero", async function () {
      const { engine, admin } = await deployFixture();
      await expect(engine.connect(admin).setSignupCollateral(0)).to.be.revertedWith(
        "must be > 0"
      );
    });

    it("setClientFileFee updates the value used by uploadFile, onlyOwner", async function () {
      const { engine, admin, client, stranger } = await deployFixture();
      const newFee = ethers.parseEther("5");
      await expect(engine.connect(stranger).setClientFileFee(newFee)).to.be.reverted;

      await expect(engine.connect(admin).setClientFileFee(newFee))
        .to.emit(engine, "ClientFileFeeUpdated")
        .withArgs(newFee);
      expect(await engine.clientFileFee()).to.equal(newFee);

      const merkleRoot = ethers.keccak256(ethers.toUtf8Bytes("root"));
      await expect(
        engine.connect(client).uploadFile(1000, merkleRoot, { value: CLIENT_FILE_FEE })
      ).to.be.revertedWith("incorrect file fee");
      await engine.connect(client).uploadFile(1000, merkleRoot, { value: newFee });
    });

    it("setClientFileFee reverts below the fixed admin cut", async function () {
      const { engine, admin } = await deployFixture();
      await expect(
        engine.connect(admin).setClientFileFee(ethers.parseEther("0.1"))
      ).to.be.revertedWith("fee must cover the fixed admin cut");
    });

    it("setAwardAmount updates the amount paid out by verify(), onlyOwner", async function () {
      const { engine, token, admin, client, node1, node2, node3, node4, stranger } =
        await deployFixture();
      const newAward = ethers.parseEther("0.25");
      await expect(engine.connect(stranger).setAwardAmount(newAward)).to.be.reverted;
      await expect(engine.connect(admin).setAwardAmount(newAward))
        .to.emit(engine, "AwardAmountUpdated")
        .withArgs(newAward);
      expect(await engine.awardAmount()).to.equal(newAward);

      const fileBuffer = Buffer.from("C".repeat(1600), "utf8");
      const { fragmentHashes, tree } = buildFragmentTree(fileBuffer, 16);
      await engine.connect(client).uploadFile(fileBuffer.length, tree.root, { value: CLIENT_FILE_FEE });

      const nodes = [node1, node2, node3, node4];
      for (const node of nodes) {
        await engine.connect(node).registerNode({ value: SIGNUP_COLLATERAL });
        await token.connect(node).approve(await engine.getAddress(), ethers.MaxUint256);
        await engine.connect(node).claimGroup(0);
      }

      await engine.setFragmentToVerify(0);
      const proof = getProofForIndex(tree, 0);
      await engine.connect(node1).submitProof(0, fragmentHashes[0], proof);

      const balanceBefore = await token.balanceOf(node1.address);
      await engine.verify();
      expect(await token.balanceOf(node1.address)).to.equal(balanceBefore + newAward);
    });

    it("setAwardAmount reverts for zero", async function () {
      const { engine, admin } = await deployFixture();
      await expect(engine.connect(admin).setAwardAmount(0)).to.be.revertedWith("must be > 0");
    });
  });

  describe("upgradeability (UUPS proxy)", function () {
    it("preserves all existing state across an upgrade", async function () {
      const { engine, admin, client, node1, Engine } = await deployFixture();

      // build up some real state before upgrading
      const merkleRoot = ethers.keccak256(ethers.toUtf8Bytes("root"));
      await engine.connect(client).uploadFile(12345, merkleRoot, { value: CLIENT_FILE_FEE });
      await registerNode(engine, node1);
      await engine.connect(node1).claimGroup(0);

      const proxyAddress = await engine.getAddress();
      const fileBefore = await engine.files(0);
      const nodeFilesBefore = await engine.getNodeFiles(node1.address);
      const gbBefore = await engine.totalGbStoredBytes();

      const upgraded = await upgrades.upgradeProxy(proxyAddress, Engine);
      await upgraded.waitForDeployment();

      expect(await upgraded.getAddress()).to.equal(proxyAddress);
      const fileAfter = await upgraded.files(0);
      expect(fileAfter.client).to.equal(fileBefore.client);
      expect(fileAfter.merkleRoot).to.equal(fileBefore.merkleRoot);
      expect(fileAfter.sizeBytes).to.equal(fileBefore.sizeBytes);
      expect(await upgraded.getNodeFiles(node1.address)).to.deep.equal(nodeFilesBefore);
      expect(await upgraded.totalGbStoredBytes()).to.equal(gbBefore);
      expect(await upgraded.isRegisteredNode(node1.address)).to.equal(true);
      expect(await upgraded.owner()).to.equal(admin.address);
    });

    it("rejects an upgrade attempt from a non-owner", async function () {
      const { engine, Engine, stranger } = await deployFixture();
      const proxyAddress = await engine.getAddress();

      // Deploy a new implementation directly (bypassing the plugin's
      // convenience wrapper, which always signs as the default account) so
      // we can attempt the upgrade call itself as a non-owner.
      const newImpl = await Engine.deploy();
      await newImpl.waitForDeployment();

      await expect(
        engine.connect(stranger).upgradeToAndCall(await newImpl.getAddress(), "0x")
      ).to.be.reverted;
    });

    it("cannot be initialized a second time", async function () {
      const { engine, admin, token } = await deployFixture();
      await expect(
        engine.connect(admin).initialize(admin.address, await token.getAddress())
      ).to.be.revertedWithCustomError(engine, "InvalidInitialization");
    });

    it("the bare implementation contract cannot be initialized directly", async function () {
      const { Engine, admin, token } = await deployFixture();
      const impl = await Engine.deploy();
      await impl.waitForDeployment();
      await expect(
        impl.initialize(admin.address, await token.getAddress())
      ).to.be.revertedWithCustomError(impl, "InvalidInitialization");
    });

    it("implementationVersion reports the current implementation address", async function () {
      const { engine } = await deployFixture();
      const proxyAddress = await engine.getAddress();
      const expected = await upgrades.erc1967.getImplementationAddress(proxyAddress);
      expect(await engine.implementationVersion()).to.equal(expected);
    });
  });
});
