const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("AYDToken", function () {
  it("mints the full fixed supply to the initial holder and has no mint/burn functions", async function () {
    const [holder] = await ethers.getSigners();
    const Token = await ethers.getContractFactory("AYDToken");
    const token = await Token.deploy(holder.address);

    expect(await token.totalSupply()).to.equal(ethers.parseEther("100"));
    expect(await token.balanceOf(holder.address)).to.equal(ethers.parseEther("100"));
    expect(token.mint).to.be.undefined;
    expect(token.burn).to.be.undefined;
  });

  it("supports standard ERC20 transfer/approve/transferFrom", async function () {
    const [holder, other] = await ethers.getSigners();
    const Token = await ethers.getContractFactory("AYDToken");
    const token = await Token.deploy(holder.address);

    await token.transfer(other.address, ethers.parseEther("1"));
    expect(await token.balanceOf(other.address)).to.equal(ethers.parseEther("1"));

    await token.connect(other).approve(holder.address, ethers.parseEther("0.5"));
    await token.connect(holder).transferFrom(other.address, holder.address, ethers.parseEther("0.5"));
    expect(await token.balanceOf(other.address)).to.equal(ethers.parseEther("0.5"));
  });
});
