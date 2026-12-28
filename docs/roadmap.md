# Steller-XLM Roadmap

> The current Soroban client architecture uses Stellar RPC rather than Horizon for account lookup and contract-transaction assembly.

This page separates implemented features from proposed work. Check the issue
tracker before starting a task.

## Where to contribute

Start with the [ten contributor task drafts](contributor-tasks.md). Each includes
a concrete problem, relevant code and acceptance tests. For a first contribution, consider the notification count
or the calendar download test.

## Implemented in this version

- A borrower repayment calendar with UTC deadlines, overdue indicators and
  downloadable reminders that omit account details.
- Repayment links bound to a specific loan, server quotes checked before wallet
  signing and shared eligibility checks during settlement.
- Whole-stroop payout allocation for multi-lender loans.
- [Application checks](../.github/workflows/ci.yml) and
  [Soroban checks](../.github/workflows/contracts.yml) for pull requests.

## Existing project capabilities

- Soroban contracts for lending, borrower reputation, escrow, default
  management, pooled lending, multisig admin, governance, referral rewards and
  the TLEND token suite, available for testnet deployment via `npm run deploy:testnet`.
- Wallet-native authentication (Sign-In with Stellar / SEP-10) — no passwords,
  no third-party identity provider.
- Borrower, lender and admin dashboards (Next.js 16) with a token-based design
  system, light/dark themes and motion.
- KYC submission and admin review with private document storage.
- On-chain trust score, tiers and credit limits (reputation v1) driving loan
  eligibility and pricing.
- Escrow-assisted disbursement with a revocation window.
- Automated default management with multisig-gated insurance payouts.
- An opt-in [liquidation keeper](liquidation-keeper.md) and a separate
  [price feed](oracle-price-feeds.md) with a dry-run publisher.
- SEP-24 fiat on/off ramp integration with Stellar anchors.
- Referral programme paid on-chain on the first funded loan, with immutable
  database attribution under concurrent claims.
- Neon Postgres + Drizzle ORM data layer with versioned migrations, an encrypted
  backup script and a [manual restore procedure](disaster-recovery.md). Operators
  must configure scheduling and verify recovery.
- Local Playwright and Kani tooling. See [verification limits](formal-verification.md)
  for the distinction between tests and proofs.
- Server-side verification of every client-submitted payment (funding, pool
  deposits, repayments) against Horizon before it is credited; pool
  withdrawals paid out from the platform wallet by the server.
- Full on-chain loan lifecycle: borrower-signed `create_loan_request`
  (mandatory, verified on Soroban RPC), lender-signed `approve_loan`,
  server-signed `activate_loan` / `record_payment`, pool state mirrored to the
  pooled-lending contract. See [onchain-lifecycle.md](onchain-lifecycle.md).
- One-command deployment of all 17 contracts with referral, loyalty, treasury,
  vault, auction, USDC pool and ZK verifier initialised and linked, native XLM
  whitelisted as collateral, and typed clients for each in `lib/contracts/`.

## Proposed work

- **Dashboard screens for standalone contracts.** Extend the existing treasury
  dashboard and add views for the auto-compound vault, liquidation auctions,
  USDC pool and ZK credit verification.
- **Escrow-backed direct funding.** Marketplace loans are paid straight to the
  borrower (escrow id 0); routing them through the escrow contract's
  revocation window is the next step.

## Planned

- Multi-asset lending (USDC and other Stellar assets) end to end.
- Governance UI: proposals, voting and parameter changes from the dashboard.
- Decentralised credit oracles that aggregate off-chain signals (mobile money,
  utility payments) into the trust score.
- Institutional lender tooling: pluggable underwriting models and bulk funding.
- Mobile-first experience and WalletConnect improvements.
- Mainnet launch after an external contract audit.

## Contributing

See [CONTRIBUTING.md](../CONTRIBUTING.md) for the workflow. Discuss larger changes
in an issue before implementing them.
