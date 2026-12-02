# Phase 19 — Service-Level Objectives and Continuity Governance

HAZA-SMS v0.19.0 turns monitoring and recovery evidence into measurable, accountable operating commitments for each school tenant.

## Default objectives

The Operations Command Centre initializes seven editable objectives: platform availability, D1 availability, R2 availability, API request success, dashboard response-time compliance, verified backup freshness and recovery-drill readiness. Each objective has a target, measurement window, owner and optional technical threshold.

Every evaluation records the observed compliance percentage, sample count, target result and remaining error budget. A breached objective sends one deduplicated in-app alert per day to authorized monitoring users. Empty measurement windows are reported as insufficient evidence rather than healthy service.

## Continuity ownership

The governance register assigns five responsibilities to active school members:

- Incident commander
- Recovery lead
- Communications lead
- Data custodian
- Executive approver

Each role supports a distinct alternate and handover instructions. Changes are organization-scoped and audited.

## Formal reviews

Authorized managers select a 30, 60, 90 or 180-day review cycle. A formal review captures the current governance score, approval or action-required outcome, summary, decisions, corrective actions and approving user. The next review date advances from the approval time.

The governance score combines current SLO compliance (80%) and continuity-role coverage (20%). CSV and print reports provide an exportable evidence register.

## Security controls

- Reads require `monitoring.view`; changes require organization-wide `monitoring.manage`.
- Same-origin enforcement and rate limits protect all mutations.
- Objective owners and continuity assignees must be active members of the same organization.
- Every query and mutation binds `organization_id`.
- Configuration, assignments, evaluations and approvals are included in tenant recovery snapshots.
- Policy changes, manual evaluations, role assignments and reviews create audit events.

## Operating guidance

Start with the supplied targets and a 90-day formal review. Assign all five continuity roles, collect at least seven days of service samples, complete the Phase 18 recovery drills, then approve the first governance review. A breached objective should receive a named corrective action rather than a lower target unless the target is demonstrably inappropriate.
