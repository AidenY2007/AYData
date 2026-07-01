# AGENTS.md

Repository guidance for AI coding agents working in this project.

## Project Overview

- This is a React + Vite application.
- Source code lives in `src/`.
- Static public assets live in `public/`.
- Firebase-related configuration is in the repository root and `functions/`.

## Commands

- Install dependencies: `npm install`
- Start the local dev server: `npm run dev`
- Build for production: `npm run build`
- Run lint checks: `npm run lint`

## Working Guidelines

- Read this file before making changes.
- Keep changes focused on the user's request.
- Follow existing project structure and styling patterns before introducing new ones.
- Prefer small, direct React components unless shared reuse is clearly needed.
- Do not modify generated dependency directories such as `node_modules/`.
- Do not overwrite user changes. Check the working tree before broad edits.
- Use `rg` for searching when available.

## Verification

- Run `npm run lint` after code changes when practical.
- Run `npm run build` for changes that affect runtime behavior, imports, or bundling.
- If a command cannot be run, report that clearly in the final response.


## Project description: 
This is a decentralized database project called AYData that is intended to be an educational tool to practice and visualize the entire flow of a decentralized database. 
AYData primarily displays how a smart contract on the Sepolia Ethereum testnet blockchain and merkle proofs work to store data in a decentralized manner. 
This project will be submitted to Alchemy University in order to gain the EVM Chain Certification and is strictly for educational/developmental purposes only.
In the following sentences, I will explain the logistics of my project and how it works.
The Dapp will have a frontend where clients and nodes (storers) of the clients' data will have their own individual portal.
Additionally, I will have my own admin portal.
All pieces of a file sent to the database by clients will be split into 16 fragments (bytes files represented as however many bytes needed to be 1/16 of the file size).
Every pending file that doesn't have all 16 fragments stored by a node will be stored in Google Firebase storage of the dapp.
Nodes, in their portal, will have the option to store a newly submitted file in their storage.
They will see a list of fully/partially unstored files in their portal and can click "store" on any of these new files. 
Once a node clicks store on a file, they will be able to download their unique 4 fragments of the file in their portal and 4 merkle proof files corresponding to each fragment.
The merkle proof root will live on the blockchain in the AYDataEngine.sol contract.
From then on, it will be up to the node to store these fragments wherever they want outside of the dapp.
A file won't be under the merkle verification protocol until all 16 fragments are claimed (when a node claims a file they are sent 4 unique fragments that another node doesn't already have).
To clarify, no nodes will store overlapping fragments of any file.
If they choose to store a file, they will receive 4 of the 16 fragments of the file (25%).
Once all 16 fragments of a file are claimed and downloaded on the 4 nodes portals that will store any given file, then the file will be removed from Google Firebase Storage.
This Dapp will have 2 smart contracts on Sepolia Ethereum testnet.
One will be callled AYDataEngine.sol and the other will be AYDToken.sol (ERC20 token contract).
When the admin account (me) changes the instance variable in the AYDataEngine.sol called uint fragment, then nodes will be alerted in their portal (and contractually obligated via code in the contract) to provide the merkle proof of the fragement corresponding to the fragment variable for ALL the files that they currently store.
I will have a place in the admin portal to change the "Fragment to verify".
If sucessfully verified, nodes will be awarded 0.1 AYD per file. 
If not, nodes will lose 0.1 AYD per file. 
Upon signup, nodes will have to transfer 0.05 Sepolia ETH into the AYDataEngine.sol which will be converted to AYD and put into the node's balance.
This initial transfer is for collateral before they earn more AYD through correct verifications.
Since this is for educational purposes, nodes will never be allowed to stop storing a file. 
Conversion rate between Sepolia ETH and AYD is 1:1.
Once a fragment is assigned, nodes log in to their portals, and must upload the assigned fragment for all the files that they are expected to store through an upload feature as well as the merkle proof file for each of the fragments.
For example, if fragment 3 is selected to upload, then nodes will have to submit their fragment 3 file and merkle proof file for fragment 3 for ALL of the files that they store.
Once they click submit, they will see a number of tabs (the amount of files they store).
When they click on a tab, they will see a full screen visualization of the Merkle proof that they are submitting to the contract, along with the contracts approval/disapproval and AYD awarded or slashed.
Merkle proof will be submitted to blockchain with fragment in the format of bytes paired with the relevant merkle proof hashes.
Nodes will see their balance of AYD on their portal, as well as their reliability rate (sucessfull proofs / total proofs).
Each nodes reliability rate will be stored in a mapping(address => mapping(uint => uint)) reliabilityRate mapping(nodeAddy => mapping(sucessCount => totalCount))
For admin login, there will be an unlinked page on the website /admin where I can provide an admin code (stored in backend) to login to my portal.
From there I will be able to see all files and fragment numbers that each node is supposed to store as well as every file that each client submitted for storage.
I will also be able to see the parially/unstored files waiting to be claimed in the admin portal (these files won't be subject to verification protocol until fully stored so they should have a pending status in admin portal).
Admin portal will also have a button to verify that each node submitted their proof in a timely manner.
When "verify" is clicked, the contract will check that every node submitted their assigned fragment for all their files and will slash them 0.1 AYD if they are missing something from the last verification.
In other words, nodes will be slashed 0.1 AYD for every upload that isn't received by the time admin clicks "verify" and they will be slashed 0.1 AYD for when they do submit a fragment but it is not approved through merkle proof.
On the website homepage, it will have a big statistic about how many gb of files are stored in the system (store this as an instance variable in AYDataEngine.sol and it will be tallied by measuring file size when clients initially upload file to the app)
The homepage will have a signup as a storage provider and a signup as a client option (two seperate big buttons).
Respective portals will obviously only be restricted to signed in users.
Note that clients will not be able to request to download/view their submitted files ever again (project is for educational purposes only).
Upon signup only ask for first name, email, and password.
Email and password for Firebase authentication and name will be stored in Firestore.
All authentication, backend cloud storage, etc is done through Google Firebase.
Website has simplistic ultra modern look (black and white/grey with minimal accent colors).
