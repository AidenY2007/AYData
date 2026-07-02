import { useEffect, useState } from 'react'
import { formatEther, isAddress, parseEther } from 'ethers'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '../../lib/firebase.js'
import {
  contractInfo,
  getEngineContract,
  getReadOnlyEngineContract,
  getReadOnlyTokenContract,
} from '../../lib/contracts.js'
import { useWallet } from '../../contexts/walletContext.jsx'
import Card from '../../components/ui/Card.jsx'
import Input from '../../components/ui/Input.jsx'
import Button from '../../components/ui/Button.jsx'
import Badge from '../../components/ui/Badge.jsx'

export default function AydHolders() {
  const { isConnected, getSigner } = useWallet()
  const [holders, setHolders] = useState([])
  const [loading, setLoading] = useState(true)
  const [to, setTo] = useState('')
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState(null)

  async function refresh() {
    setLoading(true)
    const token = getReadOnlyTokenContract()
    const engine = getReadOnlyEngineContract()
    const admin = await engine.admin()
    const nodeAddresses = await engine.getAllNodes()

    const usersSnap = await getDocs(query(collection(db, 'users'), where('role', '==', 'node')))
    const emailByWallet = {}
    usersSnap.forEach((d) => {
      const data = d.data()
      if (data.walletAddress) emailByWallet[data.walletAddress.toLowerCase()] = data.email
    })

    const addresses = [
      { label: 'AYDataEngine (contract)', address: contractInfo.AYDataEngine.address },
      { label: 'Admin', address: admin },
      ...nodeAddresses.map((a) => ({
        label: emailByWallet[a.toLowerCase()] ?? 'Unknown node (no linked account)',
        address: a,
      })),
    ]

    const results = await Promise.all(
      addresses.map(async (a) => ({ ...a, balance: await token.balanceOf(a.address) }))
    )
    setHolders(results)
    setLoading(false)
  }

  useEffect(() => {
    refresh()
  }, [])

  async function handleTransfer(e) {
    e.preventDefault()
    setError(null)
    setMessage(null)

    if (!isAddress(to)) {
      setError('Enter a valid Ethereum address.')
      return
    }
    let value
    try {
      value = parseEther(amount)
    } catch {
      setError('Enter a valid AYD amount.')
      return
    }

    setBusy(true)
    try {
      const engine = getEngineContract(await getSigner())
      const tx = await engine.withdrawAYD(to, value)
      await tx.wait()
      setMessage(`Sent ${amount} AYD to ${to}.`)
      setTo('')
      setAmount('')
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const total = holders.reduce((sum, h) => sum + h.balance, 0n)

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <h2 className="mb-4 text-lg font-medium">AYD holders</h2>
        {loading && <p className="text-sm text-text-muted">Loading…</p>}
        <div className="flex flex-col gap-3">
          {holders.map((h) => (
            <div
              key={h.address}
              className="flex items-center justify-between rounded-lg border border-border p-4"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{h.label}</span>
                  {h.address === contractInfo.AYDataEngine.address && (
                    <Badge tone="accent">pool</Badge>
                  )}
                </div>
                <p className="text-xs text-text-muted">{h.address}</p>
              </div>
              <span className="text-sm font-medium">{formatEther(h.balance)} AYD</span>
            </div>
          ))}
        </div>
        {!loading && (
          <p className="mt-4 text-xs text-text-muted">
            Total across listed holders: {formatEther(total)} AYD (fixed 100 AYD supply
            overall)
          </p>
        )}
      </Card>

      <Card>
        <h2 className="mb-1 text-lg font-medium">Transfer contract AYD</h2>
        <p className="mb-4 text-sm text-text-muted">
          Sends a custom amount of the contract's own AYD balance to any address. Admin
          wallet only.
        </p>

        <form onSubmit={handleTransfer} className="flex flex-col gap-4">
          <Input
            id="ayd-to"
            label="Destination address"
            placeholder="0x…"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            required
          />
          <Input
            id="ayd-amount"
            label="Amount (AYD)"
            type="number"
            step="any"
            min="0"
            placeholder="0.1"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
          {error && <p className="text-sm text-danger">{error}</p>}
          {message && <p className="text-sm text-success">{message}</p>}
          <Button type="submit" disabled={!isConnected || busy}>
            {busy ? 'Sending…' : 'Transfer AYD'}
          </Button>
        </form>
      </Card>
    </div>
  )
}
