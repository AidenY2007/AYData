import { useEffect, useState } from 'react'
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore'
import { db } from '../../lib/firebase.js'
import Card from '../../components/ui/Card.jsx'
import Badge from '../../components/ui/Badge.jsx'
import ProgressBar from '../../components/ui/ProgressBar.jsx'

const STATUS_TONE = {
  pending: 'neutral',
  partially_claimed: 'accent',
  fully_claimed: 'success',
}

export default function AllFiles() {
  const [files, setFiles] = useState([])

  useEffect(() => {
    const q = query(collection(db, 'files'), orderBy('createdAt', 'desc'))
    const unsub = onSnapshot(q, (snap) => {
      setFiles(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    })
    return () => unsub()
  }, [])

  return (
    <Card>
      <h2 className="mb-4 text-lg font-medium">All files</h2>
      {files.length === 0 && <p className="text-sm text-text-muted">No files yet.</p>}
      <div className="flex flex-col gap-3">
        {files.map((f) => (
          <div key={f.id} className="rounded-lg border border-border p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium">{f.fileName}</span>
              <Badge tone={STATUS_TONE[f.status] ?? 'neutral'}>
                {f.status ?? 'pending'}
              </Badge>
            </div>
            <ProgressBar value={f.groupsClaimed ?? 0} max={4} className="mb-2" />
            <p className="text-xs text-text-muted">
              {(f.sizeBytes / 1_000_000).toFixed(2)} MB · on-chain id{' '}
              {f.onChainFileId ?? 'pending'} · client {f.clientUid?.slice(0, 8)}…
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Groups: {(f.groupOwners ?? []).map((o) => (o ? `${o.slice(0, 6)}…` : '—')).join(', ')}
            </p>
          </div>
        ))}
      </div>
    </Card>
  )
}
