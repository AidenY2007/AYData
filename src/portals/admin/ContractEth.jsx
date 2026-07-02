import { useEffect, useState } from 'react'
import { formatEther, isAddress, parseEther } from 'ethers'
import { getEngineContract, getReadOnlyProvider, contractInfo } from '../../lib/contracts.js'
import { useWallet } from '../../contexts/walletContext.jsx'
import Card from '../../components/ui/Card.jsx'
import Input from '../../components/ui/Input.jsx'
import Button from '../../components/ui/Button.jsx'
import StatCard from '../../components/ui/StatCard.jsx'

export default function ContractEth() {
  const { isConnected, getSigner } = useWallet()
  const [balance, setBalance] = useState(null)
  const [to, setTo] = useState('')
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState(null)

  async function refresh() {
    const provider = getReadOnlyProvider()
    setBalance(await provider.getBalance(contractInfo.AYDataEngine.address))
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
      setError('Enter a valid ETH amount.')
      return
    }

    setBusy(true)
    try {
      const engine = getEngineContract(await getSigner())
      const tx = await engine.withdrawETH(to, value)
      await tx.wait()
      setMessage(`Sent ${amount} ETH to ${to}.`)
      setTo('')
      setAmount('')
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <StatCard
        label="Contract ETH balance"
        value={balance !== null ? `${formatEther(balance)} ETH` : '—'}
        sub={contractInfo.AYDataEngine.address}
      />

      <Card>
        <h2 className="mb-1 text-lg font-medium">Transfer contract ETH</h2>
        <p className="mb-4 text-sm text-text-muted">
          Sends a custom amount of the contract's own ETH balance to any address. Admin
          wallet only.
        </p>

        <form onSubmit={handleTransfer} className="flex flex-col gap-4">
          <Input
            id="eth-to"
            label="Destination address"
            placeholder="0x…"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            required
          />
          <Input
            id="eth-amount"
            label="Amount (ETH)"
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
            {busy ? 'Sending…' : 'Transfer ETH'}
          </Button>
        </form>
      </Card>
    </div>
  )
}
