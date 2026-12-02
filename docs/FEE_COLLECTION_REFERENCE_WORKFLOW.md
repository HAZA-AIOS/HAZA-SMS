# Reference payment collection workflow

The school supplied three screenshots on 3 November 2026. Their interaction pattern is implemented within the existing purple school theme: search selectors above, per-student voucher tables, totals and a full-width payment footer.

- Start empty; type in Student name/admission number, Guardian name/CNIC/phone, or Voucher number. Select a matching result to load its scoped vouchers. Search results identify student admission, guardian, city and available class/section context. Full guardian identity numbers are searchable but not returned/displayed in results.
- Single Invoice uses radio selection; Multiple Vouchers uses checkboxes grouped under each linked child. Only the selected campus and organization are queried; prior-campus debt remains collectible in its invoicing campus. Child academic context is also campus-scoped.
- Rows display stored subtotal, discount, net excluding fine, prior paid, fine and remaining balance. Expand the fee title to inspect recorded item descriptions and amounts. Selected per-child and grand totals update with selection.
- Received amount allocates oldest selected balances first. Individual row amounts can be edited; Paid in full fills selected balances. Whole PKR and maximum 50-voucher receipts follow existing collection constraints. Read requests are paged in batches of up to 200 vouchers; if more than 50 payable vouchers are loaded, the operator must explicitly select a posting subset.
- Save posts without opening print; Save & Print posts and opens the saved receipt. The saved receipt link remains visible if a browser blocks the popup. Cancel clears selection without submitting. A submission lock prevents repeated form submissions while a request is in flight.
- The existing collection backend revalidates campus, accounts, financial-period locks, amounts and outstanding invoices, and audits the receipt. This UI does not add a second payment ledger or change fee calculation rules.
- Screenshot-only scholarship/Skip Fine controls are not exposed: separate scholarship amounts are not tracked by this invoice schema and fine changes belong in existing permission-controlled adjustment workflows. No screenshot amounts or people were copied into live financial data.

Verification uses fictional SQLite fixtures for lookup/campus boundaries and unit cases for authoritative totals and allocations. No live payment is posted during tests.

## Zero-balance guardian review

Guardian searches retain linked students independently of payable balances within the authorized campus scope. Each child is shown even when every child has no payable voucher. Paid vouchers are loaded read-only through the scoped includeSettled option and cannot be selected for a new payment; ordinary unscoped collection loading and payment POST checks remain outstanding-only. A child without invoices is shown as no vouchers issued, rather than omitted or described as having paid an invoice. Load errors never confirm a zero balance. Per-child and grand historical totals include all shown vouchers; selected payable due is displayed separately in the payment footer.
