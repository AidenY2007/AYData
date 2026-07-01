import { useEffect, useState } from 'react'
import { formatEther } from 'ethers'
import { getReadOnlyEngineContract, getReadOnlyTokenContract } from '../../lib/contracts.js'
import StatCard from '../../components/ui/StatCard.jsx'

export default function NodeBalance({ address }) {
  const [balance, setBalance] = useState(null)
  const [reliability, setReliability] = useState(null)

  useEffect(() => {
    if (!address) return
    let cancelled = false
    async function load() {
      const token = getReadOnlyTokenContract()
      const engine = getReadOnlyEngineContract()
      const bal = await token.balanceOf(address)
      const [successCount, totalCount] = await engine.reliabilityRate(address)
      if (!cancelled) {
        setBalance(bal)
        setReliability({ successCount, totalCount })
      }
    }
    load()
    const interval = setInterval(load, 15000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [address])

  const rate =
    reliability && reliability.totalCount > 0n
      ? `${((Number(reliability.successCount) / Number(reliability.totalCount)) * 100).toFixed(0)}%`
      : '—'

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <StatCard label="AYD balance" value={balance !== null ? formatEther(balance) : '—'} />
      <StatCard
        label="Reliability"
        value={rate}
        sub={
          reliability
            ? `${reliability.successCount}/${reliability.totalCount} successful proofs`
            : undefined
        }
      />
    </div>
  )
}
