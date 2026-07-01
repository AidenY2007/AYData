import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { getReadOnlyEngineContract } from '../lib/contracts.js'
import StatCard from '../components/ui/StatCard.jsx'
import Card from '../components/ui/Card.jsx'
import Button from '../components/ui/Button.jsx'

function formatGb(bytes) {
  if (bytes === null) return '—'
  return (Number(bytes) / 1_000_000_000).toFixed(4)
}

export default function Home() {
  const [totalBytes, setTotalBytes] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const engine = getReadOnlyEngineContract()
        const bytes = await engine.totalGbStoredBytes()
        if (!cancelled) setTotalBytes(bytes)
      } catch (e) {
        if (!cancelled) setError(e.message)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="mx-auto max-w-6xl px-6 py-16">
      <div className="mb-16 text-center">
        <h1 className="text-5xl font-semibold tracking-tight">AYData</h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-text-muted">
          An educational visualization of decentralized storage: files split into
          fragments, distributed across independent storage nodes, and verified
          on-chain with Merkle proofs on the Sepolia testnet.
        </p>
      </div>

      <div className="mb-16 flex justify-center">
        <StatCard
          label="Total Data Stored"
          value={error ? '—' : `${formatGb(totalBytes)} GB`}
          sub={error ? 'Could not reach the contract' : 'Tallied on-chain at upload time'}
          className="w-full max-w-sm text-center"
        />
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <Card className="flex flex-col items-center gap-4 py-10 text-center">
          <h2 className="text-xl font-medium">I have data to store</h2>
          <p className="text-sm text-text-muted">
            Upload a file, watch it split into 16 fragments, and pay the network
            to distribute it across 4 storage nodes.
          </p>
          <Link to="/client/auth">
            <Button variant="primary">Sign up as a client</Button>
          </Link>
        </Card>
        <Card className="flex flex-col items-center gap-4 py-10 text-center">
          <h2 className="text-xl font-medium">I want to store data</h2>
          <p className="text-sm text-text-muted">
            Stake Sepolia ETH as collateral, claim fragments from pending files,
            and earn AYD for successful Merkle proof verifications.
          </p>
          <Link to="/node/auth">
            <Button variant="primary">Sign up as a storage provider</Button>
          </Link>
        </Card>
      </div>
    </div>
  )
}
