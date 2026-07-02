const fs = require("fs");
const path = require("path");
const { ethers, network, upgrades } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  const adminAddress = process.env.ADMIN_ADDRESS || deployer.address;

  console.log("Deploying with:", deployer.address);
  console.log("Admin / payout address:", adminAddress);

  // AYDToken mints its fixed 100 AYD supply to `deployer` first (the proxy
  // address doesn't exist yet), then we transfer the full supply into the
  // proxy's own balance once it's deployed, per the locked design where
  // the engine self-custodies the distributable AYD pool.
  const Token = await ethers.getContractFactory("AYDToken");
  const token = await Token.deploy(deployer.address);
  await token.waitForDeployment();
  const tokenAddress = await token.getAddress();
  console.log("AYDToken deployed:", tokenAddress);

  // AYDataEngine is deployed behind a UUPS proxy (ERC1967Proxy). All
  // contract state lives in the PROXY's storage; `deployProxy` deploys the
  // implementation contract, deploys the proxy, and calls initialize() in
  // one step. Future logic changes go through scripts/upgrade.js, which
  // points this same proxy at a new implementation without losing state.
  const Engine = await ethers.getContractFactory("AYDataEngine");
  const engine = await upgrades.deployProxy(Engine, [adminAddress, tokenAddress], {
    kind: "uups",
  });
  await engine.waitForDeployment();
  const proxyAddress = await engine.getAddress();
  const implementationAddress = await upgrades.erc1967.getImplementationAddress(proxyAddress);
  console.log("AYDataEngine proxy deployed:", proxyAddress);
  console.log("AYDataEngine implementation deployed:", implementationAddress);

  const totalSupply = await token.totalSupply();
  const tx = await token.transfer(proxyAddress, totalSupply);
  await tx.wait();
  console.log(`Transferred ${ethers.formatEther(totalSupply)} AYD to AYDataEngine proxy`);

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
    // `address` is the PROXY — this is what the frontend should always
    // call. `implementationAddress` is recorded for reference only and
    // changes on every upgrade; never call it directly.
    AYDataEngine: {
      address: proxyAddress,
      implementationAddress,
      abi: engineArtifact.abi,
    },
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
