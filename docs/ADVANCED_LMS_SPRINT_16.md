# Sprint 16 — Advanced Question Timer and Assessment Runner

Date: 26 October 2026. Extends the existing LMS builder and assessments. Formal Examinations, gradebook records, identity and school branding are preserved.

## Delivered experience

New assessments created in the builder default to the saved, question-by-question runner. Existing published assessments and active attempts keep their previous runner. An unattempted assessment can be revised and republished with the new runner explicitly enabled; attempts already in progress are not migrated or silently retimed. API clients must explicitly send runnerEnabled=true, preserving compatibility with older callers.

Students receive one active question at a time, progress, restrictive or informational timing, saved/unsaved indicators, connection/conflict feedback and a completion screen. Navigation is forward-only. Finalized, skipped and expired questions cannot be reopened. Before opening a question the student sees its effective allowance, where applicable. The next timer does not start while the student is offline or looking at the ready screen. Whole-test and availability deadlines continue between questions.

Autosave debounces edits; Save now and Save and submit answer are explicit alternatives. Page reload restores acknowledged answers and the original server deadline. Unacknowledged edits are held only in the current tab; they are not represented as saved, persisted in local storage or guaranteed after a tab/browser crash. A dirty-page exit warning provides an opportunity to save first.

Native dialog behavior, visible labels, keyboard-native response controls, focused question/ready/completion headings, descriptive progress indicators, non-announcing countdown updates and existing RTL response support are retained. Responsive grids avoid primary horizontal scrolling.

## Timer modes

| Mode | Restrictive policy |
|---|---|
| None | No countdown, apart from the assessment closing window |
| Individual question | Separate deadline for each opened question |
| Whole assessment | One deadline from attempt start |
| Combined | Earliest applicable question, whole-test or closing deadline |
| Question group | One shared deadline for each consecutive group of configured size |
| Practice guide | Informational per-question countdown; continuing past it is permitted |

Question-group timing divides the saved question order into consecutive groups, not academic class sections. A group's timer starts when its first question opens. Expiry finalizes the active question and unopened questions in that group; it does not start the next group. It is not a rich shared-passage section editor, which belongs with advanced content types.

Practice guidance is available only for practice assessments. Disabling the saved runner limits delivery to existing none/whole-assessment modes. Level challenges and certification remain unpublished drafts until their mastery/credential dependencies are implemented; this sprint does not award badges or certificates.

## Timing defaults and accommodations

Allowances resolve once before an attempt is created, in this precedence:

1. Explicit assessment question override.
2. Question-bank metadata default seconds.
3. Assessment default seconds.
4. Applicable school/grade/subject timing profile.
5. Built-in type/difficulty allowance.

Within profiles, school < grade < subject < combined grade+subject. Scope defaults and type/difficulty overrides are configurable with organization-wide lms.settings.manage permission. The UI supports school/grade/subject scope, per-format difficulty allowances and removal of an override. Individual question metadata remains editable in the question bank. Explicit per-question override maps are supported by the API; ordinary authoring can use question metadata.

Initial built-ins follow the approved prompt: for example MCQ 45/60/90 seconds, true/false 30/45/60, numerical 60/120/180, matching/ordering 90/120/180 and essay 300/600/900 for easy/medium/hard. Configurable base allowances are 5–7,200 seconds; authorized accommodation multipliers apply afterward.

Authorized staff with assignments.manage and lms.review may approve an enrolled student's 1–5 time multiplier, an untimed equivalent, and extra attempts with a recorded reason. They must have teaching/campus access to the assessment. Accommodations are snapshotted before the next attempt; editing a profile or accommodation never resets a current deadline. Closing windows remain hard limits, including for extended-time or untimed arrangements; staff must schedule a sufficient window beforehand.

## Server authority and lifecycle

- The server chooses question order, records start times and calculates deadlines. Client clock/deadline claims never authorize extra time.
- UI countdown uses a server sample plus a monotonic browser clock, avoiding dependence on changes to the device wall clock. It remains guidance; server enforcement is authoritative.
- Question states: not_opened → active → submitted / timed_out / skipped.
- A partial unique index permits at most one active question per attempt. Attempt state-version comparison and guarded atomic batches serialize open/save/finalize operations across tabs/devices.
- Final responses and marks are computed from immutable attempt content. Client-supplied scores or future-question submissions are not used.
- Finalization is replay-resistant and historical responses are not overwritten. At completion, objective work is graded; essays stay submitted for existing teacher marking. Released results remain controlled by the assessment's current result-release setting.
- At expiry, only the last valid answer acknowledged by the server is used. Otherwise marks are zero. Unsent late edits are discarded with an explicit client message. There is no undisclosed grace period or trusted client timestamp.
- Expiry is reconciled on runner requests/reconnect and at client expiry/polling. There is no promise of a background process running while every browser is closed. Reconciliation is idempotent and does not require the original browser to remain open.
- Closing an assessment is treated as a terminal delivery limit: acknowledged work is finalized; new answer edits are not accepted. Do not close an assessment if learners should still finish it.

A completed attempt can have timed-out questions and a normal graded/submitted state. Per-question status records the expiry outcome; ungraded essays still require teacher review. This differs from legacy all-at-once expiry, which retains its previous expired-attempt behavior.

## Connection and concurrency policy

