import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin, safeMetadata } from "../../../../lib/security";
import { financialPeriodLockResponse } from "../../../../lib/financial-periods";

export const dynamic = "force-dynamic";
const clean=(v:unknown,n=180)=>typeof v==="string"?v.trim().slice(0,n):"";
const validDate=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(`${v}T00:00:00Z`));

async function initializeSchema(){
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS finance_partners (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE, name TEXT NOT NULL, share_percent REAL NOT NULL DEFAULT 0, opening_capital INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT, created_at INTEGER NOT NULL DEFAULT (unixepoch()*1000), updated_at INTEGER NOT NULL DEFAULT (unixepoch()*1000))"),
    env.DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS finance_partners_campus_name_uq ON finance_partners(organization_id,campus_id,name)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS finance_partners_scope_status_idx ON finance_partners(organization_id,campus_id,status,name)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS finance_partner_entries (id TEXT PRIMARY KEY NOT NULL, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE, partner_id TEXT NOT NULL REFERENCES finance_partners(id) ON DELETE RESTRICT, entry_type TEXT NOT NULL CHECK (entry_type IN ('contribution','drawing','profit_share','loss_share')), entry_date TEXT NOT NULL, amount INTEGER NOT NULL CHECK (amount>0), reference TEXT, description TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','void')), created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT, created_at INTEGER NOT NULL DEFAULT (unixepoch()*1000), updated_at INTEGER NOT NULL DEFAULT (unixepoch()*1000))"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS finance_partner_entries_ledger_idx ON finance_partner_entries(organization_id,campus_id,partner_id,entry_date,created_at)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS finance_partner_entries_status_idx ON finance_partner_entries(organization_id,campus_id,status,entry_type)"),
  ]);
}

export async function GET(request:Request){
  const auth=await authorize();
  if(!auth)return Response.json({error:"Authentication required."},{status:401});
  if(!auth.permissions.has("finance.accounts"))return Response.json({error:"Finance account access is required."},{status:403});
  const campusId=auth.activeCampusId||new URL(request.url).searchParams.get("campusId")||null;
  if(!campusId&&!auth.organizationWide)return Response.json({error:"Select a campus."},{status:400});
  const denied=campusId&&await requireCampusAccess(auth,campusId,"finance.accounts");if(denied)return denied;
  try{
    const [partners,entries]=await Promise.all([
      env.DB.prepare(`SELECT p.id,p.name,p.share_percent,p.opening_capital,p.status,p.created_at,p.opening_capital+coalesce(sum(CASE WHEN e.status='posted' THEN CASE WHEN e.entry_type IN ('contribution','profit_share') THEN e.amount ELSE -e.amount END ELSE 0 END),0) current_capital FROM finance_partners p LEFT JOIN finance_partner_entries e ON e.partner_id=p.id AND e.organization_id=p.organization_id AND e.campus_id=p.campus_id WHERE p.organization_id=?1 AND (?2 IS NULL OR p.campus_id=?2) GROUP BY p.id ORDER BY p.status='active' DESC,p.name`).bind(auth.organizationId,campusId).all(),
      env.DB.prepare(`SELECT e.id,e.partner_id,p.name partner_name,e.entry_type,e.entry_date,e.amount,e.reference,e.description,e.status,e.created_at FROM finance_partner_entries e JOIN finance_partners p ON p.id=e.partner_id AND p.organization_id=e.organization_id AND p.campus_id=e.campus_id WHERE e.organization_id=?1 AND (?2 IS NULL OR e.campus_id=?2) ORDER BY e.entry_date DESC,e.created_at DESC LIMIT 500`).bind(auth.organizationId,campusId).all(),
    ]);
    return Response.json({schemaReady:true,campusId,partners:partners.results,entries:entries.results,canInitializeSchema:Boolean(campusId)&&auth.organizationWide&&auth.permissions.has("settings.edit"),ledgerNote:"Partner equity entries are kept separate from cash, income, and expense registers. Record a matching cash transaction in the relevant register whenever money actually moves."},{headers:{"cache-control":"private, no-store"}});
  }catch(error){
    if(String(error).toLowerCase().includes("no such table"))return Response.json({schemaReady:false,campusId,partners:[],entries:[],canInitializeSchema:Boolean(campusId&&auth.organizationWide&&auth.permissions.has("settings.edit")),ledgerNote:"The partnership tables need a one-time school-wide setup before this campus can use the ledger."},{headers:{"cache-control":"private, no-store"}});
    throw error;
  }
}

