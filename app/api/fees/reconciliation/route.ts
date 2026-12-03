import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import { cashCutoffAmount } from "../../../../lib/finance-cash-cutoff";
import { ensurePayrollCashAccountSchema } from "../../../../lib/finance-cash";
import {
  enforceRateLimit,
  requireSameOrigin,
  safeMetadata,
} from "../../../../lib/security";

export const dynamic = "force-dynamic";
const clean = (v: unknown, n = 500) =>
    typeof v === "string" ? v.trim().slice(0, n) : "",
  iso = /^\d{4}-\d{2}-\d{2}$/;
const accountCampusSql = "coalesce(a.campus_id,(SELECT main.id FROM campuses main WHERE main.organization_id=a.organization_id AND main.is_main=1 LIMIT 1))";
const accountBalanceSql = `SELECT a.id,a.name,a.account_type,a.opening_balance
 +${cashCutoffAmount("?3", accountCampusSql)}
 +coalesce((SELECT sum(p.amount) FROM fee_payments p WHERE p.organization_id=a.organization_id AND p.campus_id=${accountCampusSql} AND p.financial_account_id=a.id AND p.status='posted' AND p.payment_date<=?3),0)
 +coalesce((SELECT sum(i.amount) FROM income_entries i WHERE i.organization_id=a.organization_id AND i.campus_id=${accountCampusSql} AND i.financial_account_id=a.id AND i.status='posted' AND i.income_date<=?3),0)
 -coalesce((SELECT sum(e.amount) FROM expenses e WHERE e.organization_id=a.organization_id AND e.campus_id=${accountCampusSql} AND e.financial_account_id=a.id AND e.status='posted' AND e.expense_date<=?3),0)
 -coalesce((SELECT sum(x.amount) FROM payroll_payments x WHERE x.organization_id=a.organization_id AND x.campus_id=${accountCampusSql} AND x.financial_account_id=a.id AND x.payment_date<=?3),0)
 -coalesce((SELECT sum(t.amount) FROM bank_deposit_transfers t WHERE t.organization_id=a.organization_id AND t.campus_id=${accountCampusSql} AND t.source_account_id=a.id AND t.status='posted' AND t.deposit_date<=?3),0)
 +coalesce((SELECT sum(t.amount) FROM bank_deposit_transfers t WHERE t.organization_id=a.organization_id AND t.campus_id=${accountCampusSql} AND t.target_account_id=a.id AND t.status='posted' AND t.deposit_date<=?3),0) system_balance
 FROM financial_accounts a WHERE a.organization_id=?1 AND (?2 IS NULL OR ${accountCampusSql}=?2) AND a.status='active'`;

