import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin } from "../../../../lib/security";

export const dynamic = "force-dynamic";

const clean = (value: unknown, length = 300) =>
  typeof value === "string" ? value.trim().slice(0, length) : "";

type StaffRow = {
  id: string;
  employee_number: string;
  first_name: string;
  last_name: string | null;
  campus_id: string;
  campus_name: string;
};

type PayrollBlock = StaffRow & {
  payroll_month: string;
  net_salary: number;
};

export async function POST(request: Request) {
  const sameOrigin = requireSameOrigin(request);
  if (sameOrigin) return sameOrigin;
  const auth = await authorize("staff.edit");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to transfer staff." },
      { status: 403 },
    );
  if (!(await enforceRateLimit(auth, "staff.bulk_transfer", 15, 300)))
    return Response.json(
      { error: "Staff transfer limit reached. Please wait and try again." },
      { status: 429 },
    );

  const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    mode = clean(body?.mode, 20),
    destinationCampusId = clean(body?.destinationCampusId),
    effectiveOn = clean(body?.effectiveOn, 10),
    reason = clean(body?.reason),
    notes = clean(body?.notes, 1000),
    staffIds = Array.isArray(body?.staffIds)
      ? [...new Set(body.staffIds.map((value) => clean(value)).filter(Boolean))]
      : [];

  if (!body || !["preview", "commit"].includes(mode))
    return Response.json({ error: "Select a valid transfer action." }, { status: 400 });
  if (
    !destinationCampusId ||
    !/^\d{4}-\d{2}-\d{2}$/.test(effectiveOn) ||
    !reason ||
    staffIds.length < 1 ||
    staffIds.length > 150
  )
    return Response.json(
      {
        error:
          "Select 1–150 staff members, a destination campus, effective date and reason.",
      },
      { status: 400 },
    );

  const destinationDenied = await requireCampusAccess(
    auth,
    destinationCampusId,
    "staff.bulk_transfer.destination",
  );
  if (destinationDenied) return destinationDenied;
  const destination = await env.DB.prepare(
    "SELECT id,name FROM campuses WHERE id=?1 AND organization_id=?2 AND status='active'",
  )
    .bind(destinationCampusId, auth.organizationId)
    .first<{ id: string; name: string }>();
  if (!destination)
    return Response.json({ error: "The destination campus is unavailable." }, { status: 400 });

  const placeholders = staffIds.map((_, index) => `?${index + 2}`).join(",");
  const selected = await env.DB.prepare(
    `SELECT s.id,s.employee_number,s.first_name,s.last_name,s.campus_id,c.name campus_name
     FROM staff s JOIN campuses c ON c.id=s.campus_id
     WHERE s.organization_id=?1 AND s.status='active' AND s.id IN (${placeholders})
     ORDER BY c.name,s.first_name,s.last_name`,
  )
    .bind(auth.organizationId, ...staffIds)
    .all<StaffRow>();
  if (selected.results.length !== staffIds.length)
    return Response.json(
      { error: "One or more selected staff records are unavailable or inactive." },
      { status: 409 },
    );

  for (const sourceCampusId of new Set(selected.results.map((row) => row.campus_id))) {
    const denied = await requireCampusAccess(
      auth,
      sourceCampusId,
      "staff.bulk_transfer.source",
    );
    if (denied) return denied;
  }
  const alreadyThere = selected.results.filter(
    (row) => row.campus_id === destinationCampusId,
  );
  if (alreadyThere.length)
    return Response.json(
      {
        error: `${alreadyThere.length} selected staff member${alreadyThere.length === 1 ? " is" : "s are"} already assigned to ${destination.name}.`,
      },
      { status: 409 },
    );

  const payroll = await env.DB.prepare(
    `SELECT s.id,s.employee_number,s.first_name,s.last_name,s.campus_id,c.name campus_name,
            p.period_month payroll_month,i.net_salary
     FROM payroll_items i
     JOIN payroll_periods p ON p.id=i.payroll_period_id
     JOIN staff s ON s.id=i.staff_id AND s.organization_id=i.organization_id
     JOIN campuses c ON c.id=s.campus_id
     WHERE i.organization_id=?1 AND i.status='draft' AND i.campus_id=s.campus_id
       AND i.staff_id IN (${placeholders})
     ORDER BY p.period_month DESC,s.first_name,s.last_name`,
  )
    .bind(auth.organizationId, ...staffIds)
    .all<PayrollBlock>();
  const blockedIds = new Set(payroll.results.map((row) => row.id));
  const preview = {
    selected: selected.results.length,
    cleared: selected.results.length - blockedIds.size,
    blockedByPayroll: blockedIds.size,
    destinationCampusName: destination.name,
    sourceCampuses: [...new Set(selected.results.map((row) => row.campus_name))],
    blockedStaff: payroll.results.slice(0, 50),
  };
  if (mode === "preview") return Response.json(preview);

  if (blockedIds.size) {
    await env.DB.batch(
      [...blockedIds].map((staffId) =>
        env.DB.prepare(
          `INSERT INTO audit_logs
           (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
           VALUES (?1,?2,?3,'staff.transfer.blocked_payroll','staff',?4,'denied',?5)`,
        ).bind(
          crypto.randomUUID(),
          auth.organizationId,
          auth.userId,
          staffId,
          JSON.stringify({ destinationCampusId, reason: "draft_payroll" }),
        ),
      ),
    );
    return Response.json(
      {
        error: `${blockedIds.size} selected staff member${blockedIds.size === 1 ? " has" : "s have"} unfinished payroll in the current campus. Approve or reject every draft payroll item before transfer.`,
        payrollClearance: preview,
      },
      { status: 409 },
    );
  }

  const ids = staffIds.map(() => "?").join(",");
  const statements = [
    env.DB.prepare(
      `INSERT INTO staff_transfer_events
       (id,organization_id,staff_id,from_campus_id,to_campus_id,effective_on,reason,notes,performed_by)
       SELECT lower(hex(randomblob(16))),s.organization_id,s.id,s.campus_id,?,?,?, ?,?
       FROM staff s WHERE s.organization_id=? AND s.id IN (${ids}) AND s.status='active'`,
    ).bind(
      destinationCampusId,
      effectiveOn,
      reason,
      notes || null,
      auth.userId,
      auth.organizationId,
      ...staffIds,
    ),
    env.DB.prepare(
      `UPDATE staff_salary_assignments SET campus_id=?,updated_at=unixepoch()*1000
       WHERE organization_id=? AND status='active' AND staff_id IN (${ids})`,
    ).bind(destinationCampusId, auth.organizationId, ...staffIds),
    env.DB.prepare(
      `UPDATE teacher_subject_assignments SET status='inactive',updated_at=unixepoch()*1000
       WHERE organization_id=? AND status='active' AND staff_id IN (${ids})`,
    ).bind(auth.organizationId, ...staffIds),
    env.DB.prepare(
      `UPDATE class_teacher_assignments SET status='inactive',updated_at=unixepoch()*1000
       WHERE organization_id=? AND status='active' AND staff_id IN (${ids})`,
    ).bind(auth.organizationId, ...staffIds),
    env.DB.prepare(
      `INSERT OR IGNORE INTO campus_memberships (membership_id,campus_id)
       SELECT DISTINCT om.id,? FROM managed_accounts ma
       JOIN organization_memberships om ON om.user_id=ma.user_id AND om.organization_id=ma.organization_id
       WHERE ma.organization_id=? AND ma.staff_id IN (${ids})`,
    ).bind(destinationCampusId, auth.organizationId, ...staffIds),
    env.DB.prepare(
      `DELETE FROM campus_memberships
       WHERE EXISTS (
         SELECT 1 FROM managed_accounts ma
         JOIN organization_memberships om ON om.user_id=ma.user_id AND om.organization_id=ma.organization_id
         JOIN staff s ON s.id=ma.staff_id AND s.organization_id=ma.organization_id
         WHERE om.id=campus_memberships.membership_id
           AND s.campus_id=campus_memberships.campus_id
           AND ma.organization_id=? AND ma.staff_id IN (${ids})
       )`,
    ).bind(auth.organizationId, ...staffIds),
    env.DB.prepare(
      `UPDATE membership_roles SET campus_id=?
       WHERE campus_id IS NOT NULL AND EXISTS (
         SELECT 1 FROM managed_accounts ma
         JOIN organization_memberships om ON om.user_id=ma.user_id AND om.organization_id=ma.organization_id
         JOIN staff s ON s.id=ma.staff_id AND s.organization_id=ma.organization_id
         WHERE om.id=membership_roles.membership_id
           AND s.campus_id=membership_roles.campus_id
           AND ma.organization_id=? AND ma.staff_id IN (${ids})
       )`,
    ).bind(destinationCampusId, auth.organizationId, ...staffIds),
    env.DB.prepare(
      `INSERT INTO audit_logs
       (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
       SELECT lower(hex(randomblob(16))),s.organization_id,?,?,
              'staff.bulk_transfer','staff',s.id,'success',
              json_object('sourceCampusId',s.campus_id,'destinationCampusId',?,'effectiveOn',?,'reason',?)
       FROM staff s WHERE s.organization_id=? AND s.id IN (${ids}) AND s.status='active'`,
    ).bind(
      destinationCampusId,
      auth.userId,
      destinationCampusId,
      effectiveOn,
      reason,
      auth.organizationId,
      ...staffIds,
    ),
    env.DB.prepare(
      `UPDATE staff SET campus_id=?,updated_at=unixepoch()*1000
       WHERE organization_id=? AND status='active' AND id IN (${ids})`,
    ).bind(destinationCampusId, auth.organizationId, ...staffIds),
  ];

  try {
    await env.DB.batch(statements);
    return Response.json({
      ok: true,
      transferred: selected.results.length,
      destinationCampusName: destination.name,
    });
  } catch {
    return Response.json(
      {
        error:
          "No staff were transferred. The operation could not be completed safely.",
      },
      { status: 409 },
    );
  }
}
