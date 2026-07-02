import { useEffect, useState } from 'react'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { getBytes, ref } from 'firebase/storage'
import { db, storage } from '../../lib/firebase.js'
import { buildTreeFromHashes, fragmentIndexesForGroup, getProofForIndex } from '../../lib/merkle.js'
import { downloadBlob, downloadJson } from '../../lib/download.js'
import { useWallet } from '../../contexts/walletContext.jsx'
import Card from '../../components/ui/Card.jsx'
import Button from '../../components/ui/Button.jsx'
import Badge from '../../components/ui/Badge.jsx'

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

export default function MyFiles() {
  const { address } = useWallet()
  const [files, setFiles] = useState([])
  const [error, setError] = useState(null)
  const [redownloadingId, setRedownloadingId] = useState(null)

  useEffect(() => {
    if (!address) return
    let cancelled = false
    async function load() {
      const q = query(collection(db, 'files'), where('groupOwners', 'array-contains', address))
      const snap = await getDocs(q)
      if (!cancelled) setFiles(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    }
    load()
    return () => {
      cancelled = true
    }
  }, [address])

  async function handleRedownload(file) {
    setError(null)
    setRedownloadingId(file.id)
    try {
      const groupIndex = file.groupOwners.indexOf(address)
      const fragDocs = await getDocs(collection(db, 'files', file.id, 'fragments'))
      const hashes = new Array(16)
      const paths = new Array(16)
      fragDocs.forEach((d) => {
        const i = Number(d.id)
        hashes[i] = d.data().hash
        paths[i] = d.data().storagePath
      })
      const { tree } = buildTreeFromHashes(hashes)

      for (const i of fragmentIndexesForGroup(groupIndex)) {
        if (!paths[i] || !hashes[i]) {
          throw new Error(`Missing fragment metadata for index ${i}.`)
        }
        const bytes = await withTimeout(
          getBytes(ref(storage, paths[i])),
          15000,
          `downloading fragment ${i}`
        )
        downloadBlob(`${file.fileName}-fragment-${i}.bin`, new Blob([bytes]))
        await sleep(200)

        const proof = getProofForIndex(tree, i)
        downloadJson(`${file.fileName}-fragment-${i}-proof.json`, {
          fragmentIndex: i,
          fragmentHash: hashes[i],
          merkleRoot: file.merkleRoot,
          proof,
        })
        await sleep(200)
      }
    } catch (err) {
      setError(
        'Could not re-download fragments (likely already cleared from storage after full claim). ' +
          err.message
      )
    } finally {
      setRedownloadingId(null)
    }
  }

  return (
    <Card>
      <h2 className="mb-4 text-lg font-medium">Files you store</h2>
      {error && <p className="mb-4 text-sm text-danger">{error}</p>}
      {files.length === 0 && (
        <p className="text-sm text-text-muted">You haven't claimed any files yet.</p>
      )}
      <div className="flex flex-col gap-3">
        {files.map((f) => {
          const groupIndex = f.groupOwners.indexOf(address)
          return (
            <div
              key={f.id}
              className="flex items-center justify-between gap-4 rounded-lg border border-border p-4"
            >
              <div>
                <p className="text-sm font-medium">{f.fileName}</p>
                <p className="text-xs text-text-muted">
                  Group {groupIndex} (fragments {groupIndex * 4}-{groupIndex * 4 + 3})
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Badge tone={f.status === 'fully_claimed' ? 'success' : 'neutral'}>
                  {f.status === 'fully_claimed' ? 'Under verification' : 'Awaiting other nodes'}
                </Badge>
                <Button
                  variant="secondary"
                  onClick={() => handleRedownload(f)}
                  disabled={redownloadingId === f.id}
                >
                  {redownloadingId === f.id ? 'Fetching…' : 'Re-download'}
                </Button>
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
