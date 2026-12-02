# Parent account role and layout audit

Review date: 3 November 2026. Baseline: v263.

## Findings
The signed-in demo parent had the staff attendance, timetable, examinations and learning navigation. Code review confirmed that parent examination permissions could enter school-wide analysis. The legacy portal also failed to separate academic and financial guardian flags. Some portfolio routes permitted parent mutations or returned private teaching evidence.

## Corrected contract
- Effective parent permissions allow only family portal/learning views and private communication. Staff registers, marks entry, school-wide examination reports/exports, account administration, bulk channels, teaching plans, interventions and settings are denied on the server.
- Dedicated parent pages select only active linked children. Campus, class, section and academic year come from the child's active enrollment. One linked child needs no selector; multiple children use a linked-child selector. A removed or missing guardian link never falls back to email or a whole-school roster.
- Academic and financial rights are checked separately for each child. Financial-only links receive no attendance, grades, assignments, resources or portfolios. Academic-only links receive no invoices/balances.
- Parents view only published marks/grades, class-targeted assignments/resources and approved portfolio evidence explicitly shared with guardians/school. Private teacher comments and draft/import evidence are excluded. File downloads require an academically authorized link and visible shared resource, own child submission or guardian-shared approved portfolio.
- Parent portfolios are view-only, including direct POST/PATCH/DELETE requests. Test-taking and student submission actions remain in the student account.
- Child leave applications use a full-width date-and-reason form. Identity, campus and class are resolved server-side. The internal application goes to an active authorized office recipient, with a notification and audit entry. The receipt directs parents to Communication → Sent messages. Submission does not approve leave or change attendance; the office reviews it through its existing Communication inbox. Missing office configuration returns clear guidance. Request IDs prevent duplicate inserts/retries. No new external messages are sent automatically.
- Communication composition forms use the full workspace width. Parent account dialogs use approximately 70% desktop width, constrained to the mobile viewport. Original school logo and theme remain unchanged.

## Verification
Ten isolated fictional SQLite tests cover role permission filtering, academic/financial separation, other-campus linked children, forged/removed/inactive links, staff API denial, parent portfolio write denial, leave recipient/deduplication/no attendance changes, private evidence and file access, and real authorization with missing guardian links. TypeScript and the full regression suite are required before publication. Live checks use the existing demo parent account without submitting leave, messages, grades, fees or attendance.

This is a parent role review; it does not close Sprint 24 device, recovery, load or the full practical school-learning-journey gates. WhatsApp billing remains paused.

Live verification: parent leave form measured 1,113 px, equal to the available workspace width. Parent dialog viewport sizing compensates for the existing 0.85 dashboard zoom so the visible dialog is approximately 70% of the desktop viewport. Live linked-child assignments, badges and valid demonstration certificate were viewed without submitting messages or leave.
