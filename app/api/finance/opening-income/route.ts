import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import { ensureFinanceOpeningIncomeSchema } from "../../../../lib/finance-opening-income";
import { requireSameOrigin, safeMetadata } from "../../../../lib/security";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const auth = await authorize();
  if (!auth) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!auth.permissions.has("finance.accounts") || !auth.organizationWide || !auth.permissions.has("settings.edit")) {
    return Response.json({ error: "Organization-wide finance settings permission is required." }, { status: 403 });
  }
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const campusId = typeof body?.campusId === "string" ? body.campusId.trim() : "";
  const amount = Number(body?.amount);
  const requestedExpenseAdjustment = body?.expenseAdjustment === undefined ? null : Number(body.expenseAdjustment);
  const requestedRetainedEarnings = body?.retainedEarnings === undefined ? null : Number(body.retainedEarnings);
  const cutoffDate = typeof body?.cutoffDate === "string" ? body.cutoffDate.trim() : "";
  if (!campusId || !Number.isSafeInteger(amount) || amount < 0 || (requestedExpenseAdjustment !== null && !Number.isSafeInteger(requestedExpenseAdjustment)) || (requestedRetainedEarnings !== null && (!Number.isFinite(requestedRetainedEarnings) || requestedRetainedEarnings < 0 || Math.abs(Math.round(requestedRetainedEarnings*100)/100-requestedRetainedEarnings)>1e-8)) || !/^\d{4}-\d{2}-\d{2}$/.test(cutoffDate) || Number.isNaN(Date.parse(`${cutoffDate}T00:00:00Z`))) {
    return Response.json({ error: "Choose a campus and cutoff date; income must be whole PKR, the expense adjustment signed whole PKR, and retained earnings non-negative to two decimal places." }, { status: 400 });
  }
  const denied = await requireCampusAccess(auth, campusId, "dashboard.finance.view");
  if (denied) return denied;
  await ensureFinanceOpeningIncomeSchema();
  const id = crypto.randomUUID();
  const existing = await env.DB.prepare("SELECT id,amount,coalesce(expense_adjustment_signed,expense_adjustment) expense_adjustment,retained_earnings FROM finance_opening_income WHERE organization_id=?1 AND campus_id=?2").bind(auth.organizationId, campusId).first<{id:string;amount:number;expense_adjustment:number;retained_earnings:number}>();
  const expenseAdjustment = requestedExpenseAdjustment ?? Number(existing?.expense_adjustment ?? 0);
  const retainedEarnings = requestedRetainedEarnings ?? Number(existing?.retained_earnings ?? 0);
  const recordId = existing?.id || id;
  const statements = [
    env.DB.prepare(`INSERT INTO finance_opening_income(id,organization_id,campus_id,amount,expense_adjustment,expense_adjustment_signed,retained_earnings,cutoff_date,created_by,updated_by)
      VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?9) ON CONFLICT(organization_id,campus_id) DO UPDATE SET amount=excluded.amount,expense_adjustment=excluded.expense_adjustment,expense_adjustment_signed=excluded.expense_adjustment_signed,retained_earnings=excluded.retained_earnings,cutoff_date=excluded.cutoff_date,updated_by=excluded.updated_by,updated_at=unixepoch()*1000`)
      .bind(id, auth.organizationId, campusId, amount, Math.min(0, expenseAdjustment), expenseAdjustment, retainedEarnings, cutoffDate, auth.userId),
    env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,'finance.cutoff_balances.set','finance_cutoff_balance',?5,'success',?6)")
      .bind(crypto.randomUUID(), auth.organizationId, campusId, auth.userId, recordId, safeMetadata({amount, expenseAdjustment, retainedEarnings, cutoffDate, previousAmount: existing?.amount ?? 0, previousExpenseAdjustment: existing?.expense_adjustment ?? 0, previousRetainedEarnings: existing?.retained_earnings ?? 0})),
  ];
  await env.DB.batch(statements);
  return Response.json({ ok: true, campusId, amount, expenseAdjustment, retainedEarnings, cutoffDate });
}
