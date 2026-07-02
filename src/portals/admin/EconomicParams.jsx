import { useEffect, useState } from 'react'
import { formatEther, parseEther } from 'ethers'
import { getEngineContract, getReadOnlyEngineContract } from '../../lib/contracts.js'
import { useWallet } from '../../contexts/walletContext.jsx'
import Card from '../../components/ui/Card.jsx'
import Input from '../../components/ui/Input.jsx'
import Button from '../../components/ui/Button.jsx'

const FIELDS = [
  {
    key: 'signupCollateral',
    label: 'Node signup collateral (ETH)',
    setter: 'setSignupCollateral',
    description: 'Sepolia ETH a node must stake to register, credited back as an equal amount of AYD.',
  },
  {
    key: 'clientFileFee',
    label: 'Client file upload fee (ETH)',
    setter: 'setClientFileFee',
    description: 'Sepolia ETH a client pays per file upload. Must stay at or above the fixed 0.2 ETH admin cut.',
  },
  {
    key: 'awardAmount',
    label: 'Verification award (AYD)',
    setter: 'setAwardAmount',
    description: 'AYD paid to a node per file for a correct proof when a round is verified.',
  },
]

export default function EconomicParams() {
  const { isConnected, getSigner } = useWallet()
  const [values, setValues] = useState({})
  const [inputs, setInputs] = useState({})
  const [busyKey, setBusyKey] = useState(null)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState(null)

  async function refresh() {
    const engine = getReadOnlyEngineContract()
    const results = {}
    for (const f of FIELDS) {
      results[f.key] = await engine[f.key]()
    }
    setValues(results)
  }

  useEffect(() => {
    refresh()
  }, [])

  async function handleSet(field) {
    setError(null)
    setMessage(null)
    const raw = inputs[field.key]
    let value
    try {
      value = parseEther(raw ?? '')
    } catch {
      setError('Enter a valid decimal amount.')
      return
    }

    setBusyKey(field.key)
    try {
      const engine = getEngineContract(await getSigner())
      const tx = await engine[field.setter](value)
      await tx.wait()
      setMessage(`${field.label} updated.`)
      setInputs((prev) => ({ ...prev, [field.key]: '' }))
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {FIELDS.map((f) => (
        <Card key={f.key}>
          <h2 className="mb-1 text-lg font-medium">{f.label}</h2>
          <p className="mb-4 text-sm text-text-muted">{f.description}</p>
          <p className="mb-4 text-sm text-text-muted">
            Current value:{' '}
            <span className="font-medium text-text">
              {values[f.key] !== undefined ? formatEther(values[f.key]) : '—'}
            </span>
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleSet(f)
            }}
            className="flex items-end gap-3"
          >
            <Input
              id={f.key}
              label="New value"
              type="number"
              step="any"
              min="0"
              value={inputs[f.key] ?? ''}
              onChange={(e) => setInputs((prev) => ({ ...prev, [f.key]: e.target.value }))}
              className="w-40"
            />
            <Button type="submit" disabled={!isConnected || busyKey === f.key}>
              {busyKey === f.key ? 'Updating…' : 'Update'}
            </Button>
          </form>
        </Card>
      ))}

      {error && <p className="text-sm text-danger">{error}</p>}
      {message && <p className="text-sm text-success">{message}</p>}
    </div>
  )
}
