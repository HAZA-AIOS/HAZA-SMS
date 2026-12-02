import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import { ensureFinanceCashCutoffSchema } from "../../../../lib/finance-cash-cutoff";
import { requireSameOrigin, safeMetadata } from "../../../../lib/security";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const auth = await authorize();
  if (!auth?.organizationWide || !auth.permissions.has("finance.accounts") || !auth.permissions.has("settings.edit"))
    return Response.json({ error: "Organization-wide finance settings permission is required." }, {status: 403});
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const { campusId, accountId, cutoffDate, amount } = body || {};
  const today = new Date().toISOString().slice(0,10);
  const parsed = typeof cutoffDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(cutoffDate) ? new Date(cutoffDate + "T00:00:00Z") : null;
  if (typeof campusId !== "string" || !campusId || typeof accountId !== "string" || !accountId ||
      typeof amount !== "number" || !Number.isSafeInteger(amount) || !parsed || isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0,10) !== cutoffDate || String(cutoffDate) > today)
    return Response.json({error: "Choose an active campus cash account, a valid cutoff no later than today, and a signed amount in whole PKR."},{status:400});
  const denied = await requireCampusAccess(auth,campusId,"dashboard.finance.view");
  if (denied) return denied;
  const account = await env.DB.prepare("SELECT id,code FROM financial_accounts WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND account_type='cash' AND status='active'").bind(accountId,auth.organizationId,campusId).first<{id:string;code:string}>();
  if (!account) return Response.json({error:"The cash account must belong to the selected campus."},{status:409});
  await ensureFinanceCashCutoffSchema();
  const previous = await env.DB.prepare("SELECT amount,cutoff_date FROM finance_cash_cutoff WHERE organization_id=?1 AND campus_id=?2 AND account_id=?3").bind(auth.organizationId,campusId,accountId).first<{amount:number;cutoff_date:string}>();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO finance_cash_cutoff(organization_id,campus_id,account_id,amount,cutoff_date)
      VALUES(?1,?2,?3,?4,?5) ON CONFLICT(organization_id,campus_id,account_id) DO UPDATE
      SET amount=excluded.amount,cutoff_date=excluded.cutoff_date`).bind(auth.organizationId,campusId,accountId,amount,cutoffDate),
    env.DB.prepare(`INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
      VALUES(?1,?2,?3,?4,'finance.cash_cutoff.set','financial_account',?5,'success',?6)`)
      .bind(crypto.randomUUID(),auth.organizationId,campusId,auth.userId,accountId,safeMetadata({code:account.code,amount,cutoffDate,previous})),
  ]);
  return Response.json({ok:true,campusId,accountId,amount,cutoffDate});
}
