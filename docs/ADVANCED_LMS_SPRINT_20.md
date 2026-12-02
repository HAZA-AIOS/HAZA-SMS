# Advanced LMS Sprint 20 — Subject completion certificates
Implemented 30 October 2026. Baseline: v247 / Sprint 19. WhatsApp billing and financial-message tests remain deferred.

## Delivered
- A certificate card in Learning → Badges & achievements, using the registered component.
- Staff with assignments.manage and lms.review within current teaching scope issue one certificate per learner/pathway. Learners and academic guardians can access only their authorized records.
- All five finalized/released mastery levels and all six non-revoked recorded badges are required. Retired pathways cannot issue new certificates.
- Unique reference, immutable issued identity/evidence snapshot, issuance audit and permanent organization-reviewer revocation with a required reason.
- Every read and print request checks current mastery and badge eligibility. Invalid evidence or revoked badges block printing. A corrected and re-finalized result can restore evidence eligibility, while explicit certificate revocation cannot be undone or reissued.
- A4 portrait certificate with original TMS logo and دی منٹور سکول for the Mentor issuer. Other organizations show their saved name without the TMS logo. No fabricated signatures or seals.
- Browser Print / Save as PDF, authenticated reference verification page, no public learner directory or bearer verification token. A saved PDF cannot update itself: recheck its reference.
- Backup coverage for certificate and audit tables; additive migration 0086. Immutable snapshots should be retained when rolling application code back.

## Validation and limits
Isolated fictional SQLite fixtures apply all migrations and cover qualification, duplicate/concurrent issuance, evidence correction, permanent revocation, staff/learner/tenant boundaries, and escaping of printable names/references. Existing badge access uses the same extracted authorization policy. No real production certificate is issued during development.
A clearly labelled fictional certificate was visually checked in the local browser preview and removed before packaging. Signed-in workspace/real-learner browser acceptance is not claimed. Printing uses the browser's PDF facility rather than a server PDF renderer. School role acceptance and printer-specific output remain operational checks. These certificates recognize the configured subject mastery pathway and are not government qualifications or externally accredited credentials.

## Sprint status
- 1–16: prior LMS implementations.
- 17: scoring/results implementation exists.
- 18: versioned subject mastery implementation exists.
- 19: badges and achievement engine deployed v247.
- 20: subject completion certificate engine (this release).
- Remaining 21–24 roadmap areas: consolidated workspaces, reports/AI, optional advanced formats/standards, and final school-wide end-to-end acceptance. Exact grouping will be confirmed against the roadmap when each begins.
- Deferred: WhatsApp payment method resolution and controlled voucher/receipt delivery.
