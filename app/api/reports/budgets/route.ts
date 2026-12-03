import {env} from "cloudflare:workers";
import {authorize,requireCampusAccess} from "../../../../lib/authorization";
import {requireSameOrigin,safeMetadata} from "../../../../lib/security";
import {ensureReportBudgets} from "../../../../lib/report-budget-schema";
import {financialBudgetHeadsSql} from "../../../../lib/financial-statement-reports";

const fail=(error:string,status:number)=>Response.json({error},{status,headers:{"cache-control":"private, no-store"}});
async function scope(campusId:string,month:string){
  const auth=await authorize("finance.accounts");
  if(!auth||auth.personalParent||auth.personalStudent||!auth.permissions.has("reports.view")||!auth.permissions.has("finance.reports"))return fail("Financial reporting access is required.",403);
  if(!campusId||!auth.allowedCampusIds.has(campusId)||(auth.activeCampusId&&campusId!==auth.activeCampusId))return fail("Select an authorized campus.",403);
  const denied=await requireCampusAccess(auth,campusId,"finance.accounts");if(denied)return denied;
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return fail("Select a valid budget month.",400);
  await ensureReportBudgets(env.DB);
  return auth;
}
export async function GET(request:Request){
  const p=new URL(request.url).searchParams,campus=p.get("campusId")||"",month=p.get("month")||"";
  const auth=await scope(campus,month);if(auth instanceof Response)return auth;
  const heads=await env.DB.prepare(`SELECT h.key,h.name,h.category,b.amount FROM (${financialBudgetHeadsSql}) h
    LEFT JOIN finance_report_budgets b ON b.organization_id=?1 AND b.campus_id=?2 AND b.budget_month=?3 AND b.head_key=h.key
    GROUP BY h.key ORDER BY h.category,h.name,h.key`).bind(auth.organizationId,campus,month).all();
  return Response.json({heads:heads.results},{headers:{"cache-control":"private, no-store"}});
}
export async function POST(request:Request){
  const blocked=requireSameOrigin(request);if(blocked)return blocked;
  const body=await request.json().catch(()=>null);
  if(!body||typeof body.campusId!=="string"||typeof body.month!=="string"||typeof body.head!=="string")return fail("Choose a campus, month and account head.",400);
  const auth=await scope(body.campusId,body.month);if(auth instanceof Response)return auth;
  const clear=body.action==="clear";
  if(!clear&&(body.action!=="save"||typeof body.amount!=="number"||!Number.isFinite(body.amount)||body.amount<0||body.amount>999999999999))return fail("Enter a valid nonnegative budget.",400);
  const valid=await env.DB.prepare(`SELECT 1 FROM (${financialBudgetHeadsSql}) WHERE key=?3`).bind(auth.organizationId,body.campusId,body.head).first();
  if(!valid)return fail("Unknown account head in this school.",400);
  const ids=[auth.organizationId,body.campusId,body.month,body.head];
  const change=clear?env.DB.prepare("DELETE FROM finance_report_budgets WHERE organization_id=?1 AND campus_id=?2 AND budget_month=?3 AND head_key=?4").bind(...ids):
    env.DB.prepare(`INSERT INTO finance_report_budgets(organization_id,campus_id,budget_month,head_key,amount,updated_by) VALUES(?1,?2,?3,?4,?5,?6)
      ON CONFLICT(organization_id,campus_id,budget_month,head_key) DO UPDATE SET amount=excluded.amount,updated_by=excluded.updated_by,updated_at=unixepoch()*1000`).bind(...ids,body.amount,auth.userId);
  await env.DB.batch([change,env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,outcome,metadata_json) VALUES(?1,?2,?3,?4,?5,'finance_report_budget','success',?6)")
    .bind(crypto.randomUUID(),auth.organizationId,body.campusId,auth.userId,clear?"finance.budget.clear":"finance.budget.save",safeMetadata({month:body.month,head:body.head,amount:clear?null:body.amount}))]);
  return Response.json({ok:true},{headers:{"cache-control":"private, no-store"}});
}