export async function GET(request: Request) {
  const auth = await authorize("finance.reports");
  if (!auth) return Response.json({ error: "Forbidden" }, { status: 403 });
  await ensurePayrollCashAccountSchema();
  const url = new URL(request.url),
    campusId =
      auth.activeCampusId || clean(url.searchParams.get("campusId")) || null,
    asOf =
      clean(url.searchParams.get("asOf"), 10) ||
      new Date().toISOString().slice(0, 10);
  if ((!campusId && !auth.organizationWide) || !iso.test(asOf))
    return Response.json(
      { error: "Select a campus and reporting date." },
      { status: 400 },
    );
  const denied = campusId && await requireCampusAccess(auth, campusId, "finance.reports");
  if (denied) return denied;
  const [
    accounts,
    methods,
    cashiers,
    aging,
    duplicates,
    unmatched,
    closings,
    deposits,
    locks,
    forecast,
  ] = await Promise.all([
    env.DB.prepare(accountBalanceSql)
      .bind(auth.organizationId, campusId, asOf)
      .all(),
    env.DB.prepare(
      "SELECT payment_method,count(*) transaction_count,sum(amount) amount FROM fee_payments WHERE organization_id=?1 AND (?2 IS NULL OR campus_id=?2) AND status='posted' AND payment_date<=?3 GROUP BY payment_method ORDER BY amount DESC",
    )
      .bind(auth.organizationId, campusId, asOf)
      .all(),
    env.DB.prepare(
      "SELECT p.received_by,u.display_name cashier,count(*) receipt_count,sum(p.amount) collected,max(p.payment_date) last_collection FROM fee_payments p LEFT JOIN users u ON u.id=p.received_by WHERE p.organization_id=?1 AND (?2 IS NULL OR p.campus_id=?2) AND p.status='posted' AND p.payment_date<=?3 GROUP BY p.received_by,u.display_name ORDER BY collected DESC",
    )
      .bind(auth.organizationId, campusId, asOf)
      .all(),
    env.DB.prepare(
      "SELECT CASE WHEN julianday(?3)-julianday(due_on)<=30 THEN '0-30' WHEN julianday(?3)-julianday(due_on)<=60 THEN '31-60' WHEN julianday(?3)-julianday(due_on)<=90 THEN '61-90' ELSE '90+' END bucket,count(*) invoice_count,sum(balance_amount) balance FROM fee_invoices WHERE organization_id=?1 AND (?2 IS NULL OR campus_id=?2) AND status IN ('unpaid','partial') AND balance_amount>0 AND due_on<=?3 GROUP BY bucket ORDER BY CASE bucket WHEN '0-30' THEN 1 WHEN '31-60' THEN 2 WHEN '61-90' THEN 3 ELSE 4 END",
    )
      .bind(auth.organizationId, campusId, asOf)
      .all(),
    env.DB.prepare(
      "SELECT payment_date,payment_method,coalesce(reference_number,'') reference_number,amount,count(*) duplicate_count FROM fee_payments WHERE organization_id=?1 AND (?2 IS NULL OR campus_id=?2) AND status='posted' GROUP BY campus_id,payment_date,payment_method,coalesce(reference_number,''),amount HAVING count(*)>1 ORDER BY payment_date DESC LIMIT 50",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT id,receipt_number,payment_date,payment_method,amount FROM fee_payments WHERE organization_id=?1 AND (?2 IS NULL OR campus_id=?2) AND status='posted' AND payment_method!='cash' AND trim(coalesce(reference_number,''))='' ORDER BY payment_date DESC LIMIT 50",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT c.*,a.name account_name,u.display_name requested_by_name,v.display_name approved_by_name FROM financial_reconciliation_closings c JOIN financial_accounts a ON a.id=c.financial_account_id LEFT JOIN users u ON u.id=c.requested_by LEFT JOIN users v ON v.id=c.approved_by WHERE c.organization_id=?1 AND (?2 IS NULL OR c.campus_id=?2) ORDER BY c.closing_date DESC,c.created_at DESC LIMIT 100",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT d.*,s.name source_name,t.name target_name,u.display_name created_by_name FROM bank_deposit_transfers d JOIN financial_accounts s ON s.id=d.source_account_id JOIN financial_accounts t ON t.id=d.target_account_id LEFT JOIN users u ON u.id=d.created_by WHERE d.organization_id=?1 AND (?2 IS NULL OR d.campus_id=?2) ORDER BY d.deposit_date DESC,d.created_at DESC LIMIT 100",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT l.*,u.display_name requested_by_name,v.display_name approved_by_name FROM financial_period_locks l LEFT JOIN users u ON u.id=l.requested_by LEFT JOIN users v ON v.id=l.approved_by WHERE l.organization_id=?1 AND (?2 IS NULL OR l.campus_id=?2) ORDER BY l.period_end DESC,l.created_at DESC LIMIT 100",
    )
      .bind(auth.organizationId, campusId)
      .all(),
    env.DB.prepare(
      "SELECT coalesce((SELECT round(sum(amount)/3.0) FROM fee_payments WHERE organization_id=?1 AND (?2 IS NULL OR campus_id=?2) AND status='posted' AND payment_date BETWEEN date(?3,'-89 days') AND ?3),0) expected_next_30,coalesce((SELECT sum(balance_amount) FROM fee_invoices WHERE organization_id=?1 AND (?2 IS NULL OR campus_id=?2) AND status IN ('unpaid','partial') AND due_on BETWEEN date(?3,'+1 day') AND date(?3,'+30 days')),0) scheduled_next_30",
    )
      .bind(auth.organizationId, campusId, asOf)
      .first(),
  ]);
  return Response.json(
    {
      campusId,
      asOf,
      accounts: accounts.results,
      methods: methods.results,
      cashiers: cashiers.results,
      aging: aging.results,
      duplicates: duplicates.results,
      unmatched: unmatched.results,
      closings: closings.results,
      deposits: deposits.results,
      locks: locks.results,
      forecast,
      canManage: Boolean(campusId) && auth.permissions.has("finance.accounts"),
      canApprove: Boolean(campusId) && auth.permissions.has("finance.approve"),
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
  await ensurePayrollCashAccountSchema();
  if (!(await enforceRateLimit(auth, "fees.reconciliation", 50, 300)))
    return Response.json({ error: "Too many requests." }, { status: 429 });
  const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    action = clean(body?.action, 30),
    campusId = clean(body?.campusId),
    permission = ["closing_decide", "period_decide"].includes(action)
      ? "finance.approve"
      : "finance.accounts";
  if (!auth.permissions.has(permission))
    return Response.json(
      { error: "You do not have permission." },
      { status: 403 },
    );
  if (auth.activeCampusId && campusId !== auth.activeCampusId) return Response.json({error:"Choose the selected campus."},{status:403});
  const denied = await requireCampusAccess(auth, campusId, permission);
  if (denied) return denied;
  if (action === "closing_request") {
    const accountId = clean(body?.financialAccountId),
      date = clean(body?.closingDate, 10),
      counted = Math.round(Number(body?.countedAmount) || 0),
      notes = clean(body?.notes) || null;
    if (!accountId || !iso.test(date) || counted < 0)
      return Response.json(
        { error: "Complete the closing details." },
        { status: 400 },
      );
    const account = await env.DB.prepare(accountBalanceSql + " AND a.id=?4")
      .bind(auth.organizationId, campusId, date, accountId)
      .first<Record<string, unknown>>();
    if (!account)
      return Response.json({ error: "Account not found." }, { status: 404 });
    const system = Math.round(Number(account.system_balance) || 0),
      id = crypto.randomUUID();
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO financial_reconciliation_closings (id,organization_id,campus_id,financial_account_id,closing_date,system_amount,counted_amount,difference_amount,notes,requested_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
        ).bind(
          id,
          auth.organizationId,
          campusId,
          accountId,
          date,
          system,
          counted,
          counted - system,
          notes,
          auth.userId,
        ),
        env.DB.prepare(
          "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'finance.closing.request','financial_closing',?5,'success',?6)",
        ).bind(
          crypto.randomUUID(),
          auth.organizationId,
          campusId,
          auth.userId,
          id,
          safeMetadata({ accountId, date, system, counted }),
        ),
      ]);
    } catch {
      return Response.json(
        { error: "This account already has a closing for that date." },
        { status: 409 },
      );
    }
    return Response.json({
      ok: true,
      message: "Closing submitted for approval.",
    });
  }
  if (action === "closing_decide") {
    const id = clean(body?.id),
      decision = clean(body?.decision, 10),
      notes = clean(body?.decisionNotes) || null;
    if (!["approved", "rejected"].includes(decision))
      return Response.json(
        { error: "Choose approve or reject." },
        { status: 400 },
      );
    const result = await env.DB.prepare(
      "UPDATE financial_reconciliation_closings SET status=?1,approved_by=?2,approved_at=unixepoch()*1000,decision_notes=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5 AND campus_id=?6 AND status='pending'",
    )
      .bind(decision, auth.userId, notes, id, auth.organizationId, campusId)
      .run();
    if (!result.meta.changes)
      return Response.json(
        { error: "Pending closing not found." },
        { status: 404 },
      );
    await audit(
      auth,
      campusId,
      `finance.closing.${decision}`,
      "financial_closing",
      id,
      { notes },
    );
    return Response.json({ ok: true, message: `Closing ${decision}.` });
  }
  if (action === "bank_deposit") {
    const source = clean(body?.sourceAccountId),
      target = clean(body?.targetAccountId),
      date = clean(body?.depositDate, 10),
      reference = clean(body?.referenceNumber, 80),
      notes = clean(body?.notes) || null,
      amount = Math.round(Number(body?.amount) || 0);
    if (
      !source ||
      !target ||
      source === target ||
      !iso.test(date) ||
      !reference ||
      amount < 1
    )
      return Response.json(
        { error: "Complete a valid cash-to-bank deposit." },
        { status: 400 },
      );
    const rows = await env.DB.prepare(
        "SELECT id,account_type FROM financial_accounts WHERE organization_id=?1 AND (campus_id IS NULL OR campus_id=?2) AND id IN (?3,?4) AND status='active'",
      )
        .bind(auth.organizationId, campusId, source, target)
        .all<Record<string, unknown>>(),
      map = new Map(
        rows.results.map((x) => [String(x.id), String(x.account_type)]),
      );
    if (map.get(source) !== "cash" || map.get(target) !== "bank")
      return Response.json(
        { error: "Choose a cash source and bank destination." },
        { status: 400 },
      );
    const sourceBalance = await env.DB.prepare(
      accountBalanceSql + " AND a.id=?4",
    )
      .bind(auth.organizationId, campusId, date, source)
      .first<Record<string, unknown>>();
    if (amount > Number(sourceBalance?.system_balance || 0))
      return Response.json(
        { error: "Deposit exceeds the available cash balance." },
        { status: 400 },
      );
    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO bank_deposit_transfers (id,organization_id,campus_id,source_account_id,target_account_id,amount,deposit_date,reference_number,notes,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
    )
      .bind(
        id,
        auth.organizationId,
        campusId,
        source,
        target,
        amount,
        date,
        reference,
        notes,
        auth.userId,
      )
      .run();
    await audit(
      auth,
      campusId,
      "finance.bank_deposit.post",
      "bank_deposit_transfer",
      id,
      { source, target, amount, date },
    );
    return Response.json({
      ok: true,
      message: "Cash-to-bank deposit recorded.",
    });
  }
  if (action === "period_request") {
    const start = clean(body?.periodStart, 10),
      end = clean(body?.periodEnd, 10),
      reason = clean(body?.reason);
    if (!iso.test(start) || !iso.test(end) || start > end || !reason)
      return Response.json(
        { error: "Complete a valid period-lock request." },
        { status: 400 },
      );
    const overlap = await env.DB.prepare(
      "SELECT id FROM financial_period_locks WHERE organization_id=?1 AND campus_id=?2 AND status IN ('pending','locked') AND period_start<=?4 AND period_end>=?3",
    )
      .bind(auth.organizationId, campusId, start, end)
      .first();
    if (overlap)
      return Response.json(
        { error: "This period overlaps an existing lock request." },
        { status: 409 },
      );
    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO financial_period_locks (id,organization_id,campus_id,period_start,period_end,reason,requested_by) VALUES (?1,?2,?3,?4,?5,?6,?7)",
    )
      .bind(id, auth.organizationId, campusId, start, end, reason, auth.userId)
      .run();
    await audit(
      auth,
      campusId,
      "finance.period_lock.request",
      "financial_period_lock",
      id,
      { start, end },
    );
    return Response.json({
      ok: true,
      message: "Period lock submitted for approval.",
    });
  }
  if (action === "period_decide") {
    const id = clean(body?.id),
      decision = clean(body?.decision, 10),
      notes = clean(body?.decisionNotes) || null;
    if (!["locked", "rejected", "reopened"].includes(decision))
      return Response.json({ error: "Invalid decision." }, { status: 400 });
    const expected = decision === "reopened" ? "locked" : "pending",
      result = await env.DB.prepare(
        `UPDATE financial_period_locks SET status=?1,approved_by=CASE WHEN ?1!='reopened' THEN ?2 ELSE approved_by END,approved_at=CASE WHEN ?1!='reopened' THEN unixepoch()*1000 ELSE approved_at END,reopened_by=CASE WHEN ?1='reopened' THEN ?2 ELSE reopened_by END,reopened_at=CASE WHEN ?1='reopened' THEN unixepoch()*1000 ELSE reopened_at END,decision_notes=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5 AND campus_id=?6 AND status=?7`,
      )
        .bind(
          decision,
          auth.userId,
          notes,
          id,
          auth.organizationId,
          campusId,
          expected,
        )
        .run();
    if (!result.meta.changes)
      return Response.json(
        { error: "Period request is no longer available." },
        { status: 409 },
      );
    await audit(
      auth,
      campusId,
      `finance.period_lock.${decision}`,
      "financial_period_lock",
      id,
      { notes },
    );
    return Response.json({ ok: true, message: `Period ${decision}.` });
  }
  return Response.json({ error: "Unsupported action." }, { status: 400 });
}

async function audit(
  auth: { organizationId: string; userId: string },
  campusId: string,
  action: string,
  entity: string,
  id: string,
  metadata: Record<string, unknown>,
) {
  await env.DB.prepare(
    "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,?6,?7,'success',?8)",
  )
    .bind(
      crypto.randomUUID(),
      auth.organizationId,
      campusId,
      auth.userId,
      action,
      entity,
      id,
      safeMetadata(metadata),
    )
    .run();
}
