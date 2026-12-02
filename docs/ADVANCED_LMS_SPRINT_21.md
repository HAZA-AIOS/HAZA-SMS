# Advanced LMS Sprint 21 — Consolidated Learning Workspaces
Implemented 30 October 2026. Baseline v248. WhatsApp billing and financial delivery tests remain paused.

## Delivered
Learning → Overview replaces the original broad feed with a read-only role-scoped workspace.
- Students: pending activity counts, latest submission status/instructions, assessment opportunities, in-progress resume shortcuts, released results and subject mastery/achievement/certificate status.
- Parents: academic-child selector, authorized child's activity/results and progress summaries. No assessment starts, grading, submissions or comments on behalf of a child.
- Teachers: current subject/class assignment scopes, marking/release/finalization queues, released attempts below the frozen pass threshold, activity submission backlog and class summaries.
- Administrators: permitted campus/class summaries and the same operational queues. A selected learner narrows attempts and supplies achievement inspection; class/teaching activity summaries retain the selected academic filters.
- Campus/year/class/subject filters, refresh, clear/retry and explicit list limits. Filter context is saved through the existing Save my view action and account/organization/campus-specific browser preference key. Destination modules independently enforce access and do not silently inherit all overview filters.
- Quick actions open assessment preflight or a review form without starting/submitting/grading automatically. Achievement links carry the chosen learner/pathway.
- Current evidence checks prevent stale badges/certificates from appearing valid. School student/parent progress visibility settings are honored.

## Access and existing destination changes
The new endpoint requires learning.view and assignment records require assignments.view. SQL applies tenant, permitted/active campus, enrollment or current teacher subject assignment and academic filters before summary calculation. Parent links require an active guardian and receives_academic.
The bootstrap no longer returns broad draft/resource/assignment/syllabus feeds. Existing Resource library and Syllabus modules remain available.
The submissions destination now scopes activities, rosters, attachments, comments and feedback by eligible delivery and current enrollment. Learners receive no private teacher notes, no other learners' submissions and no unpublished score. Parents have read-only feedback access. Student mutation lookups additionally check delivery eligibility. No grades, awards or certificate issuance occurs by loading the overview.

## Validation and limits
Migrated SQLite tests with fictional records cover student spoofed filters, individual delivery, inactive guardians, parent child switching, teacher assignment/campus filters, private feedback and score withholding, immutable read-only overview behavior, correction-aware achievements, progress visibility and bootstrap feed privacy.
The actual presentational component was rendered with clearly labelled fictional props for local browser layout inspection; it is not a live account test. The temporary preview was removed before packaging. Real signed-in role acceptance, full mobile/accessibility coverage, production load/concurrency and complete destination audits remain Sprint 24 work.
List limits: 30 activities, 20 opportunities, 40 relevant attempts, 200 learner choices, 50 class summaries and 20 active selected-learner pathways. Work counts are calculated over the scoped metadata before slicing lists; pathway details are explicitly limited to the checked latest 20. The endpoint uses the current runner as final authority for start eligibility; there is no new attempt/award worker.
No database migration, external AI call, payment setup or WhatsApp send is introduced.

## Remaining sprints
1–20: prior implementations. 21: consolidated workspaces (this release).
22: learning reports and AI assistance.
23: selected advanced question formats; interoperability requires explicit scope.
24: end-to-end school acceptance and release readiness.
Deferred: WhatsApp billing resolution and controlled voucher/receipt delivery.
