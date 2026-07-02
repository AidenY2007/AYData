import { useEffect, useState } from 'react'
import { keccak256 } from 'ethers'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '../../lib/firebase.js'
import { FRAGMENTS_PER_GROUP } from '../../lib/merkle.js'
import { getEngineContract, getReadOnlyEngineContract } from '../../lib/contracts.js'
import { useWallet } from '../../contexts/walletContext.jsx'
import Card from '../../components/ui/Card.jsx'
import Button from '../../components/ui/Button.jsx'
import Badge from '../../components/ui/Badge.jsx'
import Tabs from '../../components/ui/Tabs.jsx'
import MerkleProofVisualization from './MerkleProofVisualization.jsx'

function readAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsText(file)
  })
}

export default function SubmitProof() {
  const { address, getSigner } = useWallet()
  const [fragmentToVerify, setFragmentToVerify] = useState(null)
  const [roundId, setRoundId] = useState(null)
  const [eligibleFiles, setEligibleFiles] = useState([])
  const [activeTab, setActiveTab] = useState(null)
  const [results, setResults] = useState({})
  const [selectedFragments, setSelectedFragments] = useState({}) // fileId -> browser File (.bin)
  const [selectedProofs, setSelectedProofs] = useState({}) // fileId -> browser File (.json)
  const [visualData, setVisualData] = useState({}) // fileId -> { fragmentHash, globalFragmentIndex, proof, merkleRoot }
  const [submittingId, setSubmittingId] = useState(null)
  const [error, setError] = useState(null)

  async function load() {
    if (!address) return
    setError(null)
    try {
      const engine = getReadOnlyEngineContract()
      const frag = Number(await engine.fragmentToVerify())
      const round = Number(await engine.roundId())
      setFragmentToVerify(frag)
      setRoundId(round)

      // Every file this node stores is eligible every round — the fragment
      // slot (0-3) is local to each node's own 4 claimed fragments, not a
      // global index, so all 4 nodes storing a file are audited together.
      const q = query(
        collection(db, 'files'),
        where('groupOwners', 'array-contains', address),
        where('status', '==', 'fully_claimed')
      )
      const snap = await getDocs(q)
      const files = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((f) => f.onChainFileId !== null && f.onChainFileId !== undefined)

      const submitted = {}
      // Batched instead of sequential — a long sequential chain of reads
      // against a shared/rate-limited RPC is what let one transient
      // failure silently wipe out the whole list (the bug behind files
      // appearing to vanish after an admin round change).
      const entries = await Promise.all(
        files.map(async (f) => {
          const wasSubmitted = await engine.submittedThisRound(round, address, f.onChainFileId)
          const wasCorrect = wasSubmitted
            ? await engine.verifiedCorrectThisRound(round, address, f.onChainFileId)
            : null
          return [f.id, { submitted: wasSubmitted, correct: wasCorrect }]
        })
      )
      for (const [id, result] of entries) submitted[id] = result

      setEligibleFiles(files)
      setResults(submitted)
      setActiveTab((prev) => (files.some((f) => f.id === prev) ? prev : (files[0]?.id ?? null)))
    } catch (err) {
      setError(`Could not load your files for this round: ${err.message}`)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address])

  function globalIndexFor(file) {
    const group = file.groupOwners.indexOf(address)
    return group * FRAGMENTS_PER_GROUP + fragmentToVerify
  }

  async function handleSubmit(file) {
    const uploadedFragment = selectedFragments[file.id]
    const uploadedProofFile = selectedProofs[file.id]
    if (!uploadedFragment || !uploadedProofFile) {
      setError('Select both your fragment file (.bin) and your Merkle proof file (.json).')
      return
    }

    setError(null)
    setSubmittingId(file.id)
    try {
      // Hash computed fresh from whatever bytes were actually uploaded —
      // NOT trusted from Firestore — so verification only succeeds if the
      // node genuinely still holds the correct fragment data.
      const uploadedBytes = new Uint8Array(await uploadedFragment.arrayBuffer())
      const uploadedHash = keccak256(uploadedBytes)

      // The sibling-hash proof comes entirely from the file the node
      // uploads — a real Merkle proof submission, not something the app
      // derives on their behalf.
      let proofJson
      try {
        proofJson = JSON.parse(await readAsText(uploadedProofFile))
      } catch {
        throw new Error('That proof file is not valid JSON.')
      }
      const proof = proofJson.proof
      if (!Array.isArray(proof) || proof.length === 0 || !proof.every((p) => /^0x[0-9a-fA-F]{64}$/.test(p))) {
        throw new Error('That proof file does not contain a valid "proof" array of 32-byte hashes.')
      }

      const globalIndex = globalIndexFor(file)

      const signer = await getSigner()
      const engine = getEngineContract(signer)
      const tx = await engine.submitProof(file.onChainFileId, uploadedHash, proof)
      const receipt = await tx.wait()

      let valid = null
      for (const log of receipt.logs) {
        try {
          const parsed = engine.interface.parseLog(log)
          if (parsed?.name === 'ProofSubmitted') {
            valid = parsed.args.valid
            break
          }
        } catch {
          // ignore
        }
      }

      if (valid) {
        setVisualData((prev) => ({
          ...prev,
          [file.id]: {
            fragmentHash: uploadedHash,
            globalFragmentIndex: globalIndex,
            proof,
            merkleRoot: file.merkleRoot,
          },
        }))
      }

      setResults((prev) => ({ ...prev, [file.id]: { submitted: true, correct: valid } }))
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmittingId(null)
    }
  }

  if (fragmentToVerify === null) {
    return (
      <Card>
        {error ? (
          <>
            <p className="mb-3 text-sm text-danger">{error}</p>
            <Button variant="secondary" onClick={load}>
              Retry
            </Button>
          </>
        ) : (
          <p className="text-sm text-text-muted">Loading current round…</p>
        )}
      </Card>
    )
  }

  return (
    <Card>
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-lg font-medium">Submit proof</h2>
        <Button variant="ghost" onClick={load}>
          Refresh
        </Button>
      </div>
      <p className="mb-4 text-sm text-text-muted">
        Round #{roundId} — every node's local fragment slot {fragmentToVerify} is being
        audited this round.
      </p>

      {error && <p className="mb-4 text-sm text-danger">{error}</p>}

      {eligibleFiles.length === 0 ? (
        <p className="text-sm text-text-muted">You don't currently store any fully-claimed files.</p>
      ) : (
        <>
          <Tabs
            tabs={eligibleFiles.map((f) => ({ value: f.id, label: f.fileName }))}
            active={activeTab}
            onChange={setActiveTab}
          />
          {eligibleFiles
            .filter((f) => f.id === activeTab)
            .map((f) => {
              const result = results[f.id]
              return (
                <div key={f.id} className="mt-6 flex flex-col items-center gap-4 py-6">
                  <div className="text-center">
                    <p className="text-sm text-text-muted">
                      Your fragment slot {fragmentToVerify} (global fragment{' '}
                      {globalIndexFor(f)} of this file)
                    </p>
                    <p className="text-3xl font-semibold">{fragmentToVerify}</p>
                  </div>
                  <p className="max-w-md text-center text-xs text-text-muted">
                    Upload both the fragment-{globalIndexFor(f)}.bin and
                    fragment-{globalIndexFor(f)}-proof.json files you downloaded when you
                    claimed this file. The contract recomputes your fragment's hash from
                    what you upload and verifies it against the on-chain Merkle root using
                    the sibling hashes from your proof file — it only accepts it if you
                    actually still have the right data.
                  </p>

                  {result?.submitted ? (
                    <>
                      {result.correct && visualData[f.id] && (
                        <MerkleProofVisualization {...visualData[f.id]} />
                      )}
                      <Badge tone={result.correct ? 'success' : 'danger'}>
                        {result.correct === null
                          ? 'Submitted'
                          : result.correct
                            ? 'Verified — awarded on next admin sweep'
                            : 'Failed verification — will be slashed'}
                      </Badge>
                    </>
                  ) : (
                    <>
                      <label className="flex flex-col gap-1.5 text-left">
                        <span className="text-xs font-medium text-text-muted">
                          Fragment file (.bin)
                        </span>
                        <input
                          type="file"
                          onChange={(e) =>
                            setSelectedFragments((prev) => ({
                              ...prev,
                              [f.id]: e.target.files?.[0] ?? null,
                            }))
                          }
                          className="text-sm text-text-muted file:mr-4 file:rounded-lg file:border-0 file:bg-border file:px-4 file:py-2 file:text-sm file:text-text"
                        />
                      </label>
                      <label className="flex flex-col gap-1.5 text-left">
                        <span className="text-xs font-medium text-text-muted">
                          Merkle proof file (.json)
                        </span>
                        <input
                          type="file"
                          accept="application/json"
                          onChange={(e) =>
                            setSelectedProofs((prev) => ({
                              ...prev,
                              [f.id]: e.target.files?.[0] ?? null,
                            }))
                          }
                          className="text-sm text-text-muted file:mr-4 file:rounded-lg file:border-0 file:bg-border file:px-4 file:py-2 file:text-sm file:text-text"
                        />
                      </label>
                      <Button
                        onClick={() => handleSubmit(f)}
                        disabled={
                          submittingId === f.id ||
                          !selectedFragments[f.id] ||
                          !selectedProofs[f.id]
                        }
                      >
                        {submittingId === f.id ? 'Submitting…' : 'Submit proof'}
                      </Button>
                    </>
                  )}
                </div>
              )
            })}
        </>
      )}
    </Card>
  )
}
