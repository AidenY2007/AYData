import { useEffect, useState } from 'react'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '../../lib/firebase.js'
import Card from '../../components/ui/Card.jsx'

export default function ClientsOverview() {
  const [clients, setClients] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const usersQuery = query(collection(db, 'users'), where('role', '==', 'client'))
      const usersSnap = await getDocs(usersQuery)

      const results = await Promise.all(
        usersSnap.docs.map(async (d) => {
          const data = d.data()
          const filesQuery = query(collection(db, 'files'), where('clientUid', '==', d.id))
          const filesSnap = await getDocs(filesQuery)
          const totalBytes = filesSnap.docs.reduce((sum, f) => sum + (f.data().sizeBytes ?? 0), 0)
          return { uid: d.id, ...data, fileCount: filesSnap.size, totalBytes }
        })
      )

      if (!cancelled) {
        setClients(results)
        setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <Card>
      <h2 className="mb-4 text-lg font-medium">Clients</h2>
      {loading && <p className="text-sm text-text-muted">Loading…</p>}
      {!loading && clients.length === 0 && (
        <p className="text-sm text-text-muted">No clients signed up yet.</p>
      )}
      <div className="flex flex-col gap-3">
        {clients.map((c) => (
          <div key={c.uid} className="rounded-lg border border-border p-4">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-sm font-medium">{c.firstName}</span>
              <span className="text-xs text-text-muted">{c.email}</span>
            </div>
            <p className="text-xs text-text-muted">
              {c.walletAddress ?? 'no wallet linked'} · {c.fileCount} file
              {c.fileCount === 1 ? '' : 's'} uploaded · {(c.totalBytes / 1_000_000).toFixed(2)} MB
              total
            </p>
          </div>
        ))}
      </div>
    </Card>
  )
}
