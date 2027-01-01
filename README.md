<p align="center">
  <img src="public/brand/og-card.png" alt="Offbook — Quantum OTC on X Layer (196)" width="100%" />
</p>

<h1 align="center">Offbook</h1>

<p align="center">
  <strong>Post-Quantum OTC Settlement Desk on X Layer (Chain ID 196). Zero Chart Impact.</strong>
</p>

<p align="center">
  <a href="https://www.offbookotc.xyz"><strong>Live App</strong></a> ·
  <a href="https://x.com/offbook_xlayer"><strong>X (@offbook_xlayer)</strong></a> ·
  <a href="https://www.oklink.com/xlayer/address/0xb87419eAf34e71027377553c4733f80bDf9b198C"><strong>Verified Escrow (OKLink)</strong></a> ·
  <a href="security-scan/README.md"><strong>Security Scan</strong></a>
</p>

---

## What Is Offbook?

Offbook is a non-custodial, peer-to-peer OTC desk built natively for **X Layer Mainnet (`196`)**. Makers lock any X Layer ERC-20 token (or native `OKB`) at a fixed `USDG`, `OKB`, or ERC-20 price, generate a shareable deal ticket (`/deal/[id]`), and settle atomically in a single transaction—moving size without moving AMM charts.

For high-value deals, Offbook integrates X Layer's native **FIPS-204 ML-DSA-65 post-quantum precompile** (`0x786C617965720000000000000000000000000100`), allowing makers to gate every fill behind a lattice-based post-quantum signature verified directly on-chain.

---

## Live Mainnet Deployment

| Component | Value |
| :--- | :--- |
| **Network** | X Layer Mainnet (`Chain ID: 196`) |
| **Escrow Contract** | [`0xb87419eAf34e71027377553c4733f80bDf9b198C`](https://www.oklink.com/xlayer/address/0xb87419eAf34e71027377553c4733f80bDf9b198C) |
| **Contract Source** | [`contracts/src/BlockDeskEscrowPQ.sol`](contracts/src/BlockDeskEscrowPQ.sol) |
| **Verification** | Sourcify verified on X Layer `196` |
| **ML-DSA-65 Precompile** | `0x786C617965720000000000000000000000000100` |
| **Protocol Settlement Fee** | `0.50%` (`FEE_BPS = 50`, hardcoded constant, charged only on filled quote amounts) |

---

## Trustless & Non-Custodial Security Guarantees

Every dollar of escrowed liquidity is governed strictly by the immutable bytecode of [`contracts/src/BlockDeskEscrowPQ.sol`](contracts/src/BlockDeskEscrowPQ.sol):

- **Zero Admin Access to Escrowed Funds:** There is no `owner`, no `pause()`, no emergency `sweep()` / `withdraw()`, no offer override, and no upgrade proxy. Nobody—including the protocol team—can touch, redirect, freeze, or seize user tokens.
- **Unconditional Maker Cancellation (`0%` Fee):** Makers can call `cancelOffer(offerId)` at any time to withdraw `100%` of remaining unfilled tokens back to their wallet—even on Quantum-Guarded offers, so losing a post-quantum key cannot trap funds.
- **Immutable `0.50%` Fee Cap:** `FEE_BPS = 50` (`0.50%`) is a compile-time `constant`. Creating an offer is `0%` fee, cancelling is `0%` fee, and fees apply only to settled quote volume. The sole privileged role (`feeRecipient`, rotated via 2-step `proposeFeeRecipient` → `acceptFeeRecipient`) can only change where the `0.50%` settlement fee is routed.
- **Atomic Delivery-vs-Payment (DvP) Settlement:** `fillOffer` and `fillOfferQuantum` are protected by OpenZeppelin `ReentrancyGuard`, use balance-delta accounting for fee-on-transfer token safety, and use `Math.mulDiv(..., Math.Rounding.Ceil)` so partial fills never round down to zero.
- **On-Chain ML-DSA-65 Quantum Guard:** When enabled via `createOfferQuantum`, every fill must pass `verifyMlDsa65` against X Layer's native precompile (`1,952`-byte public key, `3,309`-byte signature) over a domain-separated `QUANTUM_FILL_TYPEHASH` digest bound to `chainId`, `escrow`, `offerId`, `signedTaker`, `maxFillAmount`, single-use `nonce`, and `sigDeadline`.

### Automated Security Scan

Static analysis and test results for commit `81939fa` (`BlockDeskEscrowPQ.sol` and `BlockDeskEscrow.sol`) are published in [`security-scan/`](security-scan/README.md):

- **Foundry (`forge test`):** `36/36` passing (`21` PQ + `15` v1, including fuzz solvency invariants) — [`forge-test.txt`](security-scan/forge-test.txt)
- **Slither `0.11.6` & Aderyn `0.6.8`:** Full raw outputs and finding-by-finding triage (`0` confirmed escrow issues) — [`README.md`](security-scan/README.md) · [`slither.txt`](security-scan/slither.txt) · [`aderyn-report.md`](security-scan/aderyn-report.md)

*(Automated static analysis of public source — not a third-party audit.)*

### Independently Verify On-Chain Bytecode

```bash
# Inspect live bytecode on X Layer Mainnet (196)
cast code 0xb87419eAf34e71027377553c4733f80bDf9b198C --rpc-url https://rpc.xlayer.tech

# Read immutable fee constant (returns 50 = 0.50%)
cast call 0xb87419eAf34e71027377553c4733f80bDf9b198C "FEE_BPS()(uint16)" --rpc-url https://rpc.xlayer.tech

# Read total offers created on-chain
cast call 0xb87419eAf34e71027377553c4733f80bDf9b198C "nextOfferId()(uint256)" --rpc-url https://rpc.xlayer.tech
```

---

## Architecture

```text
.
├── contracts/                  # Foundry smart contracts, unit & fuzz tests
│   ├── src/
│   │   ├── BlockDeskEscrowPQ.sol   # Live mainnet non-custodial escrow + ML-DSA-65 precompile guard
│   │   └── BlockDeskEscrow.sol     # Base non-custodial OTC escrow
│   ├── test/                   # Forge test suite
│   └── foundry.toml
├── src/
│   ├── app/                    # Next.js App Router pages & serverless API routes
│   │   ├── api/desk/           # Live on-chain offer indexer
│   │   ├── api/deal/[id]/      # Single deal ticket & dynamic OpenGraph slip PNG
│   │   ├── api/quantum/status/ # Live X Layer ML-DSA-65 precompile probe
│   │   ├── api/chart/ & prices/# Live token market & chart feeds
│   │   └── deal/[id]/          # Shareable OTC deal settlement page
│   ├── components/             # Desk UI, Hero OTC Stage, Live Charts, Quantum Verifier Lab
│   └── lib/                    # Viem/Wagmi clients, contract ABIs, ML-DSA-65 signing helpers
└── public/brand/               # Offbook brand marks & social cards
```

---

## Local Development

### Frontend (Next.js + TypeScript)

```bash
cp .env.example .env.local
pnpm install
pnpm run dev
```

### Smart Contracts (Foundry)

```bash
cd contracts
forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts --no-git
forge test -vvv
```

---

## Links

- **Website:** https://www.offbookotc.xyz
- **X:** https://x.com/offbook_xlayer
- **Escrow Contract (OKLink):** https://www.oklink.com/xlayer/address/0xb87419eAf34e71027377553c4733f80bDf9b198C

## License

MIT — see [LICENSE](LICENSE).
