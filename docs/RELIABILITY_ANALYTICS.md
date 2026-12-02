# Phase 17 — Reliability Analytics and Capacity Planning

## Purpose

Phase 17 turns the tenant-scoped operational records created in Phases 15 and 16 into planning information. It extends the existing **Monitoring** workspace; it does not create a second operations dashboard.

Authorized principals, school administrators and monitoring auditors can review 30, 90, 180 or 365 days of reliability history. All queries bind the active `organization_id` and require organization-wide `monitoring.view` permission.

## Reliability model

The reliability score is a transparent operational indicator from 0–100:

- 60% recorded service-check availability;
- 25% incident health, including active critical/high incidents, acknowledgement time and resolution time; and
- 15% measured request health, including failure rate and p95 latency against the configured slow-response threshold.

The dashboard also reports recorded uptime, service-check totals, mean time to acknowledge (MTTA) and mean time to resolve (MTTR). It displays **insufficient data** rather than inventing a score when no service checks exist. Recorded uptime reflects HAZA-SMS checks while an authorized dashboard session is active and is not a contractual infrastructure SLA.

## Capacity forecasts

D1 and R2 forecasts use linear regression over the selected period's existing capacity snapshots:

- D1 is the logical byte size represented by the latest school recovery snapshot.
- R2 is the total size of application-tracked school objects, receipts and completed backups.
- The configured monitoring budgets are internal operating budgets, not Cloudflare billing quotas.

Forecasts show observed growth per day, projected warning date, projected budget date, days remaining and a confidence label based on the amount of history. A date is not projected when growth is flat/declining or there is insufficient history.

## Performance intelligence

Detailed request telemetry remains limited to 30 days. Each accepted sample also updates one organization-scoped daily aggregate containing sample count, response-time total and maximum, failed requests and slow requests. This preserves long-term trends without retaining unbounded request-level records.

The dashboard compares the most recent seven days with the preceding seven days, highlights a p95 increase above 20%, ranks recent endpoints by p95 latency and reports the busiest measured UTC hour.

## Recommendations and reports

Recommendations are deterministic rules evaluated inside HAZA-SMS. Private monitoring data is not sent to an external AI service. Priorities cover:

- missing monitoring history or uptime below the 99.5% operating target;
- unresolved critical/high incidents;
- MTTA above 15 minutes or MTTR above four hours;
- failed-request rate above 2% or p95 regression above 20%; and
- a configured operating budget projected within 180 days.

The analytics endpoint provides an authorized CSV download. **Print / Save PDF** uses the browser's print dialog and a dedicated print layout, so the report remains within the signed-in session.

## Retention and protection

- Detailed API performance samples: 30 days.
- Daily performance aggregates: retained for long-term planning and included in organization backups.
- Service checks, incidents and capacity snapshots: existing tenant-scoped operational history.
- API results: private, no-store, bounded to at most 1,000 incidents, 500 capacity points and 5,000 recent detailed performance samples.

Phase 17 regression tests cover forecast calculations, reliability scoring, recommendation priority, tenant isolation, permission checks, reporting and backup inclusion.