export async function POST(request:Request){
  const same=requireSameOrigin(request);if(same)return same;
  const auth=await authorize();if(!auth)return Response.json({error:"Authentication required."},{status:401});
  if(!auth.permissions.has("finance.accounts"))return Response.json({error:"Finance account management permission is required."},{status:403});
  if(!(await enforceRateLimit(auth,"finance.partnerships",40,300)))return Response.json({error:"Too many partnership changes. Try again later."},{status:429});
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null,action=clean(body?.action,40),campusId=clean(body?.campusId,100);
  if(auth.activeCampusId && auth.activeCampusId!==campusId)return Response.json({error:"Choose the selected campus."},{status:403});
  if(!campusId)return Response.json({error:"Select a campus."},{status:400});
  if(action==="initialize_schema"){
    if(!auth.organizationWide||!auth.permissions.has("settings.edit"))return Response.json({error:"One-time partnership setup requires organization-wide settings permission."},{status:403});
    const denied=await requireCampusAccess(auth,campusId,"finance.accounts");if(denied)return denied;
    try{await initializeSchema();await env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,'finance.partnership_schema.initialize','database_schema','0103','success',?5)").bind(crypto.randomUUID(),auth.organizationId,campusId,auth.userId,safeMetadata({migration:"0103_partnership_capital_ledger"})).run();return Response.json({ok:true,schemaReady:true});}
    catch{return Response.json({error:"Unable to initialize the partnership tables. The database migration needs an administrator to review it."},{status:500});}
  }
  const denied=await requireCampusAccess(auth,campusId,"finance.accounts");if(denied)return denied;
  if(action==="create_partner"){
    const name=clean(body?.name,120),share=Number(body?.sharePercent),opening=Number(body?.openingCapital||0);
    if(!name||!Number.isFinite(share)||share<0||share>100||!Number.isSafeInteger(opening)||opening<0)return Response.json({error:"Enter a partner name, share from 0–100%, and whole-PKR opening capital."},{status:400});
    const sum=await env.DB.prepare("SELECT coalesce(sum(share_percent),0) total FROM finance_partners WHERE organization_id=?1 AND campus_id=?2 AND status='active'").bind(auth.organizationId,campusId).first<{total:number}>();
    if((Number(sum?.total)||0)+share>100.0001)return Response.json({error:"Active ownership shares cannot exceed 100%. Adjust existing partner shares first."},{status:409});
    const id=crypto.randomUUID();try{await env.DB.batch([
      env.DB.prepare("INSERT INTO finance_partners(id,organization_id,campus_id,name,share_percent,opening_capital,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7)").bind(id,auth.organizationId,campusId,name,share,opening,auth.userId),
      env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,'finance.partner.create','finance_partner',?5,'success',?6)").bind(crypto.randomUUID(),auth.organizationId,campusId,auth.userId,id,safeMetadata({name,sharePercent:share,openingCapital:opening})),
    ]);}catch{return Response.json({error:"A partner with this name may already exist for the selected campus."},{status:409});}return Response.json({ok:true,id});
  }
  if(action==="update_partner"){
    const id=clean(body?.partnerId,100),name=clean(body?.name,120),share=Number(body?.sharePercent);if(!id||!name||!Number.isFinite(share)||share<0||share>100)return Response.json({error:"Choose a partner and enter a name and share from 0–100%."},{status:400});
    const current=await env.DB.prepare("SELECT status FROM finance_partners WHERE id=?1 AND organization_id=?2 AND campus_id=?3").bind(id,auth.organizationId,campusId).first<{status:string}>();if(!current)return Response.json({error:"Partner not found in this campus."},{status:404});
    const sum=await env.DB.prepare("SELECT coalesce(sum(share_percent),0) total FROM finance_partners WHERE organization_id=?1 AND campus_id=?2 AND status='active' AND id!=?3").bind(auth.organizationId,campusId,id).first<{total:number}>();if(current.status==="active"&&(Number(sum?.total)||0)+share>100.0001)return Response.json({error:"Active ownership shares cannot exceed 100%."},{status:409});
    try{await env.DB.batch([
      env.DB.prepare("UPDATE finance_partners SET name=?1,share_percent=?2,updated_at=unixepoch()*1000 WHERE id=?3 AND organization_id=?4 AND campus_id=?5").bind(name,share,id,auth.organizationId,campusId),
      env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,'finance.partner.update','finance_partner',?5,'success',?6)").bind(crypto.randomUUID(),auth.organizationId,campusId,auth.userId,id,safeMetadata({name,sharePercent:share})),
    ]);}catch{return Response.json({error:"A partner with this name may already exist for the selected campus."},{status:409});}return Response.json({ok:true});
  }
  if(action==="record_entry"){
    const partner=clean(body?.partnerId,100),type=clean(body?.entryType,30),date=clean(body?.entryDate,10),amount=Number(body?.amount),description=clean(body?.description,500),reference=clean(body?.reference,100);
    if(!partner||!["contribution","drawing","profit_share","loss_share"].includes(type)||!validDate(date)||!Number.isSafeInteger(amount)||amount<1||!description)return Response.json({error:"Enter a partner, valid date and transaction type, positive whole-PKR amount, and description."},{status:400});
    const lock=await financialPeriodLockResponse(auth.organizationId,campusId,date);if(lock)return lock;
    const exists=await env.DB.prepare("SELECT id FROM finance_partners WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='active'").bind(partner,auth.organizationId,campusId).first();if(!exists)return Response.json({error:"Select an active partner for this campus."},{status:404});
    const id=crypto.randomUUID();await env.DB.batch([
      env.DB.prepare("INSERT INTO finance_partner_entries(id,organization_id,campus_id,partner_id,entry_type,entry_date,amount,reference,description,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)").bind(id,auth.organizationId,campusId,partner,type,date,amount,reference||null,description,auth.userId),
      env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,'finance.partner_entry.create','finance_partner_entry',?5,'success',?6)").bind(crypto.randomUUID(),auth.organizationId,campusId,auth.userId,id,safeMetadata({partnerId:partner,entryType:type,entryDate:date,amount,reference})),
    ]);return Response.json({ok:true,id});
  }
  if(action==="void_entry"){
    const id=clean(body?.id,100),entry=await env.DB.prepare("SELECT entry_type,amount FROM finance_partner_entries WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='posted'").bind(id,auth.organizationId,campusId).first<{entry_type:string;amount:number}>();if(!entry)return Response.json({error:"Posted partnership entry not found."},{status:404});
    await env.DB.batch([
      env.DB.prepare("UPDATE finance_partner_entries SET status='void',updated_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='posted'").bind(id,auth.organizationId,campusId),
      env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,'finance.partner_entry.void','finance_partner_entry',?5,'success',?6)").bind(crypto.randomUUID(),auth.organizationId,campusId,auth.userId,id,safeMetadata({type:entry.entry_type,amount:entry.amount})),
    ]);return Response.json({ok:true});
  }
  return Response.json({error:"Unsupported partnership action."},{status:400});
}
