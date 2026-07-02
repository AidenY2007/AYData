import { useEffect, useState } from 'react'
import { getEngineContract, getReadOnlyEngineContract } from '../../lib/contracts.js'
import { useWallet } from '../../contexts/walletContext.jsx'
import Card from '../../components/ui/Card.jsx'
import Input from '../../components/ui/Input.jsx'
import Button from '../../components/ui/Button.jsx'

export default function RoundControl() {
  const { isConnected, getSigner } = useWallet()
  const [fragmentToVerify, setFragmentToVerify] = useState(null)
  const [roundId, setRoundId] = useState(null)
  const [nextFragment, setNextFragment] = useState('0')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState(null)

  async function refresh() {
    const engine = getReadOnlyEngineContract()
    setFragmentToVerify(Number(await engine.fragmentToVerify()))
    setRoundId(Number(await engine.roundId()))
  }

  useEffect(() => {
    refresh()
  }, [])

  async function handleSetFragment(e) {
    e.preventDefault()
    setError(null)
    setMessage(null)
    setBusy(true)
    try {
      const engine = getEngineContract(await getSigner())
      const tx = await engine.setFragmentToVerify(Number(nextFragment))
      await tx.wait()
      setMessage('New round started.')
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleVerify() {
    setError(null)
    setMessage(null)
    setBusy(true)
    try {
      const engine = getEngineContract(await getSigner())
      const tx = await engine.verify()
      await tx.wait()
      setMessage('Round verified — awards and slashes applied.')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleResetGb() {
    setError(null)
    setMessage(null)
    setBusy(true)
    try {
      const engine = getEngineContract(await getSigner())
      const tx = await engine.resetTotalGbStored()
      await tx.wait()
      setMessage('Total GB stored reset to 0.')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <h2 className="mb-1 text-lg font-medium">Current round</h2>
        <p className="mb-4 text-sm text-text-muted">
          Round #{roundId ?? '—'} — auditing each node's local fragment slot{' '}
          {fragmentToVerify ?? '—'}
        </p>

        <form onSubmit={handleSetFragment} className="flex items-end gap-3">
          <Input
            id="fragment"
            label="Set fragment slot to verify (0-3)"
            type="number"
            min={0}
            max={3}
            value={nextFragment}
            onChange={(e) => setNextFragment(e.target.value)}
            className="w-40"
          />
          <Button type="submit" disabled={!isConnected || busy}>
            {busy ? 'Submitting…' : 'Start new round'}
          </Button>
        </form>
        <p className="mt-2 text-xs text-text-muted">
          Every node stores 4 fragments; this picks which of their 4 (0-3) all nodes must
          prove this round — not a global 0-15 fragment index.
        </p>
      </Card>

      <Card>
        <h2 className="mb-1 text-lg font-medium">Close round</h2>
        <p className="mb-4 text-sm text-text-muted">
          Applies awards to nodes with correct proofs and slashes everyone else for the
          current round across all fully-claimed files.
        </p>
        <Button onClick={handleVerify} disabled={!isConnected || busy} variant="danger">
          {busy ? 'Verifying…' : 'Verify round'}
        </Button>
      </Card>

      <Card>
        <h2 className="mb-1 text-lg font-medium">Homepage stat</h2>
        <p className="mb-4 text-sm text-text-muted">
          Resets the "Total Data Stored" counter shown on the homepage back to 0.
        </p>
        <Button onClick={handleResetGb} disabled={!isConnected || busy} variant="danger">
          {busy ? 'Resetting…' : 'Reset total GB stored to 0'}
        </Button>
      </Card>

      {error && <p className="text-sm text-danger">{error}</p>}
      {message && <p className="text-sm text-success">{message}</p>}
    </div>
  )
}
