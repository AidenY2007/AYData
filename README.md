# AYData

An educational decentralized-storage demo: files are split into 16
fragments, distributed across independent storage nodes, and verified
on-chain with Merkle proofs on the Sepolia testnet. Built for the Alchemy
University EVM Chain Certification submission — full functional spec lives
in [AGENTS.md](./AGENTS.md).

## Architecture

- **Frontend:** React + Vite (`src/`), Tailwind v4, `react-router`, ethers.js v6
- **Backend:** Firebase (Auth, Firestore, Storage, Cloud Functions) — see `functions/`
- **Smart contracts:** Solidity + Hardhat (`contracts/`), deployed to Sepolia
  - `AYDToken.sol` — fixed-supply (100 AYD) ERC20, non-upgradeable
  - `AYDataEngine.sol` — the core protocol logic, deployed behind a **UUPS
    upgradeable proxy** (state lives in the proxy; logic can be upgraded
    without losing existing files/nodes/balances — see below)

### Portals

- **Homepage** (`/`) — live on-chain "Total Data Stored" stat, signup CTAs
- **Client portal** (`/client`) — upload a file (client-side fragmenting +
  Merkle tree build), pay the network fee directly from your wallet
- **Node portal** (`/node`) — stake collateral, claim fragment groups from
  pending files, download your assigned fragments + Merkle proofs, and
  submit proofs during verification rounds (see [Merkle proof
  visualization](#merkle-proof-visualization) below)
- **Admin portal** (`/admin`, unlinked, code-gated) — control verification
  rounds, view all files/nodes/clients, manage the contract's ETH/AYD
  balances, and adjust economic parameters

## Local development

```bash
npm install
npm run dev      # Vite dev server
npm run lint
npm run build
```

## Smart contracts (`contracts/`)

```bash
cd contracts
npm install
npx hardhat test               # full suite (unit + Merkle-parity + upgrade tests)
npm run deploy:sepolia         # deploy fresh (see "Upgradeable proxy" below)
npm run upgrade:sepolia        # upgrade the existing proxy's logic in place
```

Requires `contracts/.env` (see `contracts/.env.example`) with
`SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY`, and `ADMIN_ADDRESS`.

### Upgradeable proxy architecture

`AYDataEngine` is deployed behind an OpenZeppelin **UUPS proxy**
(`ERC1967Proxy`), via the `@openzeppelin/hardhat-upgrades` plugin. All
contract state (files, nodes, balances-of-record, verification round data)
lives in the **proxy's** storage — `npm run upgrade:sepolia` deploys a new
implementation and repoints the same proxy at it, with zero data loss and
no address change for the frontend to worry about.

`src/lib/contractInfo.json` always records the **proxy** address under
`AYDataEngine.address` (what the frontend calls) plus a separate
`implementationAddress` field for reference only — never call the
implementation address directly.

A few upgradeable-Solidity-specific details worth knowing if you touch
`AYDataEngine.sol`:
- The constructor only calls `_disableInitializers()`. All setup that used
  to happen in a constructor now happens in `initialize(...)`, callable
  exactly once (via the proxy).
- Default values for state variables (e.g. `signupCollateral`) **must** be
  assigned inside `initialize()`, not as inline field initializers —
  inline initializers only execute in constructor context, which never
  runs against the proxy's storage.
- `_authorizeUpgrade` is `onlyOwner`-gated — only the admin wallet can
  point the proxy at a new implementation.
- There's a reserved `uint256[50] private __gap;` at the end of storage
  for future state additions without corrupting the existing layout.

`AYDToken.sol` is deliberately **not** upgradeable (a fixed-supply token
with no real logic doesn't need it, and upgradeable tokens are generally
a trust smell).

## Merkle proof visualization

When a node submits a proof and it's confirmed valid on-chain,
`src/portals/node/SubmitProof.jsx` renders
`MerkleProofVisualization.jsx` — a real hash-chain diagram (leaf →
sibling-hash combinations → root) built from the exact values that were
just submitted, using helpers in `src/lib/merkle.js` (`computeLeaf`,
`computeProofPath`) that mirror the contract's leaf formula and
OpenZeppelin's sorted-pair `MerkleProof.verify` algorithm exactly. It's
real data, not a mock diagram — for educational visibility into what the
Merkle proof mechanism is actually doing.

## Firebase

- Firestore/Storage security rules: `firestore.rules`, `storage.rules`
- Cloud Functions (`functions/`): `checkAdminCode` (admin gate),
  `onFileFullyClaimed` (Storage cleanup trigger)
- Hosting: classic Firebase Hosting (`firebase.json`), `firebase deploy`

## Current Sepolia deployment

- Admin wallet: `0xe5FDcC9F873c28A15938A0a35D057B7542bEa6db`
- `AYDToken`: `0xe574C2bF15c676661D32a73376e46AEbb7aFb629`
- `AYDataEngine` (proxy — always use this address): `0x4893a79c9Eae61f155eD15B4c8EeC0DFd57715e8`

Check `src/lib/contractInfo.json` for the authoritative current addresses
— it's regenerated on every deploy/upgrade and may be newer than this
README.
