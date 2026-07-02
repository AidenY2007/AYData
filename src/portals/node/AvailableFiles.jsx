import { useEffect, useState } from 'react'
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
} from 'firebase/firestore'
import { getBytes, ref, updateMetadata } from 'firebase/storage'
import { db, storage } from '../../lib/firebase.js'
import { buildTreeFromHashes, fragmentIndexesForGroup, getProofForIndex } from '../../lib/merkle.js'
import { getEngineContract } from '../../lib/contracts.js'
import { useAuth } from '../../contexts/authContext.jsx'
import { useWallet } from '../../contexts/walletContext.jsx'
import { downloadBlob, downloadJson } from '../../lib/download.js'
import Card from '../../components/ui/Card.jsx'
import Button from '../../components/ui/Button.jsx'
import ProgressBar from '../../components/ui/ProgressBar.jsx'

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Timed out after ${ms / 1000}s: ${label}`)), ms)
    ),
  ])
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export default function AvailableFiles() {
  const { user } = useAuth()
  const { address, getSigner } = useWallet()
  const [files, setFiles] = useState([])
  const [claimingId, setClaimingId] = useState(null)
  const [claimStep, setClaimStep] = useState('')
  const [error, setError] = useState(null)

  useEffect(() => {
    const q = query(
      collection(db, 'files'),
      where('status', 'in', ['pending', 'partially_claimed']),
      orderBy('createdAt', 'desc')
    )
    const unsub = onSnapshot(q, (snap) => {
      setFiles(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    })
    return () => unsub()
  }, [])

  async function handleStore(file) {
    if (file.onChainFileId === null || file.onChainFileId === undefined) {
      setError('This file has not finished recording on-chain yet. Try again shortly.')
      return
    }
    setError(null)
    setClaimingId(file.id)
    try {
      setClaimStep('Waiting for on-chain confirmation…')
      const signer = await getSigner()
      const engine = getEngineContract(signer)
      const tx = await engine.claimGroup(file.onChainFileId)
      const receipt = await tx.wait()

      let groupIndex = null
      for (const log of receipt.logs) {
        try {
          const parsed = engine.interface.parseLog(log)
          if (parsed?.name === 'GroupClaimed') {
            groupIndex = Number(parsed.args.groupIndex)
            break
          }
        } catch {
          // not this contract's event
        }
      }
      if (groupIndex === null) throw new Error('Could not determine claimed group')

      setClaimStep('Fetching fragment metadata…')
      // fetch all 16 fragment hashes to rebuild the tree and compute proofs
      const fragDocs = await getDocs(collection(db, 'files', file.id, 'fragments'))
      const hashes = new Array(16)
      const paths = new Array(16)
      fragDocs.forEach((d) => {
        const i = Number(d.id)
        hashes[i] = d.data().hash
        paths[i] = d.data().storagePath
      })
      const { tree } = buildTreeFromHashes(hashes)

      const myIndexes = fragmentIndexesForGroup(groupIndex)
      let fragNum = 0
      for (const i of myIndexes) {
        fragNum += 1
        if (!paths[i] || !hashes[i]) {
          throw new Error(`Missing fragment metadata for index ${i} — the file's fragment docs look incomplete.`)
        }

        setClaimStep(`Claiming access to fragment ${fragNum} of ${myIndexes.length}…`)
        const fragmentRef = ref(storage, paths[i])
        // Claim read access to this fragment by stamping our own Firebase
        // uid into its metadata (Storage rules gate reads on this — this
        // project doesn't have Storage/Firestore cross-service rule calls
        // enabled, so ownership can't be checked via a Firestore lookup).
        await withTimeout(
          updateMetadata(fragmentRef, { customMetadata: { ownerUid: user.uid } }),
          15000,
          `claiming fragment ${i}`
        )

        setClaimStep(`Downloading fragment ${fragNum} of ${myIndexes.length}…`)
        const bytes = await withTimeout(getBytes(fragmentRef), 15000, `downloading fragment ${i}`)
        downloadBlob(`${file.fileName}-fragment-${i}.bin`, new Blob([bytes]))
        await sleep(200) // give the browser a beat between auto-triggered downloads

        const proof = getProofForIndex(tree, i)
        downloadJson(`${file.fileName}-fragment-${i}-proof.json`, {
          fragmentIndex: i,
          fragmentHash: hashes[i],
          merkleRoot: file.merkleRoot,
          proof,
        })
        await sleep(200)
      }

      setClaimStep('Recording claim…')
      const fileSnap = await getDoc(doc(db, 'files', file.id))
      const current = fileSnap.data()
      const groupOwners = [...current.groupOwners]
      groupOwners[groupIndex] = address
      const groupsClaimed = (current.groupsClaimed ?? 0) + 1
      await updateDoc(doc(db, 'files', file.id), {
        groupOwners,
        groupsClaimed,
        status: groupsClaimed >= 4 ? current.status : 'partially_claimed',
      })
    } catch (err) {
      setError(err.message)
    } finally {
      setClaimingId(null)
    }
  }

  return (
    <Card>
      <h2 className="mb-4 text-lg font-medium">Available files</h2>
      {error && <p className="mb-4 text-sm text-danger">{error}</p>}
      {files.length === 0 && (
        <p className="text-sm text-text-muted">No pending files right now.</p>
      )}
      <div className="flex flex-col gap-3">
        {files.map((f) => (
          <div
            key={f.id}
            className="flex items-center justify-between gap-4 rounded-lg border border-border p-4"
          >
            <div className="flex-1">
              <p className="text-sm font-medium">{f.fileName}</p>
              <p className="mb-2 text-xs text-text-muted">
                {(f.sizeBytes / 1_000_000).toFixed(2)} MB · {f.groupsClaimed ?? 0}/4 groups
                claimed
              </p>
              <ProgressBar value={f.groupsClaimed ?? 0} max={4} />
              {claimingId === f.id && (
                <p className="mt-1 text-xs text-text-muted">{claimStep}</p>
              )}
            </div>
            <Button
              onClick={() => handleStore(f)}
              disabled={claimingId === f.id || (f.groupOwners ?? []).includes(address)}
            >
              {claimingId === f.id ? 'Storing…' : 'Store'}
            </Button>
          </div>
        ))}
      </div>
    </Card>
  )
}
