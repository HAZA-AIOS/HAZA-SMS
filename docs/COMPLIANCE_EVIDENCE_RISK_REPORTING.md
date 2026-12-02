# Phase 20 — Automated Compliance Evidence and Executive Risk Reporting

## Status

Implemented in HAZA-SMS v0.20.0.

## Purpose

Phase 20 turns the operational records produced by Phases 15–19 into a tenant-isolated assurance pack and executive risk register. It is an internal governance capability, not a claim that a school has obtained any external certification.

## Automated evidence

Eight default controls collect evidence from existing school-scoped records:

1. Access governance
2. Audit accountability
3. Backup integrity
4. Service reliability
5. Recovery exercises
6. Incident management
7. Data protection controls
8. Executive governance review

Each collection run records its source count, evidence date, freshness deadline and `complete`, `stale` or `missing` status. The dashboard reports completeness without inventing evidence when no source record exists.

## Executive risk reporting

Authorized operators can create and review risks with:

- category and description;
- likelihood and impact from 1–5;
- calculated score from 1–25 and severity band;
- accountable owner;
- treatment plan, due date and lifecycle status;
- trend snapshots and a five-by-five heat map.

The executive report combines evidence completeness, open and high risks, residual risk index, the control register and risk treatments. CSV and print-to-PDF outputs retain the same organization boundary as the dashboard.

## Automation and alerts

The authorized monitoring heartbeat collects due evidence packs. Collection frequency, evidence freshness and the high-risk threshold are configurable. Missing or stale evidence and high risks create daily deduplicated in-app alerts for authorized monitoring operators.

## Security

- All reads and writes require `monitoring.view` or `monitoring.manage`.
- Every query includes the current organization identifier.
- Owners must be active members of the current school.
- Writes require same-origin validation, rate limiting and audit records.
- Phase 20 tables are included in organization recovery snapshots.

## Operational sequence

1. Open **Monitoring** as an authorized school administrator.
2. The Phase 20 control catalogue initializes once and performs its first collection.
3. Review missing or stale evidence without treating it as proof of non-compliance.
4. Assign control owners and add material executive risks.
5. Record treatment actions and review risks until closed.
6. Export or print the executive report for a governance meeting.

## Verification

Release verification covers calculation helpers, migration integrity, tenant-scoped queries, permissions, audit logging, automation, backup coverage, dashboard integration, type checking, production build and the full regression suite.
