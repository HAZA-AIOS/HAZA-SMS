# Sprint 15 — Assessment Builder and Assignment Engine

Date: 26 October 2026. Continues the existing LMS assessment workspace. Formal Examinations, academic grades, authentication and tenant structures are preserved.

## Delivered

- Five-step assessment builder: academic scope; questions; timing/scoring; assignments; review/publication.
- Enabled practice, topic quiz and formal LMS test modes. Level challenge and certification configurations can remain drafts but cannot be published; timer/mastery/credential dependencies are not falsely activated.
- Academic year, campus, class, section, subject and optional term validation. Classes tied to a year and terms tied to another year cannot be mixed. Uses existing entities and teacher assignment/campus permissions.
- Manual selection of published, valid questions from compatible subject/grade banks, plus blueprint rows specifying bank, topic, difficulty and question count.
- Whole-class/section assignment or explicit selected students. Named students must be actively enrolled in the exact scope. Assignment is enforced in list/start/submit and linked-parent visibility, not merely in the UI.
- Pass marks, attempt limits, scheduling, shuffled order, result release and untimed/whole-assessment timing. Practice defaults untimed and allows zero-as-unlimited attempts. Other modes require a finite limit.
- Read-only publication preview and server revalidation on publish. Checks cover content, keys, approved state, question-pool sufficiency, subject/grade, required topic coverage, audience and enabled mode. Teacher publication settings remain enforced.
- Immutable published assessment snapshots with frozen settings and approved question content/keys. Each blueprint attempt draws and stores a unique selection from that frozen pool. Resume preserves it.
- Optimistic draft revision checks, atomic child writes and publication version history. Concurrent publishing cannot create competing partial versions. Start checks the authoritative assessment revision and status at insertion.
- Content, timing and assignments lock after an attempt exists, with an atomic no-attempt check on draft updates. Delivery controls can still close/archive/reopen the published version or control graded-score visibility.
- Student preflight explains question count, pass mark, attempts, timing, instructions and current credential impact. Untimed runner displays an appropriate notice; availability closing times still apply.

## Publication and question-pool policy

A blueprint has at most ten rows and requests at most 100 questions total. Each row chooses an authorized bank and may constrain exact topic and item difficulty. Candidate sets must be disjoint, have enough valid published items, and have equal marks within each row. This keeps total marks comparable across random draws. Rows may carry different marks from one another. A required topic must have its own explicit row with at least one selected item; merely existing somewhere in a broad random pool is insufficient.

A row can freeze up to 500 candidates, with at most 1,000 candidates overall and a bounded serialized pool. Oversized pools must be narrowed using filters. A manual assessment has up to 100 distinct questions. Named assignments allow up to 200 students within scope.

Publishing freezes the approved pool/content at that point. Later edits or archival in the source bank do not silently alter the published version or existing attempts. Close the assessment to halt delivery if a published item is discovered to be invalid. Before any attempts exist, save a revised draft and republish to adopt new content. Publication versions remain sequential and immutable even when a draft temporarily has no active published pointer.

Blueprint preview shows an illustrative selection. The actual draw happens independently on the server per attempt; preview is not a promise of a particular student's draw. Selection order can also be shuffled, and the saved attempt remains authoritative.

There is no automatic formal Examinations/gradebook synchronization, badge issuance, mastery unlock or certification in this sprint. Practice completion alone does not create a formal grade. Essay work retains teacher marking and withheld-result behavior.

## Assignment and lifecycle

Class assignment uses current active enrollment dynamically, including students enrolled after publication. Named assignment additionally checks the explicit assignment record. Students transferred out lose current delivery access; delivery controls remain available to authorized staff even if old named recipients are no longer enrolled.

After any attempt starts, change content/cohort by creating a new assessment. Close/archive/score-release changes remain available without rewriting attempt snapshots or marks. Closing deliberately stops new attempts and submissions under the existing availability policy; Sprint 16 will expand interruption/state handling. Do not close an assessment if active learners should still finish it.

Legacy assessments keep existing class assignment and live-question behavior until republished through the builder. Their existing attempt snapshots/results remain unchanged. Legacy close/reopen is allowed only with valid current published questions and the existing publication permission. Incomplete new drafts cannot bypass checks using the delivery-status endpoint.

## Technology and migration

