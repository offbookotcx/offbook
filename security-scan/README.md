# Offbook automated security scan (Dec 31, 2026)

This is an automated scan of the public Offbook escrow source. It is not a third party audit.

Commit scanned: `81939fa`
Contracts: `contracts/src/BlockDeskEscrowPQ.sol` (live escrow, `0xb87419eAf34e71027377553c4733f80bDf9b198C` on X Layer) and `contracts/src/BlockDeskEscrow.sol`

## Results

| Check | Tool | Result |
| --- | --- | --- |
| Test suite | Foundry 1.11.0 (`forge test`) | 36 passed, 0 failed (21 PQ, 15 v1, includes fuzz and reentrancy tests) |
| Static analysis | Slither 0.11.6, solc 0.8.24 | 35 results, none confirmed as a real issue |
| Static analysis | Aderyn 0.6.8 | 2 high and 3 low issue types, none confirmed as a real issue |

Raw output is in this folder: `forge-test.txt`, `slither.txt`, `aderyn-report.md`.

## Triage of flagged items

| Tool | Flag | Verdict | Why |
| --- | --- | --- | --- |
| Slither, Aderyn | `abi.encodePacked` with variable length inputs in `verifyMlDsa65` | False positive | Public key is fixed at 1952 bytes, signature at 3309 bytes, digest at 32 bytes, so inputs cannot shift into each other. The packed bytes go to the precompile, not into a hash. The signed digest uses `abi.encode`. |
| Slither | Wrong exponent operator in `Math.mulDiv` | False positive | OpenZeppelin library code. The `^` is an intentional bitwise XOR. |
| Slither | Divide before multiply (9) | False positive | OpenZeppelin full precision math, not Offbook code. |
| Slither | `block.timestamp` comparisons (5) | By design | Offer expiry and signature deadline checks. Seconds of drift do not matter for hour or day expiries. |
| Slither | Informational (19) | No issue | Assembly and low level calls are in OpenZeppelin, or are checked native OKB transfers and a read only precompile call. Pragma notes come from OpenZeppelin `^0.8.20`. |
| Aderyn | State change after external call (4) | False positive | All in `BlockDeskEscrow.sol` (not the live contract). They are `balanceOf` reads used to measure fee on transfer tokens. Every fund moving function has a reentrancy guard, covered by tests. |
| Aderyn | Large literal, pragma, public function (3) | Style only | No security impact. |

## Who can move escrowed funds

Only the maker (cancel) and the taker (fill). Private deals can only be filled by the named taker. There is no owner, pause, sweep, admin withdrawal or upgrade proxy. The fee recipient role can only change where the settlement fee goes, in two steps, and cannot touch escrowed funds.

## Run it yourself

```bash
git clone https://github.com/offbookotcx/offbook && cd offbook/contracts
forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.1.0 --no-git
forge test
pip install slither-analyzer solc-select && solc-select install 0.8.24 && solc-select use 0.8.24
slither .
aderyn .
```