Strict timers do not pause on inactive tabs, refresh, connection loss or teacher suspension. Periodic state synchronization, online/visibility recovery, explicit reload, debounce cancellation and a serialized client request queue avoid conflicting in-flight actions. Unsaved answers are kept in tab memory until saved, superseded by a finalized question, explicitly discarded, or the tab is closed.

A stale version cannot overwrite another acknowledged answer. Conflicting tabs must reload saved state; unsaved text stays visible until the user chooses to discard it. If an acknowledgement was lost but the server has the identical answer, reconnect recognizes it as saved. A lost connection is not a basis for trusting locally claimed submission times.

The policy is intentionally acknowledgement-based: network delivery and server commit can consume part of an allowance. Users must leave time to save; offline or in-flight edits are not guaranteed eligible at expiry. No perfect cheating prevention, offline examination support or zero-latency guarantee is claimed.

## Staff adjustments

Attempt registers include Suspend, Resume and Void and restart for eligible saved-runner attempts. Actions require existing manage/review permissions, authorized academic scope, a reason, an expected attempt version and a unique request identifier.

- Suspension prevents answer changes while clocks continue.
- Resume preserves existing deadlines and reconciles any expiry.
- Void and restart retains the old attempt, saved evidence and adjustment reason, closes unfinished question states, and grants exactly one additional attempt. Retrying the same adjustment cannot duplicate the grant.
- Already graded/completed work is not silently voided through the active-attempt restart control. Staff can approve another attempt separately; broader result revision belongs to Sprint 17.

## Data and integration

Migration `0082_lms_timed_runner.sql` is additive:

- runner_enabled and timing_json on assessments.
- runner_version on attempts.
- lms_attempt_questions: position, group, question/section deadlines, acknowledged response/version, saved/finalized timestamps and elapsed time.
- lms_timing_profiles: scoped configurable allowances.
- lms_assessment_accommodations: future-attempt timing and retry approvals.
- lms_attempt_adjustments: reasoned staff action history and replay identifiers.

`db/schema.ts` mirrors these records, and all four new tables are in backup coverage. Existing immutable attempt/publication snapshots remain the source of truth. Timing settings and resolved allowances are included in new attempt snapshots; keys/rubrics remain server-only. The grade-level FK is enforced by SQL migration and scoped validation, consistent with existing schema-model conventions for grade IDs.

`lib/assessment-timing.ts` resolves modes/defaults/deadlines. `lib/assessment-runner.ts` validates student operations, saves and finalizes. `lib/assessment-runner-admin.ts` handles scoped defaults, accommodations and adjustments. The existing assessment route retains origin checks, authorization and rate limiting, with a separate bounded runner-write bucket to support autosave.

The legacy bulk submit endpoint rejects new runner attempts, preventing bypass of question deadlines/progression. General student LMS reads omit the full content of saved-runner attempts; only the authorized current question and its response-control specification are returned through the runner. There are no future question keys or teacher-only scoring definitions in learner payloads.

## Verification and traceability

18 new migrated SQLite API execution tests cover:

- Unopened initialization/current-question privacy, refresh and repeated open.
- Autosave recovery, invalid responses, stale versions and forward-only finalization.
- Saved/unsaved expiry behavior, zero marks, global expiry and idempotence.
- Combined clock bounds and ignored client clock claims.
- Group expiry without starting unseen groups.
- Informational practice timing.
- Approved multiplier/untimed equivalence and frozen accommodations.
- Suspend/resume without extra time; idempotent restart and retained history.
- Concurrent opens/saves and exactly one active question.
- Student/tenant/staff permission rejection.
- Scoped timing profiles and precedence.
- Early finish, manual grading integration and authorized score release.

Earlier assessment builder, question format and school-module regression tests remain in the suite. SQLite fixtures and atomic batch adapters test the actual handlers with all migrations; they are not a production D1 concurrency/load certification.

Desktop browser checks used the actual runner/response components with a temporary fictional transport fixture, while backend behavior was tested separately against migrated SQLite. Confirmed one-question display, countdown, save acknowledgement, text/matching response recovery after page reload without resetting the fixture deadline, forward-only ready state and completion screen. Dialog width was 940px; document width equalled viewport (1363px), with no horizontal overflow. The fixture page and API were removed before building. No real school/student records were used.

Real-school signed-in acceptance, separate mobile-device/browser testing, assistive-technology testing and production load testing remain pending. Responsive CSS and keyboard-native controls are implemented, but full WCAG conformance is not claimed. The React checklist was applied to effects/cleanup, monotonic timing, state refs, queued requests, focus, labels and input serialization.

Validation passed: production build, TypeScript check, git diff --check and all 308 regression tests, including 18 new runner tests. Source/deployment identifiers are recorded in the delivery report.

## Recovery and next sprint

Keep additive schema and acknowledged evidence during recovery. Old source cannot safely process new runner attempts; prefer forward repair or scoped delivery suspension rather than rolling back to code without this protocol. Do not delete timing snapshots, attempt states or adjustment records to retry a deployment.

Completed baseline: LMS Sprints 1–15, plus this Sprint 16 delivery. Next: Sprint 17 — Scoring, Results and Gradebook Integration. Sprints 18–24 retain their planned scope. WhatsApp remains independently paused. No new paid services or AI calls were used.
