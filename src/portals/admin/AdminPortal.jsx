import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { auth } from '../../lib/firebase.js'
import { useWallet } from '../../contexts/walletContext.jsx'
import Button from '../../components/ui/Button.jsx'
import Tabs from '../../components/ui/Tabs.jsx'
import AllFiles from './AllFiles.jsx'
import NodesOverview from './NodesOverview.jsx'
import ClientsOverview from './ClientsOverview.jsx'
import RoundControl from './RoundControl.jsx'
import ContractEth from './ContractEth.jsx'
import AydHolders from './AydHolders.jsx'
import EconomicParams from './EconomicParams.jsx'

export default function AdminPortal() {
  const [status, setStatus] = useState('checking') // checking | authorized | denied
  const [tab, setTab] = useState('round')
  const { address, isConnected, connecting, connect } = useWallet()

  useEffect(() => {
    let cancelled = false
    async function check() {
      const user = auth.currentUser
      if (!user) {
        if (!cancelled) setStatus('denied')
        return
      }
      let result = await user.getIdTokenResult()
      if (!result.claims.admin) {
        result = await user.getIdTokenResult(true)
      }
      if (!cancelled) setStatus(result.claims.admin ? 'authorized' : 'denied')
    }
    check()
    return () => {
      cancelled = true
    }
  }, [])

  if (status === 'checking') {
    return <div className="p-8 text-center text-text-muted">Checking access…</div>
  }

  if (status === 'denied') {
    return (
      <div className="mx-auto max-w-md p-8 text-center text-text-muted">
        Not authorized.{' '}
        <Link to="/admin" className="underline">
          Enter admin code
        </Link>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-12">
      <h1 className="mb-6 text-2xl font-semibold">Admin dashboard</h1>

      <div className="mb-6 flex items-center justify-between rounded-lg border border-border bg-surface p-4 text-sm">
        <span className="text-text-muted">
          {isConnected ? `Payout wallet connected: ${address}` : 'Connect the admin payout wallet'}
        </span>
        {!isConnected && (
          <Button variant="secondary" onClick={connect} disabled={connecting}>
            {connecting ? 'Connecting…' : 'Connect wallet'}
          </Button>
        )}
      </div>

      <Tabs
        tabs={[
          { value: 'round', label: 'Verification round' },
          { value: 'files', label: 'All files' },
          { value: 'nodes', label: 'Nodes' },
          { value: 'clients', label: 'Clients' },
          { value: 'eth', label: 'Contract ETH' },
          { value: 'ayd', label: 'AYD Holders' },
          { value: 'params', label: 'Parameters' },
        ]}
        active={tab}
        onChange={setTab}
      />

      <div className="mt-6">
        {tab === 'round' && <RoundControl />}
        {tab === 'files' && <AllFiles />}
        {tab === 'nodes' && <NodesOverview />}
        {tab === 'clients' && <ClientsOverview />}
        {tab === 'eth' && <ContractEth />}
        {tab === 'ayd' && <AydHolders />}
        {tab === 'params' && <EconomicParams />}
      </div>
    </div>
  )
}
