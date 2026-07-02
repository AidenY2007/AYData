import { useEffect, useState } from 'react'
import { formatEther, parseEther } from 'ethers'
import { addDoc, collection, doc, serverTimestamp, setDoc } from 'firebase/firestore'
import { ref, uploadBytes } from 'firebase/storage'
import { db, storage } from '../../lib/firebase.js'
import { fragmentFile } from '../../lib/merkle.js'
import { getBrowserProvider, getEngineContract, getReadOnlyEngineContract } from '../../lib/contracts.js'
import { useAuth } from '../../contexts/authContext.jsx'
import { useWallet } from '../../contexts/walletContext.jsx'
import Card from '../../components/ui/Card.jsx'
import Button from '../../components/ui/Button.jsx'
import ProgressBar from '../../components/ui/ProgressBar.jsx'

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024 // 25MB
const GAS_BUFFER = parseEther('0.01') // rough headroom for gas on top of the fee

function stepsFor(feeLabel) {
  return [
    'Splitting file into 16 fragments',
    'Building Merkle tree',
    `Recording file on-chain (${feeLabel} ETH fee)`,
    'Uploading fragments to storage',
    'Done',
  ]
}

export default function UploadFile({ onUploaded }) {
  const { user } = useAuth()
  const { address, isConnected, isCorrectChain, getSigner } = useWallet()
  const [file, setFile] = useState(null)
  const [step, setStep] = useState(-1)
  const [error, setError] = useState(null)
  const [txHash, setTxHash] = useState(null)
  const [clientFileFee, setClientFileFee] = useState(null)

  useEffect(() => {
    let cancelled = false
    getReadOnlyEngineContract()
      .clientFileFee()
      .then((fee) => {
        if (!cancelled) setClientFileFee(fee)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const feeLabel = clientFileFee !== null ? formatEther(clientFileFee) : '…'
  const STEPS = stepsFor(feeLabel)

  function handleFileChange(e) {
    const f = e.target.files?.[0]
    setError(null)
    setTxHash(null)
    if (f && f.size > MAX_UPLOAD_BYTES) {
      setError(`File too large. Max is ${MAX_UPLOAD_BYTES / 1_000_000}MB.`)
      setFile(null)
      return
    }
    setFile(f ?? null)
  }

  async function handleUpload() {
    if (!file) return
    if (!isConnected) {
      setError('Connect your wallet first.')
      return
    }
    if (!isCorrectChain) {
      setError('Switch your wallet to the Sepolia network.')
      return
    }

    setError(null)

    // Always fetch the current fee fresh at submit time rather than trusting
    // the value fetched on mount — admin can change it, and stale state
    // would either overcharge/undercharge or cause "incorrect file fee".
    const engineReadOnly = getReadOnlyEngineContract()
    const fee = await engineReadOnly.clientFileFee()
    setClientFileFee(fee)

    const provider = getBrowserProvider()
    const balance = await provider.getBalance(address)
    if (balance < fee + GAS_BUFFER) {
      setError(
        `Insufficient balance: uploading costs ${formatEther(fee)} ETH plus gas, ` +
          `but your wallet only has ${formatEther(balance)} ETH. Add more Sepolia testnet ETH ` +
          `(e.g. from a faucet) and try again.`
      )
      return
    }

    try {
      setStep(0)
      const { fragments, fragmentHashes, root, sizeBytes } = await fragmentFile(file)

      setStep(1)
      // tree already built inside fragmentFile

      // Record on-chain FIRST. Nothing gets written to Firebase unless this
      // transaction actually confirms — if the user rejects it, it reverts,
      // or the wallet errors out, we bail here with no Firestore/Storage
      // side effects to clean up.
      setStep(2)
      const signer = await getSigner()
      const engine = getEngineContract(signer)
      const tx = await engine.uploadFile(sizeBytes, root, { value: fee })
      const receipt = await tx.wait()
      setTxHash(receipt.hash)

      let onChainFileId = null
      for (const log of receipt.logs) {
        try {
          const parsed = engine.interface.parseLog(log)
          if (parsed?.name === 'FileUploaded') {
            onChainFileId = parsed.args.fileId.toString()
            break
          }
        } catch {
          // not this contract's event, ignore
        }
      }

      setStep(3)
      const fileDocRef = await addDoc(collection(db, 'files'), {
        clientUid: user.uid,
        onChainFileId,
        fileName: file.name,
        sizeBytes,
        merkleRoot: root,
        status: 'pending',
        groupsClaimed: 0,
        groupOwners: [null, null, null, null],
        createdAt: serverTimestamp(),
        fullyClaimedAt: null,
      })
      const fileId = fileDocRef.id

      await Promise.all(
        fragments.map(async (fragment, i) => {
          const storagePath = `pending-fragments/${fileId}/fragment-${i}.bin`
          await uploadBytes(ref(storage, storagePath), fragment)
          await setDoc(doc(db, 'files', fileId, 'fragments', String(i)), {
            storagePath,
            hash: fragmentHashes[i],
          })
        })
      )

      setStep(4)
      onUploaded?.()
    } catch (err) {
      setError(err.message)
      setStep(-1)
    }
  }

  return (
    <Card>
      <h2 className="mb-1 text-lg font-medium">Upload a file</h2>
      <p className="mb-4 text-sm text-text-muted">
        Files are split into 16 fragments client-side, hashed into a Merkle
        tree, and recorded on-chain for a {feeLabel} Sepolia ETH fee.
      </p>

      {!isConnected && (
        <p className="mb-4 text-sm text-danger">Connect your wallet below to upload.</p>
      )}
      {isConnected && address && (
        <p className="mb-4 text-xs text-text-muted">Connected as {address}</p>
      )}

      <input
        type="file"
        onChange={handleFileChange}
        className="mb-4 block w-full text-sm text-text-muted file:mr-4 file:rounded-lg file:border-0 file:bg-border file:px-4 file:py-2 file:text-sm file:text-text"
      />

      {step >= 0 && (
        <div className="mb-4">
          <ProgressBar value={step + 1} max={STEPS.length} className="mb-2" />
          <p className="text-xs text-text-muted">{STEPS[step]}</p>
        </div>
      )}

      {error && <p className="mb-4 text-sm text-danger">{error}</p>}
      {txHash && (
        <p className="mb-4 text-sm text-success">
          Uploaded! Tx:{' '}
          <a
            className="underline"
            href={`https://sepolia.etherscan.io/tx/${txHash}`}
            target="_blank"
            rel="noreferrer"
          >
            {txHash.slice(0, 10)}…
          </a>
        </p>
      )}

      <Button
        onClick={handleUpload}
        disabled={!file || (step >= 0 && step < 4)}
      >
        {step >= 0 && step < 4 ? 'Uploading…' : 'Upload'}
      </Button>
    </Card>
  )
}
