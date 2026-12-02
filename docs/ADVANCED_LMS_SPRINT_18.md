# Sprint 18 — Subject Mastery and Difficulty Progression

## Implementation

A school-authorized manager or assigned teacher can create a five-level pathway from five different published level challenges for the same campus, year, class and subject. Each uses a frozen manually selected question set with topic metadata, visible results and the timed runner; they must not have existing attempts. Each level has editable starting topic thresholds, minimum question coverage and a retake wait. Pathway versions and assessment links are immutable after creation. A teacher may replace a pathway with five new challenges once there are no active attempts; the new version starts fresh progress and retains earlier records.

Students see topic results and the next level's status. The server checks enrollment, prerequisites and retake delays before starting a mapped challenge; published challenges without a pathway cannot be started. An authorized reviewer explicitly finalizes a released, completely marked snapshot for mastery. Total-only score corrections, unmarked essays, hidden results, voided results, stale versions and legacy snapshots do not qualify. A reviewed score correction invalidates the previous finalization; a reasoned mastery exclusion is permanent. Progress is recomputed from evidence instead of preserving a stale result. Staff can inspect progress for learners in their teaching scope.

The pathway configuration and attempt finalizations have additive D1 persistence, backup coverage and audit events. A database change counter guards attempt creation against changes to assessments and evidence while progression is being computed. It does not turn this document into proof of production behavior; the signed-in teacher and student flow must be verified after deployment. Badges, certificates and formal grade changes are not part of this sprint.

## Operational constraints

- Teachers must create five qualifying published challenges and configure a pathway; deployment does not invent curriculum, topics, assessments or learner results.
- Existing assessments with attempts cannot be used retroactively, and certification mode remains disabled.
- Replacing a pathway creates a new version with new challenges; old evidence is retained for history rather than silently carried into the new policy.
- Required topics and optional learning objectives are checked independently using frozen question metadata.
- Prior result corrections can relock later levels. A legitimately started attempt remains resumable, while its evidence cannot complete a level until the prerequisites are met again.
- Real signed-in role-based acceptance remains necessary. Tests use fictional, isolated data.
