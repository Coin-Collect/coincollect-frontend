# CoinCollect · Production readiness

**Universal Rewards V3.12.0-rc is the sole production candidate. Polygon mainnet is NO-GO pending independent audit and operational acceptance.** Both repositories are delivered on `pool-management`.

| Gate | Status | Evidence |
| --- | --- | --- |
| Frozen release and historical reproducibility | PASS | Contract compiler input and manifests are pinned. Ledger runtime is 17,110 bytes against an exclusive 18,432-byte budget. [Frontend lock](scripts/v312-release-lock.json) |
| Owner and Operator governance | PASS | One Owner, two-step transfer, independent Operator wallets, cumulative limits and on-chain revocation. Treasury withdrawals remain Owner-only. |
| Production presentation implementation | PASS | Signed publication, verified current deployment role, revision-based Redis compare-and-set, legacy presentation fallback and public rendering. |
| Production presentation activation | BLOCKED | Provision an approved persistent Redis endpoint and verify the deployed route with rehearsal wallets before publishing. |
| Polygon release and independent audit | BLOCKED | Approve the exact address and runtime manifest, Owner custody, token, collection and route reviews, WalletConnect exception and rollback rehearsal. |
| Real MetaMask and WalletConnect acceptance | BLOCKED | Requires real connected wallet approvals and separate mobile WalletConnect acceptance. |
| Base and Arbitrum settlement | BLOCKED | Separate acceptance required. |

The [final acceptance report](V3.12-FINAL-ACCEPTANCE.md) contains the operational acceptance matrix, custody and deployment sequence, and production verification procedure. The [contract handoff](https://github.com/Coin-Collect/coincollect-smart-contracts/blob/pool-management/projects/universal-rewards-v3/V3.12-OPERATOR-ACCESS.md) documents the authority graph, security assumptions and contract verification.

- [Frontend branch CI](https://github.com/Coin-Collect/coincollect-frontend/actions/workflows/universalRewardsV3.yml?query=branch%3Apool-management)
- [Contracts branch CI](https://github.com/Coin-Collect/coincollect-smart-contracts/actions/workflows/universal-rewards-v3.yml?query=branch%3Apool-management)
