import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import { ensureFinanceOpeningIncomeSchema } from "../../../../lib/finance-opening-income";
import { requireSameOrigin, safeMetadata } from "../../../../lib/security";

export const dynamic = "force-dynamic";

const validMoney = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(Math.round(v * 100)) && Math.abs(Math.round(v * 100) / 100 - v) < 1e-8;

export async function POST(request: Request) {
  const same = requireSameOrigin(request);
  if (same) return same;
  const auth = await authorize();
  if (!auth?.organizationWide || !auth.permissions.has("settings.edit") || !auth.permissions.has("finance.accounts"))
    return Response.json({error:"Organization-wide finance settings permission is required."},{status:403});
  const body = await request.json().catch(() => null);
  const {campusId,cutoffDate,startingBalanceEquity,retainedEarnings} = body || {};
  if (typeof campusId !== "string" || !campusId || typeof cutoffDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(cutoffDate) || !validMoney(startingBalanceEquity) || !validMoney(retainedEarnings) || retainedEarnings < 0)
    return Response.json({error:"Enter the existing cutoff date and valid equity amounts."},{status:400});
  const denied = await requireCampusAccess(auth,campusId,"dashboard.finance.view");
  if (denied) return denied;
  await ensureFinanceOpeningIncomeSchema();
  const previous = await env.DB.prepare("SELECT id,starting_balance_equity,retained_earnings FROM finance_opening_income WHERE organization_id=?1 AND campus_id=?2 AND cutoff_date=?3").bind(auth.organizationId,campusId,cutoffDate).first<{id:string;starting_balance_equity:number|null;retained_earnings:number}>();
  if (!previous) return Response.json({error:"The campus cutoff date changed or has not been configured. Refresh before saving."},{status:409});
  const result = await env.DB.batch([
    env.DB.prepare("UPDATE finance_opening_income SET starting_balance_equity=?1,retained_earnings=?2,updated_by=?3,updated_at=unixepoch()*1000 WHERE id=?4 AND organization_id=?5 AND campus_id=?6 AND cutoff_date=?7").bind(startingBalanceEquity,retainedEarnings,auth.userId,previous.id,auth.organizationId,campusId,cutoffDate),
    env.DB.prepare(`INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
      SELECT ?1,?2,?3,?4,'finance.opening_equity.set','finance_cutoff_balance',?5,'success',?6 WHERE changes()=1`)
      .bind(crypto.randomUUID(),auth.organizationId,campusId,auth.userId,previous.id,safeMetadata({cutoffDate,startingBalanceEquity,retainedEarnings,previous})),
  ]);
  if (result[0]?.meta.changes !== 1) return Response.json({error:"The cutoff changed. Refresh before saving."},{status:409});
  return Response.json({ok:true,campusId,cutoffDate,startingBalanceEquity,retainedEarnings});
}
