import { useState } from 'react'
import { useWallet } from '../../contexts/walletContext.jsx'
import Button from '../../components/ui/Button.jsx'
import UploadFile from './UploadFile.jsx'
import ClientDashboard from './ClientDashboard.jsx'

export default function ClientPortal() {
  const { address, isConnected, isCorrectChain, connecting, error, connect } = useWallet()
  const [refreshKey, setRefreshKey] = useState(0)

  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="mb-6 text-2xl font-semibold">Client portal</h1>

      {!isConnected ? (
        <div className="mb-6 flex items-center justify-between rounded-lg border border-border bg-surface p-4">
          <span className="text-sm text-text-muted">
            Connect your wallet to upload files.
          </span>
          <Button onClick={connect} disabled={connecting}>
            {connecting ? 'Connecting…' : 'Connect wallet'}
          </Button>
        </div>
      ) : (
        <div className="mb-6 rounded-lg border border-border bg-surface p-4 text-xs text-text-muted">
          Connected: {address} {isCorrectChain ? '' : '— switch to Sepolia'}
        </div>
      )}
      {error && <p className="mb-6 text-sm text-danger">{error}</p>}

      <div className="mb-8">
        <UploadFile onUploaded={() => setRefreshKey((k) => k + 1)} />
      </div>

      <ClientDashboard refreshKey={refreshKey} />
    </div>
  )
}
