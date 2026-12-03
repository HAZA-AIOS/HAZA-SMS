import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import {
  enforceRateLimit,
  requireSameOrigin,
  safeMetadata,
} from "../../../../lib/security";

export const dynamic = "force-dynamic";

const clean = (value: unknown, length = 160) =>
  typeof value === "string" ? value.trim().slice(0, length) : "";
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const paymentMethods = ["cash", "bank", "card", "online", "cheque"];

function addMonths(value: string, count: number) {
  const source = new Date(`${value}T00:00:00Z`);
  const day = source.getUTCDate();
  const target = new Date(
    Date.UTC(source.getUTCFullYear(), source.getUTCMonth() + count, 1),
  );
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

export async function GET() {
  const auth = await authorize("fees.view");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to view fee support records." },
      { status: 403 },
    );
  const campusId = auth.activeCampusId ?? null;
  if (!campusId && !auth.organizationWide)
    return Response.json({ error: "Select an active campus." }, { status: 400 });
  const denied = campusId && await requireCampusAccess(auth, campusId, "fees.view");
  if (denied) return denied;

  const [concessions, plans, installments, credits, balances, students, invoices, categories, years, accounts] =
    await Promise.all([
      env.DB.prepare(
        `SELECT c.*,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,s.admission_number,
        fc.name category_name,y.name academic_year_name,requester.display_name requested_by_name,decider.display_name decided_by_name
        FROM fee_concessions c JOIN students s ON s.id=c.student_id
        JOIN academic_years y ON y.id=c.academic_year_id
        LEFT JOIN fee_categories fc ON fc.id=c.fee_category_id
        LEFT JOIN users requester ON requester.id=c.requested_by
        LEFT JOIN users decider ON decider.id=c.decided_by
        WHERE c.organization_id=?1 AND (?2 IS NULL OR c.campus_id=?2)
        ORDER BY CASE c.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,c.created_at DESC`,
      )
        .bind(auth.organizationId, campusId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT p.*,i.invoice_number,i.paid_amount,i.balance_amount,i.total_amount,
        trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,s.admission_number
        FROM fee_installment_plans p JOIN fee_invoices i ON i.id=p.invoice_id
        JOIN students s ON s.id=p.student_id
        WHERE p.organization_id=?1 AND (?2 IS NULL OR p.campus_id=?2) ORDER BY p.created_at DESC`,
      )
        .bind(auth.organizationId, campusId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT x.* FROM fee_installments x JOIN fee_installment_plans p ON p.id=x.plan_id
        WHERE x.organization_id=?1 AND (?2 IS NULL OR p.campus_id=?2) ORDER BY x.plan_id,x.sequence_number`,
      )
        .bind(auth.organizationId, campusId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT t.*,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,s.admission_number,
        i.invoice_number,a.name financial_account_name,creator.display_name created_by_name
        FROM student_fee_credit_transactions t JOIN students s ON s.id=t.student_id
        LEFT JOIN fee_invoices i ON i.id=t.invoice_id LEFT JOIN financial_accounts a ON a.id=t.financial_account_id
        LEFT JOIN users creator ON creator.id=t.created_by
        WHERE t.organization_id=?1 AND (?2 IS NULL OR t.campus_id=?2) ORDER BY t.transaction_date DESC,t.created_at DESC LIMIT 500`,
      )
        .bind(auth.organizationId, campusId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT student_id,sum(amount) balance FROM student_fee_credit_transactions
        WHERE organization_id=?1 AND (?2 IS NULL OR campus_id=?2) AND status='posted' GROUP BY student_id`,
      )
        .bind(auth.organizationId, campusId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT DISTINCT s.id,s.admission_number,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,
        e.academic_year_id,CASE WHEN g.name IS NULL OR g.name='' THEN coalesce(cl.name,'Unassigned') ELSE g.name||' — '||coalesce(cl.name,'Unassigned') END||CASE WHEN se.name IS NULL OR se.name='' THEN '' ELSE ' — '||se.name END placement
        FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND (?2 IS NULL OR e.campus_id=?2) AND e.status='active'
        LEFT JOIN classes cl ON cl.id=e.class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id LEFT JOIN sections se ON se.id=e.section_id
        WHERE s.organization_id=?1 AND s.enrollment_status='active' ORDER BY s.first_name,s.last_name`,
      )
        .bind(auth.organizationId, campusId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT i.id,i.student_id,i.invoice_number,i.billing_month,i.total_amount,i.paid_amount,i.balance_amount,i.status,
        trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,s.admission_number
        FROM fee_invoices i JOIN students s ON s.id=i.student_id
        WHERE i.organization_id=?1 AND (?2 IS NULL OR i.campus_id=?2) AND i.status IN ('unpaid','partial') AND i.balance_amount>0
        ORDER BY i.due_on,i.created_at`,
      )
        .bind(auth.organizationId, campusId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        "SELECT id,name,frequency,status FROM fee_categories WHERE organization_id=?1 AND status='active' ORDER BY name",
      )
        .bind(auth.organizationId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        "SELECT id,name,starts_on,ends_on,is_current FROM academic_years WHERE organization_id=?1 AND status!='archived' ORDER BY is_current DESC,starts_on DESC",
      )
        .bind(auth.organizationId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        "SELECT id,name,account_type FROM financial_accounts WHERE organization_id=?1 AND (?2 IS NULL OR campus_id=?2 OR (campus_id IS NULL AND EXISTS(SELECT 1 FROM campuses main WHERE main.organization_id=?1 AND main.id=?2 AND main.is_main=1))) AND status='active' ORDER BY account_type,name",
      )
        .bind(auth.organizationId, campusId)
        .all<Record<string, unknown>>(),
    ]);

  const installmentRows = installments.results;
  const enrichedPlans = plans.results.map((plan) => {
    let remainingPaid = Number(plan.paid_amount || 0);
    const schedule = installmentRows
      .filter((row) => row.plan_id === plan.id)
      .map((row) => {
        const amount = Number(row.amount || 0);
        const applied = Math.min(amount, Math.max(0, remainingPaid));
        remainingPaid -= applied;
        return {
          ...row,
          paid_amount: applied,
          balance_amount: amount - applied,
          payment_status: applied >= amount ? "paid" : applied > 0 ? "partial" : "pending",
        };
      });
    return { ...plan, schedule };
  });
  const canViewFinancial = auth.permissions.has("fees.financial");
  const protect = (rows: Record<string, unknown>[]) =>
    canViewFinancial
      ? rows
      : rows.map((row) => {
          const copy = { ...row };
          for (const key of ["value", "amount", "balance", "original_amount", "paid_amount", "balance_amount", "total_amount"])
            if (key in copy) copy[key] = null;
          return copy;
        });
  return Response.json(
    {
      campusId,
      concessions: protect(concessions.results),
      plans: canViewFinancial ? enrichedPlans : protect(enrichedPlans),
      credits: protect(credits.results),
      creditBalances: protect(balances.results),
      students: students.results,
      invoices: protect(invoices.results),
      categories: categories.results,
      academicYears: years.results,
      financialAccounts: accounts.results,
      canManage: Boolean(campusId) && auth.permissions.has("fees.manage"),
      canInvoice: Boolean(campusId) && auth.permissions.has("fees.invoice"),
      canCollect: Boolean(campusId) && auth.permissions.has("fees.collect"),
      canImportOpeningCredit: Boolean(campusId) && auth.organizationWide && auth.permissions.has("settings.edit") && auth.permissions.has("finance.accounts") && auth.permissions.has("fees.collect"),
      canApprove: Boolean(campusId) && auth.permissions.has("finance.approve"),
      canViewFinancial,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}

export async function POST(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const auth = await authorize();
  if (!auth)
    return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!(await enforceRateLimit(auth, "fees.enhancements", 80, 300)))
    return Response.json({ error: "Too many fee changes. Try again later." }, { status: 429 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = clean(body?.action, 40);
  const campusId = clean(body?.campusId);
  const permission = ["approve_concession", "reject_concession"].includes(action)
    ? "finance.approve"
    : action === "create_installment_plan" || action === "cancel_installment_plan"
      ? "fees.invoice"
      : ["deposit_credit", "apply_credit", "reverse_credit", "import_opening_credit"].includes(action)
        ? "fees.collect"
        : "fees.manage";
  if (!auth.permissions.has(permission))
    return Response.json({ error: "You do not have permission for this action." }, { status: 403 });
  if (auth.activeCampusId && campusId !== auth.activeCampusId) return Response.json({error:"Choose the selected campus."},{status:403});
  const denied = await requireCampusAccess(auth, campusId, permission);
  if (denied) return denied;

  if (action === "create_concession" || action === "update_concession") {
    const id = action === "update_concession" ? clean(body?.id) : crypto.randomUUID();
    const studentId = clean(body?.studentId),
      academicYearId = clean(body?.academicYearId),
      categoryId = clean(body?.categoryId) || null,
      name = clean(body?.name),
      concessionType = clean(body?.concessionType, 20),
      value = Math.round(Number(body?.value) || 0),
      startsOn = clean(body?.startsOn, 10),
      endsOn = clean(body?.endsOn, 10) || null,
      reason = clean(body?.reason, 500);
    if (!studentId || !academicYearId || !name || !reason || !isoDate.test(startsOn) || (endsOn && !isoDate.test(endsOn)) || (endsOn && endsOn < startsOn) || !["fixed", "percentage"].includes(concessionType) || value < 1 || (concessionType === "percentage" && value > 100))
      return Response.json({ error: "Complete the concession details with a valid value and date range." }, { status: 400 });
    const [student, year, category, existing] = await Promise.all([
      env.DB.prepare("SELECT s.id FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND e.campus_id=?3 AND e.status='active' WHERE s.id=?1 AND s.organization_id=?2 AND e.academic_year_id=?4").bind(studentId, auth.organizationId, campusId, academicYearId).first(),
      env.DB.prepare("SELECT id FROM academic_years WHERE id=?1 AND organization_id=?2").bind(academicYearId, auth.organizationId).first(),
      categoryId ? env.DB.prepare("SELECT id FROM fee_categories WHERE id=?1 AND organization_id=?2 AND status='active'").bind(categoryId, auth.organizationId).first() : Promise.resolve({ id: null }),
      action === "update_concession" ? env.DB.prepare("SELECT id,status FROM fee_concessions WHERE id=?1 AND organization_id=?2 AND campus_id=?3").bind(id, auth.organizationId, campusId).first<{ id: string; status: string }>() : Promise.resolve(null),
    ]);
    if (!student || !year || (categoryId && !category) || (action === "update_concession" && !existing))
      return Response.json({ error: "The selected student, year, category or concession is invalid for this campus." }, { status: 400 });
    const canApprove = auth.permissions.has("finance.approve");
    const status = action === "update_concession" && existing?.status === "approved" && canApprove ? "approved" : "pending";
    await env.DB.batch([
      action === "create_concession"
        ? env.DB.prepare("INSERT INTO fee_concessions (id,organization_id,campus_id,academic_year_id,student_id,fee_category_id,name,concession_type,value,starts_on,ends_on,reason,requested_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)").bind(id, auth.organizationId, campusId, academicYearId, studentId, categoryId, name, concessionType, value, startsOn, endsOn, reason, auth.userId)
        : env.DB.prepare("UPDATE fee_concessions SET academic_year_id=?1,student_id=?2,fee_category_id=?3,name=?4,concession_type=?5,value=?6,starts_on=?7,ends_on=?8,reason=?9,status=?10,decided_by=CASE WHEN ?10='pending' THEN NULL ELSE decided_by END,decided_at=CASE WHEN ?10='pending' THEN NULL ELSE decided_at END,decision_notes=CASE WHEN ?10='pending' THEN NULL ELSE decision_notes END,updated_at=unixepoch()*1000 WHERE id=?11 AND organization_id=?12 AND campus_id=?13").bind(academicYearId, studentId, categoryId, name, concessionType, value, startsOn, endsOn, reason, status, id, auth.organizationId, campusId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,'fee_concession',?6,'success',?7)").bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, action === "create_concession" ? "fee.concession.create" : "fee.concession.update", id, safeMetadata({ studentId, concessionType, value, status })),
    ]);
    return Response.json({ ok: true, id, message: status === "pending" ? "Concession saved and sent for approval." : "Approved concession updated." });
  }

  if (action === "approve_concession" || action === "reject_concession") {
    const id = clean(body?.id), decisionNotes = clean(body?.decisionNotes, 500) || null;
    const record = await env.DB.prepare("SELECT id,status FROM fee_concessions WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='pending'").bind(id, auth.organizationId, campusId).first();
    if (!record) return Response.json({ error: "Pending concession not found." }, { status: 404 });
    const status = action === "approve_concession" ? "approved" : "rejected";
    await env.DB.batch([
      env.DB.prepare("UPDATE fee_concessions SET status=?1,decided_by=?2,decided_at=unixepoch()*1000,decision_notes=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5 AND campus_id=?6").bind(status, auth.userId, decisionNotes, id, auth.organizationId, campusId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,'fee_concession',?6,'success',?7)").bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, `fee.concession.${status}`, id, safeMetadata({ decisionNotes })),
    ]);
    return Response.json({ ok: true, message: `Concession ${status}.` });
  }

  if (action === "archive_concession") {
    const id = clean(body?.id);
    const record = await env.DB.prepare("SELECT id,status FROM fee_concessions WHERE id=?1 AND organization_id=?2 AND campus_id=?3").bind(id, auth.organizationId, campusId).first<{ id: string; status: string }>();
    if (!record) return Response.json({ error: "Concession not found." }, { status: 404 });
    const status = record.status === "approved" ? "inactive" : "archived";
    await env.DB.batch([
      env.DB.prepare("UPDATE fee_concessions SET status=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND campus_id=?4").bind(status, id, auth.organizationId, campusId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'fee.concession.archive','fee_concession',?5,'success')").bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, id),
    ]);
    return Response.json({ ok: true, message: status === "inactive" ? "Concession deactivated; previous voucher discounts remain unchanged." : "Concession archived." });
  }

  if (action === "create_installment_plan") {
    const invoiceId = clean(body?.invoiceId), firstDueOn = clean(body?.firstDueOn, 10), notes = clean(body?.notes, 500) || null;
    const installmentCount = Math.round(Number(body?.installmentCount) || 0);
    if (!invoiceId || !isoDate.test(firstDueOn) || installmentCount < 2 || installmentCount > 12)
      return Response.json({ error: "Select an invoice, 2–12 installments and a valid first due date." }, { status: 400 });
    const invoice = await env.DB.prepare("SELECT id,student_id,balance_amount FROM fee_invoices WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status IN ('unpaid','partial') AND balance_amount>0").bind(invoiceId, auth.organizationId, campusId).first<{ id: string; student_id: string; balance_amount: number }>();
    if (!invoice) return Response.json({ error: "Outstanding invoice not found in this campus." }, { status: 404 });
    const planId = crypto.randomUUID(), planNumber = `INS-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 5).toUpperCase()}`;
    const base = Math.floor(invoice.balance_amount / installmentCount), remainder = invoice.balance_amount - base * installmentCount;
    const statements = [
      env.DB.prepare("INSERT INTO fee_installment_plans (id,organization_id,campus_id,invoice_id,student_id,plan_number,original_amount,installment_count,notes,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)").bind(planId, auth.organizationId, campusId, invoiceId, invoice.student_id, planNumber, invoice.balance_amount, installmentCount, notes, auth.userId),
      ...Array.from({ length: installmentCount }, (_, index) => env.DB.prepare("INSERT INTO fee_installments (id,organization_id,plan_id,sequence_number,due_on,amount) VALUES (?1,?2,?3,?4,?5,?6)").bind(crypto.randomUUID(), auth.organizationId, planId, index + 1, addMonths(firstDueOn, index), base + (index === installmentCount - 1 ? remainder : 0))),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.installment.create','fee_installment_plan',?5,'success',?6)").bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, planId, safeMetadata({ invoiceId, installmentCount, amount: invoice.balance_amount })),
    ];
    try { await env.DB.batch(statements); } catch { return Response.json({ error: "This invoice already has an installment plan." }, { status: 409 }); }
    return Response.json({ ok: true, id: planId, message: `${installmentCount}-part installment plan created.` });
  }

  if (action === "cancel_installment_plan") {
    const id = clean(body?.id);
    const plan = await env.DB.prepare("SELECT p.id,i.paid_amount FROM fee_installment_plans p JOIN fee_invoices i ON i.id=p.invoice_id WHERE p.id=?1 AND p.organization_id=?2 AND p.campus_id=?3 AND p.status='active'").bind(id, auth.organizationId, campusId).first<{ id: string; paid_amount: number }>();
    if (!plan) return Response.json({ error: "Active installment plan not found." }, { status: 404 });
    await env.DB.batch([
      env.DB.prepare("UPDATE fee_installment_plans SET status='cancelled',updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2 AND campus_id=?3").bind(id, auth.organizationId, campusId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.installment.cancel','fee_installment_plan',?5,'success',?6)").bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, id, safeMetadata({ paidAmountAtCancellation: plan.paid_amount })),
    ]);
    return Response.json({ ok: true, message: "Installment schedule cancelled. The invoice and payments remain unchanged." });
  }

  if (action === "import_opening_credit") {
    if (!auth.organizationWide || !auth.permissions.has("settings.edit") || !auth.permissions.has("finance.accounts") || (auth.activeCampusId && auth.activeCampusId !== campusId))
      return Response.json({error:"Switch to the correct campus and use a finance administrator account."},{status:403});
    const studentId = clean(body?.studentId), reference = clean(body?.referenceNumber, 70).toUpperCase(), amount = Number(body?.amount);
    const date = clean(body?.transactionDate, 10);
    const parsed = isoDate.test(date) ? new Date(date + "T00:00:00Z") : null;
    if (!studentId || !/^[A-Z0-9][A-Z0-9-]{2,69}$/.test(reference) || !Number.isSafeInteger(amount) || amount <= 0 || !parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10) !== date || date > new Date().toISOString().slice(0,10))
      return Response.json({error:"Enter a student, positive whole PKR amount, valid cutoff date and unique legacy reference."},{status:400});
    const source = "OPENING-" + reference;
    const student = await env.DB.prepare("SELECT s.id FROM students s WHERE s.id=?1 AND s.organization_id=?2 AND EXISTS(SELECT 1 FROM enrollments e WHERE e.student_id=s.id AND e.organization_id=?2 AND e.campus_id=?3 AND e.status='active')").bind(studentId,auth.organizationId,campusId).first();
    if (!student) return Response.json({error:"Select an active student from this campus."},{status:404});
    const id = "opening-credit:" + auth.organizationId + ":" + campusId + ":" + studentId + ":" + reference;
    const notes = clean(body?.notes,300);
    const result = await env.DB.batch([
      env.DB.prepare(`INSERT OR IGNORE INTO student_fee_credit_transactions(id,organization_id,campus_id,student_id,transaction_type,amount,transaction_date,reference_number,notes,created_by)
        SELECT ?1,?2,?3,?4,'deposit',?5,?6,?7,?8,?9
        WHERE (SELECT coalesce(sum(amount),0) FROM student_fee_credit_transactions WHERE organization_id=?2 AND campus_id=?3 AND student_id=?4 AND status='posted')=0`)
        .bind(id,auth.organizationId,campusId,studentId,amount,date,source,"Historical opening credit; no new cash. "+notes,auth.userId),
      env.DB.prepare(`INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
        SELECT ?1,?2,?3,?4,'fee.credit.opening','student_fee_credit',?5,'success',?6 WHERE changes()=1`)
        .bind(crypto.randomUUID(),auth.organizationId,campusId,auth.userId,id,safeMetadata({studentId,amount,date,source})),
    ]);
    if (result[0]?.meta.changes !== 1) return Response.json({error:"A credit already exists or this legacy reference was already recorded. Check the balance before proceeding."},{status:409});
    return Response.json({ok:true,id,message:"Historical opening fee credit recorded without a cash receipt."});
  }

  if (action === "deposit_credit") {
    const studentId = clean(body?.studentId), accountId = clean(body?.financialAccountId), date = clean(body?.transactionDate, 10), method = clean(body?.paymentMethod, 20), reference = clean(body?.referenceNumber, 80) || null, notes = clean(body?.notes, 500) || null;
    const amount = Math.round(Number(body?.amount) || 0);
    if (!studentId || !accountId || amount < 1 || !isoDate.test(date) || !paymentMethods.includes(method))
      return Response.json({ error: "Enter a student, amount, date, payment method and deposit account." }, { status: 400 });
    const [student, account] = await Promise.all([
      env.DB.prepare("SELECT s.id FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND e.campus_id=?3 AND e.status='active' WHERE s.id=?1 AND s.organization_id=?2").bind(studentId, auth.organizationId, campusId).first(),
      env.DB.prepare("SELECT id FROM financial_accounts WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND status='active'").bind(accountId, auth.organizationId, campusId).first(),
    ]);
    if (!student || !account) return Response.json({ error: "Student or financial account is invalid for this campus." }, { status: 400 });
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO student_fee_credit_transactions (id,organization_id,campus_id,student_id,financial_account_id,transaction_type,amount,transaction_date,payment_method,reference_number,notes,created_by) VALUES (?1,?2,?3,?4,?5,'deposit',?6,?7,?8,?9,?10,?11)").bind(id, auth.organizationId, campusId, studentId, accountId, amount, date, method, reference, notes, auth.userId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.credit.deposit','student_fee_credit',?5,'success',?6)").bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, id, safeMetadata({ studentId, amount, date, accountId })),
    ]);
    return Response.json({ ok: true, id, message: "Advance fee credit deposited." });
  }

  if (action === "apply_credit") {
    const invoiceId = clean(body?.invoiceId), date = clean(body?.transactionDate, 10), notes = clean(body?.notes, 500) || null;
    const requested = Math.round(Number(body?.amount) || 0);
    if (!invoiceId || requested < 1 || !isoDate.test(date)) return Response.json({ error: "Select an invoice, amount and application date." }, { status: 400 });
    const invoice = await env.DB.prepare("SELECT id,student_id,balance_amount FROM fee_invoices WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status IN ('unpaid','partial') AND balance_amount>0").bind(invoiceId, auth.organizationId, campusId).first<{ id: string; student_id: string; balance_amount: number }>();
    if (!invoice) return Response.json({ error: "Outstanding invoice not found." }, { status: 404 });
    const balanceRow = await env.DB.prepare("SELECT coalesce(sum(amount),0) balance FROM student_fee_credit_transactions WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND status='posted'").bind(auth.organizationId, campusId, invoice.student_id).first<{ balance: number }>();
    const available = Number(balanceRow?.balance || 0);
    if (requested > available || requested > invoice.balance_amount) return Response.json({ error: `Credit application cannot exceed the available credit or invoice balance.` }, { status: 400 });
    const id = crypto.randomUUID(), newBalance = invoice.balance_amount - requested, status = newBalance === 0 ? "paid" : "partial";
    await env.DB.batch([
      env.DB.prepare("INSERT INTO student_fee_credit_transactions (id,organization_id,campus_id,student_id,invoice_id,transaction_type,amount,transaction_date,notes,created_by) VALUES (?1,?2,?3,?4,?5,'application',?6,?7,?8,?9)").bind(id, auth.organizationId, campusId, invoice.student_id, invoiceId, -requested, date, notes, auth.userId),
      env.DB.prepare("UPDATE fee_invoices SET paid_amount=paid_amount+?1,balance_amount=?2,status=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5 AND campus_id=?6").bind(requested, newBalance, status, invoiceId, auth.organizationId, campusId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.credit.apply','student_fee_credit',?5,'success',?6)").bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, id, safeMetadata({ invoiceId, amount: requested, availableBefore: available })),
    ]);
    return Response.json({ ok: true, id, message: "Advance credit applied to the voucher." });
  }

  if (action === "reverse_credit") {
    const id = clean(body?.id), date = clean(body?.transactionDate, 10), notes = clean(body?.notes, 500) || null;
    if (!id || !isoDate.test(date)) return Response.json({ error: "Choose a valid reversal date." }, { status: 400 });
    const original = await env.DB.prepare("SELECT * FROM student_fee_credit_transactions WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='posted' AND transaction_type IN ('deposit','application')").bind(id, auth.organizationId, campusId).first<Record<string, unknown>>();
    if (!original) return Response.json({ error: "Posted credit transaction not found or already reversed." }, { status: 404 });
    const balanceRow = await env.DB.prepare("SELECT coalesce(sum(amount),0) balance FROM student_fee_credit_transactions WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND status='posted'").bind(auth.organizationId, campusId, original.student_id).first<{ balance: number }>();
    if (original.transaction_type === "deposit" && Number(balanceRow?.balance || 0) < Number(original.amount)) return Response.json({ error: "This deposit has already been used. Reverse the related credit application first." }, { status: 409 });
    const reversalId = crypto.randomUUID(), reversalAmount = -Number(original.amount), reversalType = original.transaction_type === "deposit" ? "deposit_reversal" : "application_reversal";
    const statements = [
      env.DB.prepare("UPDATE student_fee_credit_transactions SET status='reversed' WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='posted'").bind(id, auth.organizationId, campusId),
      env.DB.prepare("INSERT INTO student_fee_credit_transactions (id,organization_id,campus_id,student_id,invoice_id,financial_account_id,transaction_type,amount,transaction_date,payment_method,reference_number,notes,reversal_of_id,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)").bind(reversalId, auth.organizationId, campusId, original.student_id, original.invoice_id || null, original.financial_account_id || null, reversalType, reversalAmount, date, original.payment_method || null, original.reference_number || null, notes, id, auth.userId),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.credit.reverse','student_fee_credit',?5,'success',?6)").bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, reversalId, safeMetadata({ originalId: id, amount: reversalAmount, reversalType })),
    ];
    if (original.transaction_type === "application") {
      const invoice = await env.DB.prepare("SELECT id,total_amount,paid_amount,balance_amount FROM fee_invoices WHERE id=?1 AND organization_id=?2 AND campus_id=?3").bind(original.invoice_id, auth.organizationId, campusId).first<{ id: string; total_amount: number; paid_amount: number; balance_amount: number }>();
      if (!invoice || invoice.paid_amount < Math.abs(Number(original.amount))) return Response.json({ error: "The linked invoice cannot safely accept this reversal." }, { status: 409 });
      const restoredPaid = invoice.paid_amount - Math.abs(Number(original.amount)), restoredBalance = invoice.balance_amount + Math.abs(Number(original.amount));
      statements.push(env.DB.prepare("UPDATE fee_invoices SET paid_amount=?1,balance_amount=?2,status=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5 AND campus_id=?6").bind(restoredPaid, restoredBalance, restoredPaid > 0 ? "partial" : "unpaid", invoice.id, auth.organizationId, campusId));
    }
    await env.DB.batch(statements);
    return Response.json({ ok: true, id: reversalId, message: "Credit transaction reversed with an audit entry." });
  }

  return Response.json({ error: "Unsupported fee enhancement action." }, { status: 400 });
}
