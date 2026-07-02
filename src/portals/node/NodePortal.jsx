import { useEffect, useState } from 'react'
import { formatEther, MaxUint256 } from 'ethers'
import { doc, updateDoc } from 'firebase/firestore'
import { db } from '../../lib/firebase.js'
import { getBrowserProvider, getEngineContract, getTokenContract } from '../../lib/contracts.js'
import { useAuth } from '../../contexts/authContext.jsx'
import { useWallet } from '../../contexts/walletContext.jsx'
import Button from '../../components/ui/Button.jsx'
import Tabs from '../../components/ui/Tabs.jsx'
import NodeBalance from './NodeBalance.jsx'
import AvailableFiles from './AvailableFiles.jsx'
import MyFiles from './MyFiles.jsx'
import SubmitProof from './SubmitProof.jsx'

export default function NodePortal() {
  const { user } = useAuth()
  const { address, isConnected, isCorrectChain, connecting, error, connect, getSigner } =
    useWallet()

  const [registered, setRegistered] = useState(null) // null = unknown/checking
  const [approved, setApproved] = useState(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState(null)
  const [tab, setTab] = useState('available')

  useEffect(() => {
    if (!isConnected || !address) {
      setRegistered(null)
      setApproved(null)
      return
    }
    let cancelled = false
    async function check() {
      try {
        const engine = getEngineContract(await getSigner())
        const token = getTokenContract(await getSigner())
        const isReg = await engine.isRegisteredNode(address)
        const allowance = await token.allowance(address, await engine.getAddress())
        if (!cancelled) {
          setRegistered(isReg)
          setApproved(allowance > 0n)
        }
      } catch {
        if (!cancelled) {
          setRegistered(false)
          setApproved(false)
        }
      }
    }
    check()
    return () => {
      cancelled = true
    }
  }, [isConnected, address, getSigner])

  async function handleRegister() {
    setActionError(null)
    setBusy(true)
    try {
      const signer = await getSigner()
      const engine = getEngineContract(signer)
      const collateral = await engine.signupCollateral()

      const provider = getBrowserProvider()
      const balance = await provider.getBalance(address)
      const GAS_BUFFER = collateral / 2n
      if (balance < collateral + GAS_BUFFER) {
        setActionError(
          `Insufficient balance: registering costs ${formatEther(collateral)} ETH plus gas, ` +
            `but your wallet only has ${formatEther(balance)} ETH. Add more Sepolia testnet ETH ` +
            `(e.g. from a faucet) and try again.`
        )
        setBusy(false)
        return
      }

      const tx = await engine.registerNode({ value: collateral })
      await tx.wait()

      await updateDoc(doc(db, 'users', user.uid), {
        walletAddress: address,
        registeredOnChain: true,
      })
      setRegistered(true)
    } catch (err) {
      setActionError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleApprove() {
    setActionError(null)
    setBusy(true)
    try {
      const signer = await getSigner()
      const token = getTokenContract(signer)
      const engine = getEngineContract(signer)
      const tx = await token.approve(await engine.getAddress(), MaxUint256)
      await tx.wait()
      setApproved(true)
    } catch (err) {
      setActionError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-12">
      <h1 className="mb-6 text-2xl font-semibold">Node portal</h1>

      {!isConnected ? (
        <div className="mb-6 flex items-center justify-between rounded-lg border border-border bg-surface p-4">
          <span className="text-sm text-text-muted">
            Connect your wallet to register as a storage node.
          </span>
          <Button onClick={connect} disabled={connecting}>
            {connecting ? 'Connecting…' : 'Connect wallet'}
          </Button>
        </div>
      ) : !isCorrectChain ? (
        <p className="mb-6 text-sm text-danger">Switch your wallet to the Sepolia network.</p>
      ) : registered === false ? (
        <div className="mb-6 rounded-lg border border-border bg-surface p-4">
          <p className="mb-3 text-sm text-text-muted">
            Stake your signup collateral in Sepolia ETH to become a registered node.
          </p>
          <Button onClick={handleRegister} disabled={busy}>
            {busy ? 'Registering…' : 'Register as a node'}
          </Button>
        </div>
      ) : registered === true && approved === false ? (
        <div className="mb-6 rounded-lg border border-border bg-surface p-4">
          <p className="mb-3 text-sm text-text-muted">
            One-time approval required: allow the contract to pull AYD from your wallet
            during verification rounds (needed for slashes).
          </p>
          <Button onClick={handleApprove} disabled={busy}>
            {busy ? 'Approving…' : 'Approve AYD spending'}
          </Button>
        </div>
      ) : registered === true && approved === true ? (
        <div className="mb-8 flex flex-col gap-6">
          <NodeBalance address={address} />
          <Tabs
            tabs={[
              { value: 'available', label: 'Available files' },
              { value: 'mine', label: 'My files' },
              { value: 'proofs', label: 'Submit proof' },
            ]}
            active={tab}
            onChange={setTab}
          />
          {tab === 'available' && <AvailableFiles />}
          {tab === 'mine' && <MyFiles />}
          {tab === 'proofs' && <SubmitProof />}
        </div>
      ) : null}

      {(error || actionError) && (
        <p className="text-sm text-danger">{error || actionError}</p>
      )}
    </div>
  )
}
