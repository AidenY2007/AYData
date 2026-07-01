import { BrowserProvider, Contract, JsonRpcProvider } from 'ethers'
import contractInfo from './contractInfo.json'

export const SEPOLIA_CHAIN_ID = 11155111
export const SEPOLIA_CHAIN_ID_HEX = '0xaa36a7'

// Public read-only RPC, used for homepage stats / read views without a
// connected wallet. Alchemy's public demo endpoint is rate-limited but
// sufficient for a low-traffic educational demo; swap for a dedicated
// key via VITE_SEPOLIA_RPC_URL if needed.
const READ_ONLY_RPC_URL =
  import.meta.env.VITE_SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com'

let readOnlyProvider = null
export function getReadOnlyProvider() {
  if (!readOnlyProvider) {
    readOnlyProvider = new JsonRpcProvider(READ_ONLY_RPC_URL)
  }
  return readOnlyProvider
}

export function getBrowserProvider() {
  if (!window.ethereum) throw new Error('No injected wallet found (install MetaMask)')
  return new BrowserProvider(window.ethereum)
}

export function getEngineContract(signerOrProvider) {
  return new Contract(contractInfo.AYDataEngine.address, contractInfo.AYDataEngine.abi, signerOrProvider)
}

export function getTokenContract(signerOrProvider) {
  return new Contract(contractInfo.AYDToken.address, contractInfo.AYDToken.abi, signerOrProvider)
}

export function getReadOnlyEngineContract() {
  return getEngineContract(getReadOnlyProvider())
}

export function getReadOnlyTokenContract() {
  return getTokenContract(getReadOnlyProvider())
}

export { contractInfo }
