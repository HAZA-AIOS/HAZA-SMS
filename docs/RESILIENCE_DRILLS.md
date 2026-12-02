# Phase 18 — Proactive Resilience and Recovery Drills

HAZA-SMS v0.18.0 adds tenant-isolated, evidence-based recovery exercises to the Operations Command Centre.

## Safety boundary

Every drill is a guided simulation. The feature records plans, checklist evidence, outcomes and improvements. It does not restore a database, roll back a deployment, create temporary production accounts or overwrite school records.

## Exercise catalogue

- **Backup restore:** verify snapshot integrity, define an isolated recovery target, review the manifest and record recovery timing.
- **Deployment rollback:** identify the last-known-good Site version, rehearse authority and review the post-rollback smoke tests.
- **Incident response:** tabletop detection, ownership, communication, recovery and lessons learned.
- **Access continuity:** confirm alternate authorized administration, least privilege, recovery contacts and revocation procedure.

## Workflow

Authorized monitoring managers schedule an exercise, start its guided checklist, record evidence per step and complete it with a passed, partial or failed result. HAZA-SMS calculates an exercise score and an overall 100-point readiness score. The four drill types contribute 25 points each, weighted by freshness and outcome.

Policies support 30, 60, 90 or 180-day cycles and reminders 3, 7, 14 or 30 days before due dates. The existing authorized dashboard heartbeat evaluates the schedule at most every six hours. Missing, due and overdue drills generate one deduplicated in-app reminder per day for users with `monitoring.view`.

## Security and audit controls

- Reads require `monitoring.view`; mutations require `monitoring.manage` and organization-wide access.
- All database reads and writes include the authenticated `organization_id`.
- Same-origin and rate-limit controls protect write actions.
- Policy, drill, checklist and completion changes create audit events.
- Recovery drill tables are included in organization backup snapshots.
- CSV and print reports remain permission-protected.

## Operating rhythm

Use 90 days as the default cycle. Complete backup and access-continuity exercises first, then rollback and incident-response drills. Record specific evidence and assign concrete next actions after every partial or failed result.
