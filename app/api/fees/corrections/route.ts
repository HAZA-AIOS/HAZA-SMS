import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import {
  enforceRateLimit,
  requireSameOrigin,
  safeMetadata,
} from "../../../../lib/security";
import { financialPeriodLockResponse } from "../../../../lib/financial-periods";
export const dynamic = "force-dynamic";
const clean = (v: unknown, n = 300) =>
    typeof v === "string" ? v.trim().slice(0, n) : "",
  iso = /^\d{4}-\d{2}-\d{2}$/;
export async function GET() {
  const auth = await authorize("fees.view");
  if (!auth) return Response.json({ error: "Forbidden" }, { status: 403 });
  const campusId = auth.activeCampusId ?? null;
  if (!campusId && !auth.organizationWide)
    return Response.json({ error: "Select a campus." }, { status: 400 });
  const denied = campusId && await requireCampusAccess(auth, campusId, "fees.view");
  if (denied) return denied;
  const [requests, deposits, balances, students, invoices, payments, accounts] =
    await Promise.all([
      env.DB.prepare(
        `SELECT r.*,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,s.admission_number,i.invoice_number,p.receipt_number,u.display_name requested_by_name,d.display_name decided_by_name FROM fee_correction_requests r JOIN students s ON s.id=r.student_id LEFT JOIN fee_invoices i ON i.id=r.invoice_id LEFT JOIN fee_payments p ON p.id=r.payment_id LEFT JOIN users u ON u.id=r.requested_by LEFT JOIN users d ON d.id=r.decided_by WHERE r.organization_id=?1 AND (?2 IS NULL OR r.campus_id=?2) ORDER BY r.status='pending' DESC,r.created_at DESC`,
      )
        .bind(auth.organizationId, campusId)
        .all(),
      env.DB.prepare(
        `SELECT t.*,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,s.admission_number,a.name account_name FROM student_security_deposit_transactions t JOIN students s ON s.id=t.student_id LEFT JOIN financial_accounts a ON a.id=t.financial_account_id WHERE t.organization_id=?1 AND (?2 IS NULL OR t.campus_id=?2) ORDER BY t.transaction_date DESC,t.created_at DESC`,
      )
        .bind(auth.organizationId, campusId)
        .all(),
      env.DB.prepare(
        "SELECT student_id,sum(amount) balance FROM student_security_deposit_transactions WHERE organization_id=?1 AND (?2 IS NULL OR campus_id=?2) AND status='posted' GROUP BY student_id",
      )
        .bind(auth.organizationId, campusId)
        .all(),
      env.DB.prepare(
        "SELECT DISTINCT s.id,s.admission_number,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name FROM students s JOIN enrollments e ON e.student_id=s.id AND (?2 IS NULL OR e.campus_id=?2) AND e.status='active' WHERE s.organization_id=?1 ORDER BY student_name",
      )
        .bind(auth.organizationId, campusId)
        .all(),
      env.DB.prepare(
        "SELECT i.id,i.student_id,i.invoice_number,i.total_amount,i.paid_amount,i.balance_amount,i.late_fee,i.status FROM fee_invoices i WHERE i.organization_id=?1 AND (?2 IS NULL OR i.campus_id=?2) AND i.status!='void' ORDER BY i.created_at DESC LIMIT 400",
      )
        .bind(auth.organizationId, campusId)
        .all(),
      env.DB.prepare(
        "SELECT p.id,p.student_id,p.invoice_id,p.receipt_number,p.amount,p.status FROM fee_payments p WHERE p.organization_id=?1 AND (?2 IS NULL OR p.campus_id=?2) AND p.status='posted' ORDER BY p.created_at DESC LIMIT 400",
      )
        .bind(auth.organizationId, campusId)
        .all(),
      env.DB.prepare(
        "SELECT id,name FROM financial_accounts WHERE organization_id=?1 AND (?2 IS NULL OR campus_id=?2 OR (campus_id IS NULL AND EXISTS(SELECT 1 FROM campuses main WHERE main.organization_id=?1 AND main.id=?2 AND main.is_main=1))) AND status='active' ORDER BY name",
      )
        .bind(auth.organizationId, campusId)
        .all(),
    ]);
  return Response.json(
    {
      campusId,
      requests: requests.results,
      deposits: deposits.results,
      depositBalances: balances.results,
      students: students.results,
      invoices: invoices.results,
      payments: payments.results,
      accounts: accounts.results,
      canManage: Boolean(campusId) && auth.permissions.has("fees.manage"),
      canApprove: Boolean(campusId) && auth.permissions.has("finance.approve"),
      canCollect: Boolean(campusId) && auth.permissions.has("fees.collect"),
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
export async function POST(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const auth = await authorize();
  if (!auth)
    return Response.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  if (!(await enforceRateLimit(auth, "fees.corrections", 60, 300)))
    return Response.json({ error: "Too many requests." }, { status: 429 });
  const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    action = clean(body?.action, 30),
    campusId = clean(body?.campusId);
  const permission =
    action === "decide"
      ? "finance.approve"
      : action === "security_transaction"
        ? "fees.collect"
        : "fees.manage";
  if (!auth.permissions.has(permission))
    return Response.json(
      { error: "You do not have permission." },
      { status: 403 },
    );
  if (auth.activeCampusId && campusId !== auth.activeCampusId) return Response.json({error:"Choose the selected campus."},{status:403});
  const denied = await requireCampusAccess(auth, campusId, permission);
  if (denied) return denied;
  if (action === "request") {
    const studentId = clean(body?.studentId),
      invoiceId = clean(body?.invoiceId) || null,
      paymentId = clean(body?.paymentId) || null,
      type = clean(body?.correctionType, 30),
      reason = clean(body?.reason),
      amount = Math.round(Number(body?.amount) || 0);
    if (
      !studentId ||
      !reason ||
      amount < 1 ||
      ![
        "fine_waiver",
        "write_off",
        "refund",
        "credit_note",
        "debit_note",
      ].includes(type)
    )
      return Response.json(
        { error: "Complete the correction request." },
        { status: 400 },
      );
    const invoice = invoiceId
        ? await env.DB.prepare(
            "SELECT id,student_id,total_amount,paid_amount,balance_amount,late_fee FROM fee_invoices WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status!='void'",
          )
            .bind(invoiceId, auth.organizationId, campusId)
            .first<Record<string, unknown>>()
        : null,
      payment = paymentId
        ? await env.DB.prepare(
            "SELECT id,student_id,invoice_id,amount FROM fee_payments WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='posted'",
          )
            .bind(paymentId, auth.organizationId, campusId)
            .first<Record<string, unknown>>()
        : null;
    if (
      !invoice ||
      String(invoice.student_id) !== studentId ||
      (type === "refund" &&
        (!payment ||
          String(payment.student_id) !== studentId ||
          String(payment.invoice_id) !== invoiceId))
    )
      return Response.json(
        {
          error: "Select a valid student, voucher and payment where required.",
        },
        { status: 400 },
      );
    const limit =
      type === "fine_waiver"
        ? Number(invoice.late_fee)
        : type === "refund"
          ? Number(payment?.amount)
          : ["write_off", "credit_note"].includes(type)
            ? Number(invoice.balance_amount)
            : Number.MAX_SAFE_INTEGER;
    if (amount > limit)
      return Response.json(
        { error: "Amount exceeds the eligible balance." },
        { status: 400 },
      );
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO fee_correction_requests (id,organization_id,campus_id,student_id,invoice_id,payment_id,correction_type,amount,reason,requested_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
      ).bind(
        id,
        auth.organizationId,
        campusId,
        studentId,
        invoiceId,
        paymentId,
        type,
        amount,
        reason,
        auth.userId,
      ),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.correction.request','fee_correction_request',?5,'success',?6)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        auth.userId,
        id,
        safeMetadata({ type, amount, invoiceId, paymentId }),
      ),
    ]);
    return Response.json({
      ok: true,
      message: "Correction submitted for approval.",
    });
  }
  if (action === "decide") {
    const id = clean(body?.id),
      decision = clean(body?.decision, 10),
      notes = clean(body?.decisionNotes) || null;
    if (!["approved", "rejected"].includes(decision))
      return Response.json(
        { error: "Choose approve or reject." },
        { status: 400 },
      );
    const row = await env.DB.prepare(
      "SELECT r.*,i.total_amount,i.paid_amount,i.balance_amount,i.late_fee FROM fee_correction_requests r JOIN fee_invoices i ON i.id=r.invoice_id WHERE r.id=?1 AND r.organization_id=?2 AND r.campus_id=?3 AND r.status='pending'",
    )
      .bind(id, auth.organizationId, campusId)
      .first<Record<string, unknown>>();
    if (!row)
      return Response.json(
        { error: "Pending correction not found." },
        { status: 404 },
      );
    const statements = [
      env.DB.prepare(
        "UPDATE fee_correction_requests SET status=?1,decided_by=?2,decided_at=unixepoch()*1000,decision_notes=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5 AND campus_id=?6",
      ).bind(decision, auth.userId, notes, id, auth.organizationId, campusId),
    ];
    if (decision === "approved") {
      const a = Number(row.amount),
        type = String(row.correction_type),
        invoiceId = String(row.invoice_id);
      if (type === "fine_waiver")
        statements.push(
          env.DB.prepare(
            "UPDATE fee_invoices SET late_fee=late_fee-?1,total_amount=total_amount-?1,balance_amount=balance_amount-?1,status=CASE WHEN balance_amount-?1=0 THEN 'paid' ELSE status END,updated_at=unixepoch()*1000 WHERE id=?2 AND late_fee>=?1 AND balance_amount>=?1",
          ).bind(a, invoiceId),
        );
      else if (type === "write_off")
        statements.push(
          env.DB.prepare(
            "UPDATE fee_invoices SET balance_amount=balance_amount-?1,status=CASE WHEN balance_amount-?1=0 THEN 'paid' ELSE status END,updated_at=unixepoch()*1000 WHERE id=?2 AND balance_amount>=?1",
          ).bind(a, invoiceId),
        );
      else if (type === "credit_note")
        statements.push(
          env.DB.prepare(
            "UPDATE fee_invoices SET total_amount=total_amount-?1,balance_amount=balance_amount-?1,status=CASE WHEN balance_amount-?1=0 THEN 'paid' ELSE status END,updated_at=unixepoch()*1000 WHERE id=?2 AND balance_amount>=?1",
          ).bind(a, invoiceId),
        );
      else if (type === "debit_note")
        statements.push(
          env.DB.prepare(
            "UPDATE fee_invoices SET total_amount=total_amount+?1,balance_amount=balance_amount+?1,status=CASE WHEN status='paid' THEN 'partial' ELSE status END,updated_at=unixepoch()*1000 WHERE id=?2",
          ).bind(a, invoiceId),
        );
      else if (type === "refund")
        statements.push(
          env.DB.prepare(
            "UPDATE fee_invoices SET paid_amount=paid_amount-?1,balance_amount=balance_amount+?1,status=CASE WHEN paid_amount-?1=0 THEN 'unpaid' ELSE 'partial' END,updated_at=unixepoch()*1000 WHERE id=?2 AND paid_amount>=?1",
          ).bind(a, invoiceId),
        );
    }
    statements.push(
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,'fee_correction_request',?6,'success',?7)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        auth.userId,
        `fee.correction.${decision}`,
        id,
        safeMetadata({ notes }),
      ),
    );
    await env.DB.batch(statements);
    return Response.json({ ok: true, message: `Correction ${decision}.` });
  }
  if (action === "security_transaction") {
    const studentId = clean(body?.studentId),
      type = clean(body?.transactionType, 20),
      date = clean(body?.transactionDate, 10),
      accountId = clean(body?.financialAccountId) || null,
      reference = clean(body?.referenceNumber, 80) || null,
      notes = clean(body?.notes) || null,
      raw = Math.round(Number(body?.amount) || 0);
    if (
      !studentId ||
      raw < 1 ||
      !iso.test(date) ||
      !["deposit", "deduction", "refund"].includes(type) ||
      (type === "deposit" && !accountId)
    )
      return Response.json(
        { error: "Complete the security deposit transaction." },
        { status: 400 },
      );
    const locked = await financialPeriodLockResponse(
      auth.organizationId,
      campusId,
      date,
    );
    if (locked) return locked;
    const current = await env.DB.prepare(
        "SELECT coalesce(sum(amount),0) balance FROM student_security_deposit_transactions WHERE organization_id=?1 AND campus_id=?2 AND student_id=?3 AND status='posted'",
      )
        .bind(auth.organizationId, campusId, studentId)
        .first<{ balance: number }>(),
      amount = type === "deposit" ? raw : -raw;
    if (amount < 0 && raw > Number(current?.balance || 0))
      return Response.json(
        { error: "Transaction exceeds the available security deposit." },
        { status: 400 },
      );
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO student_security_deposit_transactions (id,organization_id,campus_id,student_id,financial_account_id,transaction_type,amount,transaction_date,reference_number,notes,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
      ).bind(
        id,
        auth.organizationId,
        campusId,
        studentId,
        accountId,
        type,
        amount,
        date,
        reference,
        notes,
        auth.userId,
      ),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,'security_deposit',?6,'success',?7)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        campusId,
        auth.userId,
        `fee.security.${type}`,
        id,
        safeMetadata({ studentId, amount }),
      ),
    ]);
    return Response.json({
      ok: true,
      message: "Security deposit ledger updated.",
    });
  }
  return Response.json({ error: "Unsupported action." }, { status: 400 });
}
