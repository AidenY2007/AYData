import { useEffect, useState } from 'react'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '../../lib/firebase.js'
import { buildTreeFromHashes, getProofForIndex, groupForFragmentIndex } from '../../lib/merkle.js'
import { getEngineContract, getReadOnlyEngineContract } from '../../lib/contracts.js'
import { useWallet } from '../../contexts/walletContext.jsx'
import Card from '../../components/ui/Card.jsx'
import Button from '../../components/ui/Button.jsx'
import Badge from '../../components/ui/Badge.jsx'
import Tabs from '../../components/ui/Tabs.jsx'

export default function SubmitProof() {
  const { address, getSigner } = useWallet()
  const [fragmentToVerify, setFragmentToVerify] = useState(null)
  const [roundId, setRoundId] = useState(null)
  const [eligibleFiles, setEligibleFiles] = useState([])
  const [activeTab, setActiveTab] = useState(null)
  const [results, setResults] = useState({})
  const [submittingId, setSubmittingId] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!address) return
    let cancelled = false
    async function load() {
      const engine = getReadOnlyEngineContract()
      const frag = Number(await engine.fragmentToVerify())
      const round = Number(await engine.roundId())
      if (cancelled) return
      setFragmentToVerify(frag)
      setRoundId(round)

      const myGroup = groupForFragmentIndex(frag)
      const q = query(
        collection(db, 'files'),
        where('groupOwners', 'array-contains', address),
        where('status', '==', 'fully_claimed')
      )
      const snap = await getDocs(q)
      const files = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((f) => f.groupOwners.indexOf(address) === myGroup)

      const submitted = {}
      for (const f of files) {
        const wasSubmitted = await engine.submittedThisRound(round, address, f.onChainFileId)
        const wasCorrect = wasSubmitted
          ? await engine.verifiedCorrectThisRound(round, address, f.onChainFileId)
          : null
        submitted[f.id] = { submitted: wasSubmitted, correct: wasCorrect }
      }

      if (!cancelled) {
        setEligibleFiles(files)
        setResults(submitted)
        setActiveTab(files[0]?.id ?? null)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [address])

  async function handleSubmit(file) {
    setError(null)
    setSubmittingId(file.id)
    try {
      const fragDocs = await getDocs(collection(db, 'files', file.id, 'fragments'))
      const hashes = new Array(16)
      fragDocs.forEach((d) => {
        hashes[Number(d.id)] = d.data().hash
      })
      const { tree } = buildTreeFromHashes(hashes)
      const proof = getProofForIndex(tree, fragmentToVerify)

      const signer = await getSigner()
      const engine = getEngineContract(signer)
      const tx = await engine.submitProof(file.onChainFileId, hashes[fragmentToVerify], proof)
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
        <p className="text-sm text-text-muted">Loading current round…</p>
      </Card>
    )
  }

  return (
    <Card>
      <h2 className="mb-1 text-lg font-medium">Submit proof</h2>
      <p className="mb-4 text-sm text-text-muted">
        Round #{roundId} — fragment {fragmentToVerify} is being audited this round.
      </p>

      {error && <p className="mb-4 text-sm text-danger">{error}</p>}

      {eligibleFiles.length === 0 ? (
        <p className="text-sm text-text-muted">
          None of your stored files hold fragment {fragmentToVerify} this round.
        </p>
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
                    <p className="text-sm text-text-muted">Fragment index</p>
                    <p className="text-3xl font-semibold">{fragmentToVerify}</p>
                  </div>
                  <p className="max-w-md text-center text-xs text-text-muted">
                    Submitting the Merkle proof for this fragment against the file's
                    on-chain root. The contract verifies it live.
                  </p>

                  {result?.submitted ? (
                    <Badge tone={result.correct ? 'success' : 'danger'}>
                      {result.correct === null
                        ? 'Submitted'
                        : result.correct
                          ? 'Verified — awarded on next admin sweep'
                          : 'Failed verification — will be slashed'}
                    </Badge>
                  ) : (
                    <Button onClick={() => handleSubmit(f)} disabled={submittingId === f.id}>
                      {submittingId === f.id ? 'Submitting…' : 'Submit proof'}
                    </Button>
                  )}
                </div>
              )
            })}
        </>
      )}
    </Card>
  )
}
