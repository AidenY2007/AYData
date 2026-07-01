const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  const adminAddress = process.env.ADMIN_ADDRESS || deployer.address;

  console.log("Deploying with:", deployer.address);
  console.log("Admin / payout address:", adminAddress);

  // AYDToken mints its fixed 100 AYD supply to `deployer` first (the engine
  // address doesn't exist yet), then we transfer the full supply into the
  // engine's own balance once it's deployed, per the locked design where
  // the engine self-custodies the distributable AYD pool.
  const Token = await ethers.getContractFactory("AYDToken");
  const token = await Token.deploy(deployer.address);
  await token.waitForDeployment();
  const tokenAddress = await token.getAddress();
  console.log("AYDToken deployed:", tokenAddress);

  const Engine = await ethers.getContractFactory("AYDataEngine");
  const engine = await Engine.deploy(adminAddress, tokenAddress);
  await engine.waitForDeployment();
  const engineAddress = await engine.getAddress();
  console.log("AYDataEngine deployed:", engineAddress);

  const totalSupply = await token.totalSupply();
  const tx = await token.transfer(engineAddress, totalSupply);
  await tx.wait();
  console.log(`Transferred ${ethers.formatEther(totalSupply)} AYD to AYDataEngine`);

  const artifactsDir = path.join(__dirname, "..", "artifacts", "contracts");
  const tokenArtifact = JSON.parse(
    fs.readFileSync(path.join(artifactsDir, "AYDToken.sol", "AYDToken.json"))
  );
  const engineArtifact = JSON.parse(
    fs.readFileSync(path.join(artifactsDir, "AYDataEngine.sol", "AYDataEngine.json"))
  );

  const chainId = Number((await ethers.provider.getNetwork()).chainId);

  const contractInfo = {
    network: network.name,
    chainId,
    AYDToken: { address: tokenAddress, abi: tokenArtifact.abi },
    AYDataEngine: { address: engineAddress, abi: engineArtifact.abi },
  };

  const outPath = path.join(__dirname, "..", "..", "src", "lib", "contractInfo.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(contractInfo, null, 2));
  console.log("Wrote frontend contract info to:", outPath);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
