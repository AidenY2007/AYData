const fs = require("fs");
const path = require("path");
const { ethers, upgrades } = require("hardhat");

/// Upgrades the AYDataEngine proxy to whatever the current AYDataEngine.sol
/// source compiles to, WITHOUT losing any existing state (files, nodes,
/// balances-of-record, round data all stay put — only the logic changes).
///
/// Usage: npx hardhat run scripts/upgrade.js --network sepolia
async function main() {
  const infoPath = path.join(__dirname, "..", "..", "src", "lib", "contractInfo.json");
  const contractInfo = JSON.parse(fs.readFileSync(infoPath, "utf8"));
  const proxyAddress = contractInfo.AYDataEngine.address;

  console.log("Upgrading AYDataEngine proxy at:", proxyAddress);

  const Engine = await ethers.getContractFactory("AYDataEngine");
  const upgraded = await upgrades.upgradeProxy(proxyAddress, Engine);
  await upgraded.waitForDeployment();

  const newImplementationAddress = await upgrades.erc1967.getImplementationAddress(proxyAddress);
  console.log("New implementation deployed:", newImplementationAddress);
  console.log("Proxy address unchanged:", proxyAddress);

  const artifactsDir = path.join(__dirname, "..", "artifacts", "contracts");
  const engineArtifact = JSON.parse(
    fs.readFileSync(path.join(artifactsDir, "AYDataEngine.sol", "AYDataEngine.json"))
  );

  contractInfo.AYDataEngine.implementationAddress = newImplementationAddress;
  contractInfo.AYDataEngine.abi = engineArtifact.abi;
  fs.writeFileSync(infoPath, JSON.stringify(contractInfo, null, 2));
  console.log("Updated frontend contract info (ABI + implementation address) at:", infoPath);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
