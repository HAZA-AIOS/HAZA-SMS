import { env } from "cloudflare:workers";
import { authorize } from "../../../lib/authorization";
import { requireSameOrigin } from "../../../lib/security";
export const dynamic = "force-dynamic";
async function authorizeSalaryProfileWrite() {
  const auth=await authorize();
  if(!auth || auth.personalStaff || auth.personalStudent || auth.personalParent) return null;
  if(auth.organizationWide) return auth.permissions.has("payroll.configure") ? auth : null;
  return auth.permissions.has("payroll.salary_profiles.manage") && auth.activeCampusId && auth.allowedCampusIds.has(auth.activeCampusId) ? auth : null;
}

const clean = (v: unknown, n = 500) =>
    String(v ?? "")
      .trim()
      .slice(0, n),
  date = /^\d{4}-\d{2}-\d{2}$/,
  month = /^\d{4}-\d{2}$/;
const monthNames = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
function normalizeMonth(value: unknown) {
  const raw = clean(value, 40).toLowerCase();
  if (month.test(raw)) return raw;
  const numeric = raw.match(/^(\d{1,2})[/-](\d{4})$/);
  if (numeric) {
    const number = Number(numeric[1]);
    return number >= 1 && number <= 12
      ? `${numeric[2]}-${String(number).padStart(2, "0")}`
      : "";
  }
  const named = raw.match(/^([a-z]+)\s+(\d{4})$/);
  if (!named) return "";
  const index = monthNames.findIndex((name) =>
    name.startsWith(named[1].slice(0, 3)),
  );
  return index < 0 ? "" : `${named[2]}-${String(index + 1).padStart(2, "0")}`;
}
function normalizeDate(value: unknown) {
  const raw = clean(value, 40);
  if (!raw) return "";
  if (date.test(raw)) return raw;
  const localized = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!localized) return "";
  const day = Number(localized[1]),
    monthNumber = Number(localized[2]),
    year = Number(localized[3]);
  if (day < 1 || day > 31 || monthNumber < 1 || monthNumber > 12) return "";
  const normalized = `${year}-${String(monthNumber).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    parsed = new Date(`${normalized}T00:00:00Z`);
  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === monthNumber - 1 &&
    parsed.getUTCDate() === day
    ? normalized
    : "";
}
export async function GET(request: Request) {
  const auth = await authorize("payroll.view");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const campusId = auth.activeCampusId ?? (auth.organizationWide ? null : auth.campuses[0]?.id ?? "");
  const u = new URL(request.url),
    periodId = u.searchParams.get("periodId") || "",
    salaryStaffId = clean(u.searchParams.get("salaryStaffId"), 80);
  const [components, assignments, periods, items, staff, campuses] =
    await Promise.all([
      env.DB.prepare(
        "SELECT * FROM salary_components WHERE organization_id=?1 ORDER BY is_active DESC,component_type,name",
      )
        .bind(auth.organizationId)
        .all(),
      env.DB.prepare(
        `SELECT a.*,s.employee_number,s.first_name,s.last_name,s.designation,c.name campus_name,coalesce(sum(CASE WHEN sc.component_type='earning' THEN CASE WHEN sc.calculation_type='percentage' THEN a.base_salary*x.value/100 ELSE x.value END ELSE 0 END),0) earnings,coalesce(sum(CASE WHEN sc.component_type='deduction' THEN CASE WHEN sc.calculation_type='percentage' THEN a.base_salary*x.value/100 ELSE x.value END ELSE 0 END),0) deductions,coalesce(sum(CASE WHEN sc.component_type='contribution' THEN CASE WHEN sc.calculation_type='percentage' THEN a.base_salary*x.value/100 ELSE x.value END ELSE 0 END),0) contributions,coalesce(group_concat(x.component_id||':'||x.value,'|'),'') component_values FROM staff_salary_assignments a JOIN staff s ON s.id=a.staff_id JOIN campuses c ON c.id=a.campus_id LEFT JOIN staff_salary_components x ON x.salary_assignment_id=a.id LEFT JOIN salary_components sc ON sc.id=x.component_id WHERE a.organization_id=?1 AND a.status='active' AND (?2 IS NULL OR (a.campus_id=?2 AND s.campus_id=?2)) GROUP BY a.id ORDER BY s.first_name`,
      )
        .bind(auth.organizationId, campusId)
        .all(),
      env.DB.prepare(
        `SELECT p.*,u.display_name approved_by_name,count(i.id) staff_count,coalesce(sum(i.net_salary),0) net_total FROM payroll_periods p LEFT JOIN users u ON u.id=p.approved_by LEFT JOIN payroll_items i ON i.payroll_period_id=p.id AND i.organization_id=p.organization_id AND (?2 IS NULL OR i.campus_id=?2) WHERE p.organization_id=?1 GROUP BY p.id ORDER BY p.period_month DESC LIMIT 24`,
      )
        .bind(auth.organizationId, campusId)
        .all(),
      periodId
        ? env.DB.prepare(
            `SELECT i.*,s.employee_number,s.first_name,s.last_name,s.designation,c.name campus_name,coalesce(json_extract(i.details_json,'$.publication.publishedAt'),0) published_at,coalesce(u.display_name,'') published_by_name FROM payroll_items i JOIN staff s ON s.id=i.staff_id JOIN campuses c ON c.id=i.campus_id LEFT JOIN users u ON u.id=json_extract(i.details_json,'$.publication.publishedBy') WHERE i.organization_id=?1 AND i.payroll_period_id=?2 AND (?3 IS NULL OR i.campus_id=?3) ORDER BY c.name,s.first_name`,
          )
            .bind(auth.organizationId, periodId, campusId)
            .all()
        : Promise.resolve({ results: [] }),
      env.DB.prepare(
        "SELECT id,employee_number,first_name,last_name,father_name,department,designation,campus_id,base_salary FROM staff WHERE organization_id=?1 AND status='active' AND (?2 IS NULL OR campus_id=?2) ORDER BY first_name,last_name",
      )
        .bind(auth.organizationId, campusId)
        .all(),
      env.DB.prepare(
        "SELECT id,name FROM campuses WHERE organization_id=?1 AND status='active' AND (?2 IS NULL OR id=?2) ORDER BY is_main DESC,name",
      )
        .bind(auth.organizationId, campusId)
        .all(),
    ]);
  const selectedStaffFinancial = salaryStaffId
    ? await env.DB.prepare(
        "SELECT base_salary FROM staff WHERE id=?1 AND organization_id=?2 AND status='active' AND (?3 IS NULL OR campus_id=?3)",
      )
        .bind(salaryStaffId, auth.organizationId, campusId)
        .first<{ base_salary: number | null }>()
    : null;
  return Response.json(
    {
      components: components.results,
      assignments: assignments.results,
      periods: periods.results,
      items: items.results,
      staff: staff.results,
      campuses: campuses.results,
      selectedStaffBaseSalary: selectedStaffFinancial?.base_salary ?? null,
      selectedPeriodId: periodId,
      scopedCampusId: campusId,
      canConfigure: auth.permissions.has("payroll.configure"),
      canManageSalaryProfiles: auth.organizationWide ? auth.permissions.has("payroll.configure") : auth.permissions.has("payroll.salary_profiles.manage"),
      canGenerate: auth.permissions.has("payroll.generate"),
      canApprove: auth.permissions.has("payroll.approve"),
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
export async function POST(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const b = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    action = clean(b?.action, 30);
  if (["publish_period", "unpublish_period", "publish_payslip", "unpublish_payslip"].includes(action)) {
    const auth = await authorize("payroll.approve");
    if (!auth) return Response.json({ error: "Permission denied." }, { status: 403 });
    const periodId = clean(b?.periodId, 80), itemId = clean(b?.itemId, 80);
    if (!periodId) return Response.json({ error: "Select a payroll period." }, { status: 400 });
    const period = await env.DB.prepare("SELECT id,status FROM payroll_periods WHERE id=?1 AND organization_id=?2").bind(periodId, auth.organizationId).first<{id:string;status:string}>();
    if (!period) return Response.json({ error: "Payroll period not found." }, { status: 404 });
    const publishing = action.startsWith("publish_");
    if (publishing && period.status !== "approved") return Response.json({ error: "Approve the payroll period before publishing its payslips." }, { status: 409 });
    const target = action.endsWith("_payslip") ? itemId : "";
    const campusId = auth.activeCampusId ?? (auth.organizationWide ? null : auth.campuses[0]?.id ?? "");
    if (target) {
      const item = await env.DB.prepare("SELECT id,campus_id FROM payroll_items WHERE id=?1 AND payroll_period_id=?2 AND organization_id=?3 AND (?4 IS NULL OR campus_id=?4)").bind(target, periodId, auth.organizationId,campusId).first<{id:string;campus_id:string}>();
      if (!item) return Response.json({ error: "Payslip not found in this payroll period." }, { status: 404 });
    }
    const update = target
      ? env.DB.prepare("UPDATE payroll_items SET details_json=CASE WHEN ?1=1 THEN json_set(details_json,'$.publication.publishedAt',?2,'$.publication.publishedBy',?3) ELSE json_remove(details_json,'$.publication') END,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5").bind(publishing ? 1 : 0, Date.now(), auth.userId, target, auth.organizationId)
      : env.DB.prepare("UPDATE payroll_items SET details_json=CASE WHEN ?1=1 THEN json_set(details_json,'$.publication.publishedAt',?2,'$.publication.publishedBy',?3) ELSE json_remove(details_json,'$.publication') END,updated_at=unixepoch()*1000 WHERE payroll_period_id=?4 AND organization_id=?5 AND (?6 IS NULL OR campus_id=?6)").bind(publishing ? 1 : 0, Date.now(), auth.userId, periodId, auth.organizationId,campusId);
    const auditId = crypto.randomUUID();
    await env.DB.batch([update, env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,?6,'success',?7)").bind(auditId, auth.organizationId, auth.userId, `payroll.payslip.${publishing ? "publish" : "unpublish"}`, target ? "payroll_item" : "payroll_period", target || periodId, JSON.stringify({ periodId,campusId }))]);
    return Response.json({ ok: true, published: publishing });
  }
  if (action === "create_component") {
    const auth = await authorize("payroll.configure");
    if (!auth)
      return Response.json({ error: "Permission denied." }, { status: 403 });
    const name = clean(b?.name, 80),
      code = clean(b?.code, 20).toUpperCase(),
      type = clean(b?.componentType, 20),
      calc = clean(b?.calculationType, 20),
      value = Number(b?.defaultValue);
    if (
      !name ||
      !code ||
      !["earning", "deduction"].includes(type) ||
      !["fixed", "percentage"].includes(calc) ||
      !Number.isFinite(value) ||
      value < 0
    )
      return Response.json(
        { error: "Enter a valid salary component." },
        { status: 400 },
      );
    const id = crypto.randomUUID();
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO salary_components (id,organization_id,name,code,component_type,calculation_type,default_value,is_taxable) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
        ).bind(
          id,
          auth.organizationId,
          name,
          code,
          type,
          calc,
          value,
          b?.isTaxable ? 1 : 0,
        ),
        env.DB.prepare(
          "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,'payroll.component.create','salary_component',?4,'success')",
        ).bind(crypto.randomUUID(), auth.organizationId, auth.userId, id),
      ]);
    } catch {
      return Response.json(
        { error: "That salary component code already exists." },
        { status: 409 },
      );
    }
    return Response.json({ ok: true, id });
  }
  if (action === "update_component" || action === "toggle_component") {
    const auth = await authorize("payroll.configure");
    if (!auth)
      return Response.json({ error: "Permission denied." }, { status: 403 });
    const id = clean(b?.id, 80);
    if (action === "toggle_component") {
      const result = await env.DB.prepare(
        "UPDATE salary_components SET is_active=CASE is_active WHEN 1 THEN 0 ELSE 1 END,updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2",
      )
        .bind(id, auth.organizationId)
        .run();
      if (!result.meta.changes)
        return Response.json(
          { error: "Salary component not found." },
          { status: 404 },
        );
      return Response.json({ ok: true });
    }
    const name = clean(b?.name, 80),
      code = clean(b?.code, 20).toUpperCase(),
      type = clean(b?.componentType, 20),
      calc = clean(b?.calculationType, 20),
      value = Number(b?.defaultValue);
    if (
      !id ||
      !name ||
      !code ||
      !["earning", "deduction"].includes(type) ||
      !["fixed", "percentage"].includes(calc) ||
      !Number.isFinite(value) ||
      value < 0
    )
      return Response.json(
        { error: "Enter a valid salary component." },
        { status: 400 },
      );
    try {
      const result = await env.DB.prepare(
        "UPDATE salary_components SET name=?1,code=?2,component_type=?3,calculation_type=?4,default_value=?5,is_taxable=?6,updated_at=unixepoch()*1000 WHERE id=?7 AND organization_id=?8",
      )
        .bind(
          name,
          code,
          type,
          calc,
          value,
          b?.isTaxable ? 1 : 0,
          id,
          auth.organizationId,
        )
        .run();
      if (!result.meta.changes)
        return Response.json(
          { error: "Salary component not found." },
          { status: 404 },
        );
    } catch {
      return Response.json(
        { error: "That salary component code already exists." },
        { status: 409 },
      );
    }
    return Response.json({ ok: true });
  }
  if (action === "assign_salary") {
    const auth = await authorizeSalaryProfileWrite();
    if (!auth)
      return Response.json({ error: "Permission denied." }, { status: 403 });
    const staffId = clean(b?.staffId, 80),
      effective = clean(b?.effectiveFrom, 10),
      method = clean(b?.paymentMethod, 30),
      payBasis = clean(b?.payBasis, 20) || "monthly",
      hoursPerDay = Number(b?.hoursPerDay ?? 8),
      taxExempt = b?.taxExempt ? 1 : 0,
      loanReturnPolicy = b?.loanReturnPolicy ? 1 : 0,
      components = Array.isArray(b?.components)
        ? (b.components as Record<string, unknown>[])
        : [];
    const staff = await env.DB.prepare(
      "SELECT id,campus_id,base_salary FROM staff WHERE id=?1 AND organization_id=?2 AND status='active' AND (?3 IS NULL OR campus_id=?3)",
    )
      .bind(staffId, auth.organizationId, auth.activeCampusId ?? (auth.organizationWide ? null : ""))
      .first<{ id: string; campus_id: string; base_salary: number | null }>();
    const base = payBasis === "hourly" ? Number(b?.baseSalary) : Number(staff?.base_salary);
    if (
      !staff ||
      !Number.isFinite(base) ||
      base <= 0 ||
      !["monthly", "hourly"].includes(payBasis) ||
      !Number.isFinite(hoursPerDay) || hoursPerDay <= 0 || hoursPerDay > 24 ||
      !date.test(effective) ||
      !["bank_transfer", "cash", "cheque"].includes(method)
    )
      return Response.json(
        {
          error:
            payBasis === "monthly" && staff && (!Number.isFinite(base) || base <= 0)
              ? "Enter the basic salary in Staff → Financial Data before assigning payroll."
              : "Choose valid staff, pay basis, rate, and salary details.",
        },
        { status: 400 },
      );
    const id = crypto.randomUUID(),
      statements = [
        env.DB.prepare(
          "UPDATE staff_salary_assignments SET status='superseded',effective_to=date(?1,'-1 day'),updated_at=unixepoch()*1000 WHERE organization_id=?2 AND staff_id=?3 AND campus_id=?4 AND status='active'",
        ).bind(effective, auth.organizationId, staffId, staff.campus_id),
        env.DB.prepare(
          "INSERT INTO staff_salary_assignments (id,organization_id,campus_id,staff_id,base_salary,effective_from,payment_method,notes,created_by,pay_basis,hours_per_day,tax_exempt,loan_return_policy) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)",
        ).bind(
          id,
          auth.organizationId,
          staff.campus_id,
          staffId,
          base,
          effective,
          method,
          clean(b?.notes) || null,
          auth.userId,
          payBasis,
          hoursPerDay,
          taxExempt,
          loanReturnPolicy,
        ),
      ];
    for (const c of components) {
      const componentId = clean(c.componentId, 80),
        value = Number(c.value);
      if (componentId && Number.isFinite(value) && value >= 0)
        statements.push(
          env.DB.prepare(
            "INSERT INTO staff_salary_components (id,organization_id,salary_assignment_id,component_id,value) SELECT ?1,?2,?3,id,?4 FROM salary_components WHERE id=?5 AND organization_id=?2",
          ).bind(
            crypto.randomUUID(),
            auth.organizationId,
            id,
            value,
            componentId,
          ),
        );
    }
    statements.push(
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'payroll.salary.assign','staff_salary_assignment',?5,'success')",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        staff.campus_id,
        auth.userId,
        id,
      ),
    );
    await env.DB.batch(statements);
    return Response.json({ ok: true, id });
  }
  if (action === "update_salary") {
    const auth = await authorizeSalaryProfileWrite();
    if (!auth)
      return Response.json({ error: "Permission denied." }, { status: 403 });
    const assignmentId = clean(b?.assignmentId, 80),
      effective = clean(b?.effectiveFrom, 10),
      method = clean(b?.paymentMethod, 30),
      payBasis = clean(b?.payBasis, 20) || "monthly",
      hoursPerDay = Number(b?.hoursPerDay ?? 8),
      taxExempt = b?.taxExempt ? 1 : 0,
      loanReturnPolicy = b?.loanReturnPolicy ? 1 : 0,
      components = Array.isArray(b?.components)
        ? (b.components as Record<string, unknown>[])
        : [];
    const assignment = await env.DB.prepare(
      "SELECT a.id,a.staff_id,s.campus_id,s.base_salary FROM staff_salary_assignments a JOIN staff s ON s.id=a.staff_id AND s.organization_id=a.organization_id WHERE a.id=?1 AND a.organization_id=?2 AND a.status='active' AND s.status='active' AND (?3 IS NULL OR (a.campus_id=?3 AND s.campus_id=?3))",
    )
      .bind(assignmentId, auth.organizationId, auth.activeCampusId ?? (auth.organizationWide ? null : ""))
      .first<{
        id: string;
        staff_id: string;
        campus_id: string;
        base_salary: number | null;
      }>();
    const base = Number(b?.baseSalary ?? assignment?.base_salary);
    if (
      !assignment ||
      !Number.isFinite(base) ||
      base <= 0 ||
      !["monthly", "hourly"].includes(payBasis) ||
      !Number.isFinite(hoursPerDay) || hoursPerDay <= 0 || hoursPerDay > 24 ||
      !date.test(effective) ||
      !["bank_transfer", "cash", "cheque"].includes(method)
    )
      return Response.json(
        { error: "Choose a valid active salary profile and salary details." },
        { status: 400 },
      );
    const statements = [
      env.DB.prepare(
        "UPDATE staff SET base_salary=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND campus_id=?4 AND status='active' AND ?5='monthly'",
      ).bind(base, assignment.staff_id, auth.organizationId, assignment.campus_id, payBasis),
      env.DB.prepare(
        "UPDATE staff_salary_assignments SET campus_id=?1,base_salary=?2,effective_from=?3,payment_method=?4,notes=?5,pay_basis=?6,hours_per_day=?7,tax_exempt=?8,loan_return_policy=?9,updated_at=unixepoch()*1000 WHERE id=?10 AND organization_id=?11 AND status='active'",
      ).bind(
        assignment.campus_id,
        base,
        effective,
        method,
        clean(b?.notes) || null,
        payBasis,
        hoursPerDay,
        taxExempt,
        loanReturnPolicy,
        assignmentId,
        auth.organizationId,
      ),
      env.DB.prepare(
        "DELETE FROM staff_salary_components WHERE salary_assignment_id=?1 AND organization_id=?2",
      ).bind(assignmentId, auth.organizationId),
    ];
    for (const component of components) {
      const componentId = clean(component.componentId, 80),
        value = Number(component.value);
      if (componentId && Number.isFinite(value) && value >= 0)
        statements.push(
          env.DB.prepare(
            "INSERT INTO staff_salary_components (id,organization_id,salary_assignment_id,component_id,value) SELECT ?1,?2,?3,id,?4 FROM salary_components WHERE id=?5 AND organization_id=?2 AND is_active=1",
          ).bind(
            crypto.randomUUID(),
            auth.organizationId,
            assignmentId,
            value,
            componentId,
          ),
        );
    }
    statements.push(
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'payroll.salary.update','staff_salary_assignment',?5,'success')",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        assignment.campus_id,
        auth.userId,
        assignmentId,
      ),
    );
    await env.DB.batch(statements);
    return Response.json({ ok: true, id: assignmentId });
  }
  if (action === "archive_salary") {
    const auth = await authorizeSalaryProfileWrite();
    if (!auth)
      return Response.json({ error: "Permission denied." }, { status: 403 });
    const assignmentId = clean(b?.assignmentId, 80),
      assignment = await env.DB.prepare(
        "SELECT a.id,a.campus_id FROM staff_salary_assignments a WHERE a.id=?1 AND a.organization_id=?2 AND a.status='active' AND (?3 IS NULL OR (a.campus_id=?3 AND EXISTS(SELECT 1 FROM staff s WHERE s.id=a.staff_id AND s.organization_id=a.organization_id AND s.campus_id=?3)))",
      )
        .bind(assignmentId, auth.organizationId, auth.activeCampusId ?? (auth.organizationWide ? null : ""))
        .first<{ id: string; campus_id: string }>();
    if (!assignment)
      return Response.json(
        { error: "Active salary profile not found." },
        { status: 404 },
      );
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE staff_salary_assignments SET status='inactive',effective_to=date('now'),updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2 AND status='active' AND campus_id=?3",
      ).bind(assignmentId, auth.organizationId, assignment.campus_id),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'payroll.salary.archive','staff_salary_assignment',?5,'success')",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        assignment.campus_id,
        auth.userId,
        assignmentId,
      ),
    ]);
    return Response.json({ ok: true });
  }
  if (action === "create_period") {
    const auth = await authorize("payroll.generate");
    if (!auth)
      return Response.json({ error: "Permission denied." }, { status: 403 });
    const m = normalizeMonth(b?.periodMonth),
      starts = m ? `${m}-01` : normalizeDate(b?.startsOn),
      ends = m
        ? new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0))
            .toISOString()
            .slice(0, 10)
        : normalizeDate(b?.endsOn),
      pay = normalizeDate(b?.payDate);
    if (
      !month.test(m) ||
      !date.test(starts) ||
      !date.test(ends) ||
      starts > ends ||
      (pay && !date.test(pay))
    )
      return Response.json(
        { error: "Enter a valid payroll period." },
        { status: 400 },
      );
    const id = crypto.randomUUID();
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO payroll_periods (id,organization_id,name,period_month,starts_on,ends_on,pay_date,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
        ).bind(
          id,
          auth.organizationId,
          new Date(`${m}-01T00:00:00Z`).toLocaleString("en", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          }),
          m,
          starts,
          ends,
          pay || null,
          auth.userId,
        ),
        env.DB.prepare(
          "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,'payroll.period.create','payroll_period',?4,'success')",
        ).bind(crypto.randomUUID(), auth.organizationId, auth.userId, id),
      ]);
    } catch {
      return Response.json(
        { error: "A payroll period already exists for that month." },
        { status: 409 },
      );
    }
    return Response.json({ ok: true, id });
  }
  if (action === "generate") {
    const auth = await authorize("payroll.generate");
    if (!auth)
      return Response.json({ error: "Permission denied." }, { status: 403 });
    const periodId = clean(b?.periodId, 80),
      campusScope = auth.activeCampusId ?? (auth.organizationWide ? null : auth.campuses[0]?.id ?? ""),
      campusId = campusScope ?? clean(b?.campusId, 80),
      staffId = clean(b?.staffId, 80),
      period = await env.DB.prepare(
        "SELECT * FROM payroll_periods WHERE id=?1 AND organization_id=?2 AND status='draft'",
      )
        .bind(periodId, auth.organizationId)
        .first<Record<string, unknown>>();
    if (campusScope === "") return Response.json({error:"Select an authorized campus."},{status:403});
    if (!period)
      return Response.json(
        { error: "Draft payroll period not found." },
        { status: 404 },
      );
    const salaries = (
      await env.DB.prepare(
        `SELECT a.*,s.employee_number,s.first_name,s.last_name,coalesce(sum(CASE WHEN c.component_type='earning' THEN CASE WHEN c.calculation_type='percentage' THEN a.base_salary*x.value/100 ELSE x.value END ELSE 0 END),0) earnings,coalesce(sum(CASE WHEN c.component_type='deduction' THEN CASE WHEN c.calculation_type='percentage' THEN a.base_salary*x.value/100 ELSE x.value END ELSE 0 END),0) deductions,coalesce(sum(CASE WHEN c.component_type='contribution' THEN CASE WHEN c.calculation_type='percentage' THEN a.base_salary*x.value/100 ELSE x.value END ELSE 0 END),0) contributions FROM staff_salary_assignments a JOIN staff s ON s.id=a.staff_id AND s.status='active' LEFT JOIN staff_salary_components x ON x.salary_assignment_id=a.id LEFT JOIN salary_components c ON c.id=x.component_id WHERE a.organization_id=?1 AND a.status='active' AND a.effective_from<=?2 AND (?3='' OR a.campus_id=?3) AND (?4='' OR a.staff_id=?4) GROUP BY a.id`,
      )
        .bind(auth.organizationId, period.ends_on, campusId, staffId)
        .all<Record<string, unknown>>()
    ).results;
    const statements = [];
    for (const a of salaries) {
      const attendance = await env.DB.prepare(
          "SELECT count(*) record_count,sum(CASE WHEN status IN ('present','late') THEN 1 ELSE 0 END) attended_count,sum(CASE WHEN status IN ('present','late') AND worked_minutes IS NULL THEN 1 ELSE 0 END) incomplete_count,coalesce(sum(CASE WHEN status IN ('present','late') THEN worked_minutes ELSE 0 END),0) worked_minutes,sum(CASE WHEN status='absent' THEN 1 ELSE 0 END) absent_days FROM staff_attendance WHERE organization_id=?1 AND staff_id=?2 AND attendance_date BETWEEN ?3 AND ?4",
        )
          .bind(
            auth.organizationId,
            a.staff_id,
            period.starts_on,
            period.ends_on,
          )
          .first<{ record_count: number; attended_count: number; incomplete_count: number; worked_minutes: number; absent_days: number }>(),
        payBasis = String(a.pay_basis || "monthly"),
        rate = Number(a.base_salary),
        workedMinutes = Number(attendance?.worked_minutes || 0);
      if (payBasis === "hourly" && (!Number(attendance?.record_count) || Number(attendance?.incomplete_count)))
        return Response.json({ error: `Complete attendance records for ${String(a.first_name || "staff")} ${String(a.last_name || "")} (${String(a.employee_number || a.staff_id)}) before generating hourly payroll. Each attended day needs both check-in and check-out.` }, { status: 400 });
      const attendanceHours = workedMinutes / 60,
        base = payBasis === "hourly" ? Number((rate * attendanceHours).toFixed(2)) : rate,
        absence = payBasis === "hourly" ? 0 : Number(((base / 30) * (attendance?.absent_days ?? 0)).toFixed(2)),
        earnings = Number(a.earnings),
        deductions = Number(a.deductions),
        net = Number((base + earnings - deductions - absence).toFixed(2));
      statements.push(
        env.DB.prepare(
          "INSERT INTO payroll_items (id,organization_id,payroll_period_id,campus_id,staff_id,salary_assignment_id,base_salary,earnings,deductions,absence_deduction,net_salary,details_json) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12) ON CONFLICT(organization_id,payroll_period_id,staff_id) DO UPDATE SET base_salary=excluded.base_salary,earnings=excluded.earnings,deductions=excluded.deductions,absence_deduction=excluded.absence_deduction,net_salary=excluded.net_salary,details_json=excluded.details_json,updated_at=unixepoch()*1000",
        ).bind(
          crypto.randomUUID(),
          auth.organizationId,
          periodId,
          a.campus_id,
          a.staff_id,
          a.id,
          base,
          earnings,
          deductions,
          absence,
          net,
          JSON.stringify({ payBasis, rate, hoursPerDay: Number(a.hours_per_day || 8), workedMinutes, attendanceHours, absentDays: attendance?.absent_days ?? 0, taxExempt: Number(a.tax_exempt) === 1, loanReturnPolicy: Number(a.loan_return_policy) === 1, contributions: Number(a.contributions || 0) }),
        ),
      );
    }
    statements.push(
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'payroll.generate','payroll_period',?4,'success',?5)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        auth.userId,
        periodId,
        JSON.stringify({ staffCount: salaries.length }),
      ),
    );
    await env.DB.batch(statements);
    return Response.json({ ok: true, count: salaries.length });
  }
  if (action === "update_payslip" || action === "delete_payslip") {
    const auth = await authorize("payroll.configure");
    if (!auth) return Response.json({ error: "Permission denied." }, { status: 403 });
    const id = clean(b?.id, 80), item = await env.DB.prepare(`SELECT i.*,p.status period_status,(SELECT count(*) FROM payroll_payments x WHERE x.payroll_item_id=i.id AND x.organization_id=i.organization_id) payment_count FROM payroll_items i JOIN payroll_periods p ON p.id=i.payroll_period_id WHERE i.id=?1 AND i.organization_id=?2`).bind(id, auth.organizationId).first<Record<string, unknown>>();
    if (!item) return Response.json({ error: "Payslip not found." }, { status: 404 });
    if (item.period_status !== "draft") return Response.json({ error: "Only draft payroll payslips can be edited or deleted. Reopen the payroll period first if it is approved." }, { status: 409 });
    if (Number(item.payment_count) > 0) return Response.json({ error: "A payslip with recorded payments cannot be edited or deleted. Correct or delete its payments first." }, { status: 409 });
    if (action === "delete_payslip") {
      await env.DB.batch([env.DB.prepare("DELETE FROM payroll_items WHERE id=?1 AND organization_id=?2").bind(id, auth.organizationId), env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'payroll.payslip.delete','payroll_item',?5,'success')").bind(crypto.randomUUID(),auth.organizationId,item.campus_id,auth.userId,id)]);
      return Response.json({ ok: true });
    }
    const base=Number(b?.baseSalary), earnings=Number(b?.earnings), deductions=Number(b?.deductions), absence=Number(b?.absenceDeduction), values=[base,earnings,deductions,absence];
    if(values.some((v)=>!Number.isFinite(v)||v<0)) return Response.json({error:"Enter valid non-negative payslip amounts."},{status:400});
    const net=Number((base+earnings-deductions-absence).toFixed(2)); if(net<0)return Response.json({error:"Payslip net salary cannot be negative."},{status:400});
    await env.DB.batch([env.DB.prepare("UPDATE payroll_items SET base_salary=?1,earnings=?2,deductions=?3,absence_deduction=?4,net_salary=?5,updated_at=unixepoch()*1000 WHERE id=?6 AND organization_id=?7").bind(base,earnings,deductions,absence,net,id,auth.organizationId),env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'payroll.payslip.update','payroll_item',?5,'success')").bind(crypto.randomUUID(),auth.organizationId,item.campus_id,auth.userId,id)]);
    return Response.json({ok:true,netSalary:net});
  }
  return Response.json(
    { error: "Select a valid payroll action." },
    { status: 400 },
  );
}
export async function PATCH(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const auth = await authorize("payroll.approve");
  if (!auth)
    return Response.json({ error: "Permission denied." }, { status: 403 });
  const b = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    id = clean(b?.id, 80),
    decision = clean(b?.decision, 20);
  if (!["approved", "reopened"].includes(decision))
    return Response.json(
      { error: "Choose approve or reopen." },
      { status: 400 },
    );
  if (decision === "approved") {
    const generated = await env.DB.prepare(
      "SELECT count(*) count FROM payroll_items WHERE payroll_period_id=?1 AND organization_id=?2",
    )
      .bind(id, auth.organizationId)
      .first<{ count: number }>();
    if (!generated?.count)
      return Response.json(
        {
          error:
            "Generate payroll for at least one staff member before approval.",
        },
        { status: 409 },
      );
  }
  const status = decision === "approved" ? "approved" : "draft";
  const result = await env.DB.prepare(
    "UPDATE payroll_periods SET status=?1,approved_by=?2,approved_at=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5 AND status!=?1",
  )
    .bind(
      status,
      decision === "approved" ? auth.userId : null,
      decision === "approved" ? Date.now() : null,
      id,
      auth.organizationId,
    )
    .run();
  if (!result.meta.changes)
    return Response.json(
      { error: "Payroll period was not found or is already in that state." },
      { status: 409 },
    );
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE payroll_items SET status=?1,updated_at=unixepoch()*1000 WHERE payroll_period_id=?2 AND organization_id=?3",
    ).bind(status, id, auth.organizationId),
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'payroll_period',?5,'success')",
    ).bind(
      crypto.randomUUID(),
      auth.organizationId,
      auth.userId,
      `payroll.${decision}`,
      id,
    ),
  ]);
  return Response.json({ ok: true, status });
}
