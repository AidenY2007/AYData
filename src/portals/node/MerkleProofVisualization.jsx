import { computeLeaf, computeProofPath } from '../../lib/merkle.js'

function truncate(hash) {
  if (!hash) return ''
  return `${hash.slice(0, 10)}…${hash.slice(-8)}`
}

function HashBox({ label, hash, tone = 'neutral', sub }) {
  const toneClasses = {
    neutral: 'border-border bg-bg text-text',
    accent: 'border-accent bg-accent/10 text-accent',
    success: 'border-success bg-success/10 text-success',
  }
  return (
    <div
      className={`rounded-lg border px-3 py-2 text-center ${toneClasses[tone]}`}
      title={hash}
    >
      <div className="text-[10px] uppercase tracking-wide opacity-70">{label}</div>
      <div className="font-mono text-xs">{truncate(hash)}</div>
      {sub && <div className="mt-0.5 text-[10px] opacity-70">{sub}</div>}
    </div>
  )
}

/**
 * Educational visualization of the exact Merkle proof a node just
 * submitted: the leaf hash, every sibling-hash combination step, and the
 * resulting root, using the real on-chain values — not a mock diagram.
 */
export default function MerkleProofVisualization({
  fragmentHash,
  globalFragmentIndex,
  proof,
  merkleRoot,
}) {
  const leaf = computeLeaf(globalFragmentIndex, fragmentHash)
  const { steps, root } = computeProofPath(leaf, proof)
  const matches = root.toLowerCase() === merkleRoot.toLowerCase()

  // Render root-down-to-leaf: reverse the bottom-up computation steps.
  const displaySteps = [...steps].reverse()

  return (
    <div className="w-full max-w-md">
      <p className="mb-3 text-center text-xs font-medium uppercase tracking-wide text-text-muted">
        Merkle proof path (real hashes)
      </p>

      <div className="flex flex-col items-center gap-1">
        <HashBox
          label="On-chain Merkle root"
          hash={merkleRoot}
          tone={matches ? 'success' : 'neutral'}
          sub={matches ? '✓ matches computed root' : undefined}
        />

        {displaySteps.map((step, i) => (
          <div key={i} className="flex w-full flex-col items-center gap-1">
            <div className="h-4 w-px bg-border" />
            <div className="text-[10px] text-text-muted">
              keccak256({step.currentIsLeft ? 'left, right' : 'right, left'})
            </div>
            <div className="flex w-full items-center justify-center gap-2">
              <HashBox
                label={step.currentIsLeft ? 'Left (yours)' : 'Left (sibling)'}
                hash={step.left}
                tone={step.currentIsLeft ? 'accent' : 'neutral'}
              />
              <span className="text-text-muted">+</span>
              <HashBox
                label={step.currentIsLeft ? 'Right (sibling)' : 'Right (yours)'}
                hash={step.right}
                tone={step.currentIsLeft ? 'neutral' : 'accent'}
              />
            </div>
          </div>
        ))}

        <div className="h-4 w-px bg-border" />
        <HashBox
          label={`Your fragment leaf (global fragment ${globalFragmentIndex})`}
          hash={leaf}
          tone="accent"
          sub={`keccak256(fragmentIndex, fragmentHash) — fragmentHash: ${truncate(fragmentHash)}`}
        />
      </div>
    </div>
  )
}