- `lib/assessment-builder.ts`: scope/configuration validation, mode registry, pool compilation/selection, preview, publication, assignment writes, revision locking and delivery controls.
- `lib/assessment-safety.ts`: named-assignment eligibility and untimed deadline policy integrated with existing enrollment checks.
- `app/api/learning/assessments/route.ts`: builder dispatch, attempt selection from frozen publication, authoritative start revision guard, scoped recipient data, assignment/history reads and learner projections.
- `app/AssessmentBuilder.tsx`, existing assessment panel and scoped CSS: controlled multi-step authoring, preserved selections, preview gate, delivery controls and student preflight. Native dialogs retain focus containment/Escape behavior; question cards/navigation are not changed to horizontal scrolling.
- `drizzle/0081_lms_assessment_builder.sql`: additive assessment policy/revision columns, `lms_assessment_assignments`, and immutable `lms_assessment_versions` with appropriate indexes. Existing records receive compatible defaults; no existing attempts are rewritten.
- `db/schema.ts` mirrors the migration. Both new tables are included in the existing backup table list.

Private publication snapshots never appear in learner responses. Learners receive no bank-pool blueprint or assignment roster. Staff recipient lists are restricted to allowed campuses and academically assigned classes/sections. Export/history routes retain existing authentication and permission checks. Existing `assignments.view`, `assignments.manage` and `lms.review` permissions are reused; no broad role grant is introduced.

Publication/draft changes and delivery controls record metadata-only audit events. Content/answer keys remain in protected application data rather than audit metadata.

## Validation and traceability

| Requirement | Verification |
|---|---|
| Draft and preview workflow | Empty draft accepted; preview is read-only; incomplete publication rejected |
| Frozen content/settings | Published keys/marks remain stable after source question edits/archive |
| Individual assignment | Assigned student allowed; same-class unassigned student/direct API/parent access denied |
| Academic scope | Foreign/wrong-class recipients, wrong section and wrong term rejected |
| Blueprint integrity | Counts, uniqueness, topic coverage, difficulty and stable resume verified |
| Publication rejection | Insufficient/overlapping/mixed-mark pools and missing topics fail |
| Practice reliability | Unlimited repeated attempts, no timer, no automatic gradebook writes; closing window expiry |
| Future modes | Level challenge/certification publish and question timers remain blocked |
| Attempt history | Content lock with retained delivery controls; no stale snapshot rewrites |
| Revision safety | Sequential republishing, immutable snapshots, concurrent publish and stale revision checks |
| Authorization | Teacher publication setting, malformed lists, cross-tenant IDs and learner history access tested |
| Legacy compatibility | Existing tests/attempts still work; legacy close/reopen does not enable incomplete new drafts |

17 new database-backed tests in `tests/lms-assessment-builder.test.mjs` use the shared migrated SQLite handler fixture. Previous assessment/question-type tests continue to run. As before, fictional fixture setup omits unrelated FK parents; tests validate scoped API behavior and transactional batches, not production D1 load capacity.

Desktop browser QA used the actual builder on a temporary fictional fixture page. Confirmed academic scope, class grade labels, subject-compatible published questions, retained selection across steps, practice defaults (untimed/unlimited), selected-student controls, review summary and disabled Publish before validation. Dialog width was 940px and page width equalled viewport (1363px), with no horizontal overflow. The fixture was removed before build. No real school records were modified. Real-school signed-in acceptance and separate mobile-browser acceptance remain pending.

The React checklist was applied to controlled multi-step state, immutable state updates, hooks, labels, keyboard-native inputs, dialog lifecycle and scoped layout. Local scheduling inputs are converted to explicit ISO timestamps before submission, avoiding server/user time-zone ambiguity.

Validation passed: production build, TypeScript check, git diff --check and all 290 regression tests, including 17 new builder tests. Concurrent first-start versus draft-save is covered: only one can commit. Source/deployment identifiers are recorded in the delivery report.

## Recovery and next sprint

Preserve additive schema/history during recovery. Do not delete immutable publication versions or force database rollback. Prefer closing affected assessments and forward repair; pre-Sprint-15 source cannot enforce named assignments or safely grade all new delivery policies.

Completed: LMS Sprints 1–14 baseline plus Sprint 15 delivery. Next: Sprint 16 — Advanced Question Timer and Assessment Runner (per-question states, autosave, recovery, accommodations and timer modes). Sprints 17–24 retain their planned scope. WhatsApp remains independently paused. No new paid services or AI usage were introduced.
