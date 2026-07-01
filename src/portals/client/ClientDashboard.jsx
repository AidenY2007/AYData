import { useEffect, useState } from 'react'
import { collection, onSnapshot, orderBy, query, where } from 'firebase/firestore'
import { db } from '../../lib/firebase.js'
import { useAuth } from '../../contexts/authContext.jsx'
import Card from '../../components/ui/Card.jsx'
import Badge from '../../components/ui/Badge.jsx'
import ProgressBar from '../../components/ui/ProgressBar.jsx'

const STATUS_TONE = {
  pending: 'neutral',
  partially_claimed: 'accent',
  fully_claimed: 'success',
}

const STATUS_LABEL = {
  pending: 'Pending',
  partially_claimed: 'Partially claimed',
  fully_claimed: 'Fully claimed',
}

export default function ClientDashboard({ refreshKey }) {
  const { user } = useAuth()
  const [files, setFiles] = useState([])

  useEffect(() => {
    if (!user) return
    const q = query(
      collection(db, 'files'),
      where('clientUid', '==', user.uid),
      orderBy('createdAt', 'desc')
    )
    const unsub = onSnapshot(q, (snap) => {
      setFiles(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    })
    return () => unsub()
  }, [user, refreshKey])

  return (
    <Card>
      <h2 className="mb-4 text-lg font-medium">Your uploads</h2>
      {files.length === 0 && (
        <p className="text-sm text-text-muted">No files uploaded yet.</p>
      )}
      <div className="flex flex-col gap-3">
        {files.map((f) => (
          <div key={f.id} className="rounded-lg border border-border p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium">{f.fileName}</span>
              <Badge tone={STATUS_TONE[f.status] ?? 'neutral'}>
                {STATUS_LABEL[f.status] ?? f.status}
              </Badge>
            </div>
            <ProgressBar value={f.groupsClaimed ?? 0} max={4} className="mb-2" />
            <p className="text-xs text-text-muted">
              {(f.sizeBytes / 1_000_000).toFixed(2)} MB · {f.groupsClaimed ?? 0}/4 groups
              claimed
            </p>
          </div>
        ))}
      </div>
    </Card>
  )
}
