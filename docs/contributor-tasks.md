# Contributor task drafts

These are proposed tasks for this checkout. None is an assignment or a promise of funding.
Check for an existing issue before publishing a draft. Use the [contribution guide](../CONTRIBUTING.md)
for setup and use fictional data in tests.

## 1. Count only unread notifications in the dashboard bell

**Problem.** The bell labels the length of the returned list as unread, even when some rows have been read.

**Scope.** Start in [NotificationWidget](../components/dashboard/NotificationWidget.tsx) and the
[notifications route](../app/api/notifications/route.ts). Return the user's unread count independently
of the 20 most recent messages. Keep read messages available in the dropdown.

**Acceptance tests**

- [ ] Three unread and two read messages produce a visible count of three and the same accessible label.
- [ ] More than 20 unread messages are counted correctly without fetching all messages.
- [ ] Another account's messages never affect the count. Clearing the list resets the badge.

## 2. Include older active loans in the repayment calendar

**Problem.** A loan older than 20 newer records only appears when the borrower opens its direct link.

**Scope.** Separate the deadline query from the history window in the [repayment page](../app/dashboard/borrower/repay/page.tsx)
and [queries](../lib/db/queries.ts). Use bounded pages ordered by due time and ID, with undated loans last.

**Acceptance tests**

- [ ] A borrower with 25 recently settled loans can still find an older active loan without its URL.
- [ ] Equal due dates across page boundaries produce no gaps or duplicates.
- [ ] A selected loan remains selected when paging. Test borrower isolation and missing dates.

## 3. Add an end-to-end check for the repayment calendar download

**Problem.** Component tests check the event text, but a browser must also deliver the expected file.

**Scope.** Add a focused Playwright spec alongside [the lending flow](../e2e/lending-flow.spec.ts).
Use a local session fixture and fixed dates. Never contact a real wallet or network.

**Acceptance tests**

- [ ] At a mobile viewport, select a future loan using the keyboard and download its reminder.
- [ ] Parse the downloaded file and confirm one event at the UTC deadline, without a wallet, loan ID or balance.
- [ ] Confirm the overdue row has no download and that downloading leaves the selected loan unchanged.

## 4. Preserve a confirmed payment when recording fails

**Problem.** The wallet can finish its transfer before the app receives a successful recording response.
A borrower needs a clear next step without sending a second payment.

**Scope.** In [BorrowerRepayWidget](../components/dashboard/borrower/BorrowerRepayWidget.tsx),
distinguish transfer confirmation from recording. Allow the borrower to retry recording the same
transaction through the [repayment API](../app/api/loans/repay/route.ts).

**Acceptance tests**

- [ ] Simulate a successful transfer followed by a recording timeout. Show the confirmed hash and a recording retry.
- [ ] The retry never signs or submits another transfer. A duplicate response is reconciled against the current loan.
- [ ] With two loans open, recovery for one cannot change the other. Use mocked wallet and server calls.

## 5. Keep payment reminders consistent with repayment quotes

**Problem.** The [scheduler](../lib/scheduler/payment-due.ts) subtracts repayments from principal
and can fall back to the full principal when only interest or fees remain.

**Scope.** Share server-side balance calculation with [preflight](../app/api/loans/repay/preflight/route.ts).
Apply the loan's locked fee when available. Keep notification delivery separate from the calculation.

**Acceptance tests**

- [ ] For 100 XLM principal, 4 XLM interest, 2.5 XLM fee and 100 XLM paid, both reminder channels show 6.5 XLM.
- [ ] A settled loan receives no reminder. Test legacy fee settings and partially repaid loans.
- [ ] Extend [scheduler tests](../__tests__/scheduler/payment-due.test.ts) with stub email and webhook transports.

## 6. Preserve the borrower history cursor across the first load

**Problem.** The [history client](../app/dashboard/borrower/history/client.tsx) receives a cursor
but the [list](../components/dashboard/borrower/TransactionList.tsx) starts with a null cursor.
The [API](../app/api/borrower/transactions/route.ts) pages loans and derives the next cursor from an event timestamp.

**Scope.** Use a consistent page boundary for the initial render and subsequent requests.
Include an ID as a tiebreaker. Keep filters scoped to the authenticated borrower.

**Acceptance tests**

- [ ] The first request for more rows continues from the server-rendered page.
- [ ] Equal timestamps and repayments recorded after origination cause no skipped or repeated entries.
- [ ] A malformed cursor produces a clear error. The final page stops further requests.

## 7. Show each lender's own share of repayments in portfolio analytics

**Problem.** The [portfolio](../app/dashboard/lender/portfolio/page.tsx) filters a global repayment
list by the primary lender. A second contributor's payout can be absent from the report.

**Scope.** Select the current lender's payouts using the recorded per-lender allocation.
Support older single-lender rows. Check the input to [yield analytics](../lib/lender/yield-analytics.ts)
and avoid loading unrelated borrowers' repayments into memory.

**Acceptance tests**

- [ ] With payouts of 29.7 and 19.8 XLM plus a 0.5 XLM fee, each lender sees only their payout.
- [ ] Matching by both wallet and user ID never doubles a payout. Legacy records continue to work.
- [ ] Add a two-lender fixture to the [analytics tests](../__tests__/lib/yield-analytics.test.ts).

## 8. Filter marketplace loans by the amount still needed

**Problem.** A lender with a limited budget can filter by term and reputation but cannot find
requests they could finish funding in one payment.

**Scope.** Add a maximum remaining XLM filter to the [marketplace](../app/dashboard/lender/marketplace/page.tsx).
Apply the filter before pagination in [queries](../lib/db/queries.ts). Preserve sort and duration settings.

**Acceptance tests**

- [ ] With a 25 XLM limit, include a 100 XLM request funded to 75 XLM and exclude one funded to 74 XLM.
- [ ] Reject invalid amounts and reset the cursor when the limit changes. A bookmarked URL restores the filter.
- [ ] Extend [marketplace tests](../__tests__/lib/marketplace.test.ts) with fractional boundaries and no matches.

## 9. Build a read-only Soroban governance proposal list

**Problem.** The repository includes a [governance client](../lib/contracts/governance.ts) but
no dashboard for viewing proposals.

**Scope.** Read proposal count and details from the configured testnet contract. Display status,
deadline and proposed changes. Keep voting, signing and execution outside this task.

**Acceptance tests**

- [ ] A mocked contract with multiple pages loads a bounded number of proposals per page.
- [ ] Distinguish no proposals, missing configuration and RPC failure. Offer a retry for transient failures.
- [ ] Test keyboard navigation and confirm that the view never requests a transaction signature.

## 10. Add an isolated PostgreSQL backup restore drill

**Problem.** The [backup tests](../__tests__/scripts/backup-script.test.ts) stub database tools.
A real restore test would catch schema and data errors that tool stubs cannot.

**Scope.** Use two disposable local PostgreSQL databases with synthetic data to exercise the
[backup script](../scripts/backup.sh) and [recovery procedure](disaster-recovery.md).
Keep the drill separate from deployments. Never accept a production connection string or use cloud storage.

**Acceptance tests**

- [ ] Restore representative loan and repayment fixtures into the empty target. Compare totals and relationships.
- [ ] A deliberately truncated test artifact fails the drill and is reported clearly.
- [ ] Document one local command and verify cleanup after success and failure.
