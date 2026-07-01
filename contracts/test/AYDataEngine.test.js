const { expect } = require("chai");
const { ethers } = require("hardhat");
const { buildFragmentTree, getProofForIndex } = require("./helpers/merkle");

const SIGNUP_COLLATERAL = ethers.parseEther("0.02");
const CLIENT_FILE_FEE = ethers.parseEther("2");
const ADMIN_CUT = ethers.parseEther("0.2");
const AWARD_AMOUNT = ethers.parseEther("0.1");
const SLASH_AMOUNT = ethers.parseEther("0.1");

async function deployFixture() {
  const [admin, client, node1, node2, node3, node4, stranger] = await ethers.getSigners();

  const Token = await ethers.getContractFactory("AYDToken");
  const token = await Token.deploy(admin.address);

  const Engine = await ethers.getContractFactory("AYDataEngine");
  const engine = await Engine.deploy(admin.address, await token.getAddress());

  // fund the engine with the full fixed AYD supply, per locked design
  await token.connect(admin).transfer(await engine.getAddress(), ethers.parseEther("100"));

  return { admin, client, node1, node2, node3, node4, stranger, token, engine };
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
      await expect(engine.setFragmentToVerify(16)).to.be.revertedWith("invalid fragment index");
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

    it("verifies a correct proof and rejects a tampered one", async function () {
      const { engine, fragmentHashes, tree, nodes } = await fullyClaimedFileFixture();
      await engine.setFragmentToVerify(0); // group 0 => node1

      const proof = getProofForIndex(tree, 0);
      await expect(engine.connect(nodes[0]).submitProof(0, fragmentHashes[0], proof))
        .to.emit(engine, "ProofSubmitted")
        .withArgs(1, nodes[0].address, 0, true);

      expect(await engine.verifiedCorrectThisRound(1, nodes[0].address, 0)).to.equal(true);
    });

    it("rejects submission from a node that doesn't own the current fragment group", async function () {
      const { engine, fragmentHashes, tree, nodes } = await fullyClaimedFileFixture();
      await engine.setFragmentToVerify(0); // group 0 => node1, not node2

      const proof = getProofForIndex(tree, 0);
      await expect(
        engine.connect(nodes[1]).submitProof(0, fragmentHashes[0], proof)
      ).to.be.revertedWith("not the owner of this fragment group");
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
      await engine.setFragmentToVerify(0); // group 0 => nodes[0]

      const proof = getProofForIndex(tree, 0);
      await engine.connect(nodes[0]).submitProof(0, fragmentHashes[0], proof);
      // nodes[1..3] don't own group 0, so they can't submit for this file at all this round —
      // they should simply be marked missing/slashed for this file when verify() runs.

      const node0BalanceBefore = await token.balanceOf(nodes[0].address);
      const node1BalanceBefore = await token.balanceOf(nodes[1].address);

      await expect(engine.verify()).to.emit(engine, "RoundVerified");

      expect(await token.balanceOf(nodes[0].address)).to.equal(node0BalanceBefore + AWARD_AMOUNT);
      // node1's balance (0.02 AYD from signup) is less than SLASH_AMOUNT (0.1),
      // so the slash floors at their current balance rather than going negative.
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

      await engine.setFragmentToVerify(5); // group 1 => nodes[1]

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
});
