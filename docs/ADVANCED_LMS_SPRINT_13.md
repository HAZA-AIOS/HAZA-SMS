# Sprint 13 — Assessment Integration and Safety Foundation

Date: 25 October 2026. Extends the existing LMS; formal Examinations, assignments, academic marks, branding and navigation are preserved.

## Delivered

- Explicit assessment audiences: authorized manager, academically assigned teacher, linked student, linked academic guardian, or denied. A read permission without a usable audience no longer receives broad records.
- Shared organization, allowed-campus and active enrollment/year/class/section checks for student list/start/submission. Selected campus is only an additional filter. Staff access follows teacher subject assignments; parents see only linked academic children and cannot attempt/manage tests.
- Scope validation on related academic IDs, question banks and assessment publication. Existing teacher_can_publish settings are enforced. Incomplete keys, unsupported types and invalid schedules/marks are rejected before writing.
- New attempts freeze question prompts, options, private keys, marks, question order and timing in server-only snapshots. Database trigger prevents subsequent snapshot replacement. Shuffled order is generated once and retained.
- Fixed server deadline enforces the existing whole-assessment duration and closing window. Resume does not reset it. Late answers are rejected and the attempt is marked expired. The student runner displays time guidance; browser time never authorizes submission.
- Existing active attempts resume rather than consuming another retry. Atomic start insertion enforces attempt limits; guarded submission batches prevent duplicate final answers and return persisted scores under concurrent requests.
- Learner APIs omit answer keys, private snapshots, submission keys and other learners' responses. Results and feedback remain hidden until show_result is enabled and grading is complete; submission cannot leak an unreleased percentage.
- Manual grades require every essay score, finite numbers and frozen per-question bounds. Scope/state checks and version-guarded batches prevent stale partial grading. Audit records retain previous and new totals.
- Existing schedules survive edit dialogs; runner has Resume action; unreleased scores display Awaiting release. Marking UI uses frozen prompts and mark limits.
- Advanced assessment modes remain disabled in the API capability response. No new paid services, mastery awards or certification are activated by this sprint.

## Migration and compatibility

`drizzle/0079_lms_assessment_safety.sql` adds snapshot_json, deadline_at, submission_key and state_version to existing attempts, an active lookup index and an immutable-snapshot trigger. `db/schema.ts` mirrors the columns/index. No existing records are deleted or regraded. Existing attempt table backup coverage includes the new columns.

Historical completed results remain unchanged. Legacy attempts get a one-time snapshot of currently available content when needed, explicitly marked legacy=true. This cannot reconstruct historical edits and is not new mastery/certificate evidence. Existing legacy deadlines derive from original start time, so an old abandoned attempt can be expired rather than restarted with extra time.

New starts require active, valid question keys. Current published tests with incomplete answer keys need teacher correction. Teachers must have a current matching subject assignment; creating a test does not bypass that rule. Parents require existing assignments.view permission to access this endpoint; this sprint does not broadly grant parent role permissions.

## Architecture and access traceability

| Requirement | Implementation | Verification |
|---|---|---|
| Tenant/campus and enrolled audience | lib/assessment-safety.ts; assessment GET/start/submit | Migrated SQLite endpoint tests for wrong tenant/campus/class/learner |
| Assigned teacher access | canTeach and bankAccess; all write/read branches | Unassigned list/edit/archive rejection |
| Parent privacy | familyStudents and learner serialization | Linked academic child only; write/start denied |
| Private results | releasedAttempt and submit response | Pending and withheld marks not returned; release toggling tested |
| Stable history | snapshot service, migration trigger, frozen scoring | Edit/archive cannot change new attempt score; snapshot replacement rejected |
| Attempt reliability | atomic start, submission key, state_version, D1 batches | Parallel start/submit, replay and attempt limits |
| Grade integrity | validScore, frozen maxima, versioned review | Invalid maximum rejected; correct manual review uses original marks |
| Scope/author validation | scopeValid, validQuestion, bankAccess | Foreign IDs, invalid date/section/answer options rejected |

Existing permissions reused: assignments.view, assignments.manage and lms.review. No separate login, duplicate student records, external queue or database introduced. Proposed richer question versions, grading histories, autosave and per-question states remain future work.

## Verification

14 new tests execute actual API handlers against SQLite with every SQL migration applied. Fixtures are fictional and independent of production. Related school setup fixtures omit unrelated records with FK enforcement off; cross-entity scope rejection is verified through actual handler checks. This is not a claim of production D1 concurrency/load certification. The adapter serializes batches to model D1 atomic execution.

Validation passed: production build, TypeScript check, all 253 regression tests (including 14 new assessment execution tests), and git diff --check. No signed-in real-student browser acceptance or production load test is claimed. No API keys or paid AI calls are used.

## Deployment and recovery

Use the established Sites source/version/deployment workflow. Additive migration ships with the application. Keep migration 0079 applied if reverting source; do not remove snapshot columns or erase historical evidence. A new attempt snapshot trigger is compatible with the previous source, which does not write snapshots. Do not roll back the database destructively. If deployment migration fails, do not activate the new source against an unmigrated schema.

## Remaining work

Sprint 14: question version/approval workflow, metadata and essential new formats. Sprint 15: richer builder, blueprints and individual assignments. Sprint 16: per-question timer, autosave, reconnect and full state machine. Sprints 17–24: scoring/gradebook expansion, mastery, badges, certificates, consolidated workspaces, reports/AI, optional advanced formats/standards, final end-to-end release validation.

Current whole-test expiry rejects late unsaved answers; autosave/expiry finalization of previously acknowledged answers is a Sprint 16 feature. The UI countdown is guidance and may differ slightly with device clock skew. A server-reconciled per-question timer will replace it for challenges. Formal exam grade synchronization is not enabled.
