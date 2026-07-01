import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { getBrowserProvider, SEPOLIA_CHAIN_ID, SEPOLIA_CHAIN_ID_HEX } from '../lib/contracts'

const WalletContext = createContext(null)

export function WalletProvider({ children }) {
  const [address, setAddress] = useState(null)
  const [chainId, setChainId] = useState(null)
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState(null)

  const isCorrectChain = chainId === SEPOLIA_CHAIN_ID

  const connect = useCallback(async () => {
    setError(null)
    setConnecting(true)
    try {
      const provider = getBrowserProvider()
      const accounts = await provider.send('eth_requestAccounts', [])
      const network = await provider.getNetwork()
      setAddress(accounts[0] ?? null)
      setChainId(Number(network.chainId))

      if (Number(network.chainId) !== SEPOLIA_CHAIN_ID) {
        try {
          await window.ethereum.request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: SEPOLIA_CHAIN_ID_HEX }],
          })
        } catch {
          setError('Please switch MetaMask to the Sepolia test network.')
        }
      }
    } catch (e) {
      setError(e.message || 'Failed to connect wallet')
    } finally {
      setConnecting(false)
    }
  }, [])

  const disconnect = useCallback(() => {
    setAddress(null)
    setChainId(null)
  }, [])

  const getSigner = useCallback(async () => {
    const provider = getBrowserProvider()
    return provider.getSigner()
  }, [])

  useEffect(() => {
    if (!window.ethereum) return

    const handleAccountsChanged = (accounts) => {
      setAddress(accounts[0] ?? null)
    }
    const handleChainChanged = (hexChainId) => {
      setChainId(parseInt(hexChainId, 16))
    }

    window.ethereum.on('accountsChanged', handleAccountsChanged)
    window.ethereum.on('chainChanged', handleChainChanged)

    return () => {
      window.ethereum.removeListener('accountsChanged', handleAccountsChanged)
      window.ethereum.removeListener('chainChanged', handleChainChanged)
    }
  }, [])

  const value = useMemo(
    () => ({
      address,
      chainId,
      isConnected: !!address,
      isCorrectChain,
      connecting,
      error,
      connect,
      disconnect,
      getSigner,
    }),
    [address, chainId, isCorrectChain, connecting, error, connect, disconnect, getSigner]
  )

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useWallet() {
  const ctx = useContext(WalletContext)
  if (!ctx) throw new Error('useWallet must be used within a WalletProvider')
  return ctx
}
