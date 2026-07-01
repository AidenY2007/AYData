const { StandardMerkleTree } = require("@openzeppelin/merkle-tree");
const { keccak256, toUtf8Bytes } = require("ethers");

/**
 * Splits a Buffer into `count` equal-ish fragments and builds a
 * StandardMerkleTree over (fragmentIndex, keccak256(fragmentBytes)) leaves.
 * This must match AYDataEngine.submitProof's leaf construction exactly:
 * keccak256(bytes.concat(keccak256(abi.encode(fragmentIndex, fragmentHash))))
 */
function buildFragmentTree(fileBuffer, count = 16) {
  const chunkSize = Math.ceil(fileBuffer.length / count);
  const fragments = [];
  for (let i = 0; i < count; i++) {
    fragments.push(fileBuffer.subarray(i * chunkSize, (i + 1) * chunkSize));
  }

  const fragmentHashes = fragments.map((f) => keccak256(f));
  const values = fragmentHashes.map((h, i) => [i, h]);

  const tree = StandardMerkleTree.of(values, ["uint8", "bytes32"]);

  return { fragments, fragmentHashes, tree };
}

function getProofForIndex(tree, index) {
  for (const [i, v] of tree.entries()) {
    if (v[0] === index) {
      return tree.getProof(i);
    }
  }
  throw new Error(`fragment index ${index} not found in tree`);
}

module.exports = { buildFragmentTree, getProofForIndex, keccak256, toUtf8Bytes };
