import { useEffect, useState } from 'react'
import { formatEther } from 'ethers'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '../../lib/firebase.js'
import { getReadOnlyEngineContract, getReadOnlyTokenContract } from '../../lib/contracts.js'
import Card from '../../components/ui/Card.jsx'

export default function NodesOverview() {
  const [nodes, setNodes] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const q = query(collection(db, 'users'), where('role', '==', 'node'))
      const snap = await getDocs(q)
      const token = getReadOnlyTokenContract()
      const engine = getReadOnlyEngineContract()

      const results = await Promise.all(
        snap.docs.map(async (d) => {
          const data = d.data()
          if (!data.walletAddress) {
            return { uid: d.id, ...data, balance: null, reliability: null, fileCount: null }
          }
          const balance = await token.balanceOf(data.walletAddress)
          const [successCount, totalCount] = await engine.reliabilityRate(data.walletAddress)
          const fileIds = await engine.getNodeFiles(data.walletAddress)
          return {
            uid: d.id,
            ...data,
            balance,
            reliability: { successCount, totalCount },
            fileCount: fileIds.length,
          }
        })
      )
      if (!cancelled) {
        setNodes(results)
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
      <h2 className="mb-4 text-lg font-medium">Nodes</h2>
      {loading && <p className="text-sm text-text-muted">Loading…</p>}
      {!loading && nodes.length === 0 && (
        <p className="text-sm text-text-muted">No nodes signed up yet.</p>
      )}
      <div className="flex flex-col gap-3">
        {nodes.map((n) => (
          <div key={n.uid} className="rounded-lg border border-border p-4">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-sm font-medium">{n.firstName}</span>
              <span className="text-xs text-text-muted">{n.walletAddress ?? 'no wallet linked'}</span>
            </div>
            <p className="text-xs text-text-muted">
              {n.balance !== null ? `${formatEther(n.balance)} AYD` : 'not registered on-chain'}
              {n.reliability && ` · ${n.reliability.successCount}/${n.reliability.totalCount} proofs`}
              {n.fileCount !== null && ` · storing ${n.fileCount} files`}
            </p>
          </div>
        ))}
      </div>
    </Card>
  )
}
