import { StandardMerkleTree } from '@openzeppelin/merkle-tree'
import { AbiCoder, concat, keccak256 } from 'ethers'

export const FRAGMENTS_PER_FILE = 16
export const GROUPS_PER_FILE = 4
export const FRAGMENTS_PER_GROUP = FRAGMENTS_PER_FILE / GROUPS_PER_FILE

export function groupForFragmentIndex(index) {
  return Math.floor(index / FRAGMENTS_PER_GROUP)
}

export function fragmentIndexesForGroup(group) {
  const start = group * FRAGMENTS_PER_GROUP
  return [start, start + 1, start + 2, start + 3]
}

/**
 * Splits an ArrayBuffer into `count` equal-ish contiguous fragments.
 * Returns an array of Uint8Array.
 */
export function splitIntoFragments(arrayBuffer, count = FRAGMENTS_PER_FILE) {
  const bytes = new Uint8Array(arrayBuffer)
  const chunkSize = Math.ceil(bytes.length / count)
  const fragments = []
  for (let i = 0; i < count; i++) {
    fragments.push(bytes.slice(i * chunkSize, (i + 1) * chunkSize))
  }
  return fragments
}

/**
 * Builds a StandardMerkleTree over (fragmentIndex, keccak256(fragmentBytes))
 * leaves. This must match AYDataEngine.submitProof's leaf construction
 * exactly: keccak256(bytes.concat(keccak256(abi.encode(fragmentIndex, fragmentHash))))
 */
export function buildTreeFromHashes(fragmentHashes) {
  const values = fragmentHashes.map((h, i) => [i, h])
  const tree = StandardMerkleTree.of(values, ['uint8', 'bytes32'])
  return { tree, root: tree.root }
}

export function buildFragmentTree(fragments) {
  const fragmentHashes = fragments.map((f) => keccak256(f))
  const { tree, root } = buildTreeFromHashes(fragmentHashes)
  return { fragmentHashes, tree, root }
}

/**
 * Computes the leaf hash exactly as AYDataEngine.submitProof does:
 * keccak256(bytes.concat(keccak256(abi.encode(fragmentIndex, fragmentHash))))
 */
export function computeLeaf(fragmentIndex, fragmentHash) {
  const abi = AbiCoder.defaultAbiCoder()
  const inner = keccak256(abi.encode(['uint8', 'bytes32'], [fragmentIndex, fragmentHash]))
  return keccak256(inner)
}

/**
 * Walks a Merkle proof from a leaf up to the root using OpenZeppelin's
 * sorted-pair hashing (the same algorithm MerkleProof.verify runs
 * on-chain), returning every intermediate combination step for
 * visualization purposes.
 */
export function computeProofPath(leaf, proof) {
  const steps = []
  let current = leaf
  for (const sibling of proof) {
    const currentIsLeft = BigInt(current) <= BigInt(sibling)
    const left = currentIsLeft ? current : sibling
    const right = currentIsLeft ? sibling : current
    const result = keccak256(concat([left, right]))
    steps.push({ current, sibling, currentIsLeft, left, right, result })
    current = result
  }
  return { steps, root: current }
}

export function getProofForIndex(tree, index) {
  for (const [i, v] of tree.entries()) {
    if (v[0] === index) {
      return tree.getProof(i)
    }
  }
  throw new Error(`fragment index ${index} not found in tree`)
}

/**
 * End-to-end helper: takes a browser File, splits it, builds the tree,
 * and returns everything needed to upload fragments + record the file
 * on-chain.
 */
export async function fragmentFile(file) {
  const arrayBuffer = await file.arrayBuffer()
  const fragments = splitIntoFragments(arrayBuffer)
  const { fragmentHashes, tree, root } = buildFragmentTree(fragments)
  return { fragments, fragmentHashes, tree, root, sizeBytes: file.size }
}
