# Advanced LMS Sprint 22 — Assessment reports and AI teaching handoff
Implemented 30 October 2026. Baseline: v249. Existing Site, audience, original school branding and WhatsApp pause preserved.

## Delivered
Learning → LMS reports opens Assessments & mastery. Learning delivery reports retains the seven established Sprint 12 reports.
Six new reports:
1. Assessment completion/results: distinct assigned/submitted learners, retake attempts, best released learner percentages and frozen pass thresholds.
2. Topic evidence: latest released attempt per learner/assessment, validated question marks, weighted topic percentages, unique learner counts and configurable descriptive review threshold.
3. Objective question evidence: frozen question-objective links with valid marks, separate from the existing whole-activity objective proxy report.
4. Mastery/achievement progress: all-time current finalized evidence for active pathways, including retained archived challenge evidence, completed levels and recomputed badge eligibility.
5. Certificate readiness/validity: current qualifying evidence and recorded non-revoked badges; corrections and permanent credential revocation are reflected immediately.
6. Assessment follow-up: latest released results below frozen pass marks; descriptive teacher-review signals, no diagnosis/ranking/automatic support decisions.

Academic filters cover campus, year, grade, class, section, subject and term. Terms filter attempt submission/start dates. Mastery/certificates require all-time evidence within the chosen academic scope, so their term filter is cleared/disabled and direct term requests are rejected.
JSON pagination is 50 rows; totals cover the full qualifying report independently of pagination. CSV and A4 portrait Print / Save PDF export the full bounded report (maximum 10,000 rows). Original TMS logo and دی منٹور سکول are used for the Mentor issuer. CSV formulas are neutralized and printed text escaped.

## AI assistance
The existing teacher AI editor and configured provider path are reused; no new key, provider, model setting or API transport is introduced.
Open editable AI draft request carries only allowlisted numeric aggregate counts and fixed report/task labels into that editor. It excludes names, identifiers, individual marks, certificate references and report-row text, including topic/objective labels. Teachers add the relevant teaching topic/grade/subject, review the editable context and confirm privacy before explicitly pressing Generate draft.
Existing output editing, copy/discard, teacher review, Resource-library draft-only saving, rate limits, bounded requests, provider errors and publication controls remain in effect. Opening reports or the AI editor never sends model requests, saves drafts, publishes, grades, contacts families or changes awards. No live provider call was made during development.

## Authorization and evidence
New reports require learning.view, assignments.view and staff reporting permission (lms.analytics.view or linked teacher with lms.plan). Student and guardian identities are rejected. Tenant, allowed campus, active filter, current enrollment, subject/section teaching scope and individual assessment assignment are applied before aggregation. AI-editor handoff is offered only with lms.plan.
Question evidence excludes incomplete/unmarked, legacy, malformed or total-inconsistent attempts. A generic released-question validator was extracted from the existing mastery validator; mastery still additionally requires current matching finalization and non-void/current-version evidence.
Audits contain report type, filter IDs, threshold and row counts, not names, marks, source evidence or generated text. Private/no-store responses and rate limits apply.
Safe report bounds: 5,000 assigned learner-assessment pairs, 2,000 attempts, 8 MB saved snapshots, 20,000 question observations, 500 learner-pathway pairs. Oversize requests explicitly ask for narrower filters; none are silently sampled.

## Validation and remaining acceptance
385 regression tests pass, including eight new behavioral evidence-report tests. Coverage includes tenant/teacher/campus/term scope, individual assignments, distinct retakes, latest versus best scores, objective evidence, corrections, archived challenge retention, revocation, export escaping, aggregate-only handoff, role denials and size limits.
The actual results component was rendered using clearly labelled fictional props and visually checked in local browser preview. The temporary fixture was removed before packaging. Signed-in live report/AI generation/save acceptance, full mobile/accessibility review and production load tests remain Sprint 24 work. Existing provider availability/credit is not newly certified by mocked regression tests.
No schema migration or WhatsApp activity is introduced.

## Sprint status
1–21: prior implementations.
22: assessment reports and AI teaching handoff (this release).
23: selected advanced formats and separately scoped interoperability.
24: final school-wide end-to-end acceptance and release readiness.
Deferred: WhatsApp billing and controlled voucher/receipt delivery.
