import { env } from "cloudflare:workers";

export async function financialPeriodLockResponse(
  organizationId: string,
  campusId: string,
  date: string,
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const lock = await env.DB.prepare(
    "SELECT period_start,period_end FROM financial_period_locks WHERE organization_id=?1 AND campus_id=?2 AND status='locked' AND ?3 BETWEEN period_start AND period_end LIMIT 1",
  )
    .bind(organizationId, campusId, date)
    .first<{ period_start: string; period_end: string }>();
  return lock
    ? Response.json(
        {
          error: `Financial period ${lock.period_start} to ${lock.period_end} is locked. An approver must reopen it before posting dated changes.`,
        },
        { status: 423 },
      )
    : null;
}
