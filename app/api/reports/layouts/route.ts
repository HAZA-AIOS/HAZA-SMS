import {env} from "cloudflare:workers";
import {authorize} from "../../../../lib/authorization";
import {requireSameOrigin,safeMetadata} from "../../../../lib/security";
import {ensureReportPrintLayouts} from "../../../../lib/report-print-storage";
import {defaultReportPrintDesign,validateReportPrintDesign} from "../../../../lib/report-print-design";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"cache-control":"private, no-store"}});
async function access(campus:string,write=false){
  const auth=await authorize("reports.view");
  if(!auth||auth.personalParent||auth.personalStudent||!auth.permissions.has("finance.reports")||(write&&!auth.permissions.has("templates.manage")))return json({error:"Report design access is required."},403);
  if((auth.activeCampusId&&auth.activeCampusId!==campus)||(!campus&&!auth.organizationWide)||(campus&&!auth.allowedCampusIds.has(campus)))return json({error:"Select an authorized campus."},403);
  await ensureReportPrintLayouts(env.DB);return auth;
}
export async function GET(request:Request){
  const campus=new URL(request.url).searchParams.get("campusId")||"",auth=await access(campus);if(auth instanceof Response)return auth;
  const rows=await env.DB.prepare(`SELECT id,campus_id,name,revision,is_default,config_json FROM report_print_layouts WHERE organization_id=?1 AND report_key='fees.receivables' AND (campus_id='' OR campus_id=?2) AND archived_at IS NULL ORDER BY is_default DESC,name LIMIT 50`).bind(auth.organizationId,campus).all<{id:string;campus_id:string;name:string;revision:number;is_default:number;config_json:string}>();
  return json({layouts:rows.results.map(({config_json,...r})=>({...r,config:JSON.parse(config_json)})),defaultConfig:defaultReportPrintDesign(),canManage:auth.permissions.has("templates.manage")});
}
export async function POST(request:Request){
  const blocked=requireSameOrigin(request);if(blocked)return blocked;
  if(Number(request.headers.get("content-length"))>24000)return json({error:"Report design is too large."},400);
  const body=await request.json().catch(()=>null);if(!body||typeof body.campusId!=="string")return json({error:"Choose a report design scope."},400);
  const auth=await access(body.campusId,true);if(auth instanceof Response)return auth;
  if(typeof body.name!=="string"||!body.name.trim()||body.name.length>100||typeof body.isDefault!=="boolean")return json({error:"Enter a design name and default setting."},400);
  let config;try{config=validateReportPrintDesign(body.config);}catch(e){return json({error:(e as Error).message},400);}
  const id=typeof body.id==="string"&&body.id?body.id:crypto.randomUUID();
  const existing=await env.DB.prepare("SELECT revision,campus_id FROM report_print_layouts WHERE organization_id=?1 AND id=?2 AND report_key='fees.receivables' AND archived_at IS NULL").bind(auth.organizationId,id).first<{revision:number;campus_id:string}>();
  if(body.id&&(!existing||existing.campus_id!==body.campusId))return json({error:"Choose a design belonging to this scope, or save a copy."},403);
  if(existing&&body.revision!==existing.revision)return json({error:"This design changed. Reopen it before saving."},409);
  // Optimistic lock and default replacement run in one atomic D1 batch. A stale revision raises NOT NULL and rolls back all changes.
  const revision=existing?existing.revision+1:1;
  const lock=existing?env.DB.prepare("UPDATE report_print_layouts SET revision=CASE WHEN revision=?3 THEN revision ELSE NULL END WHERE organization_id=?1 AND id=?2").bind(auth.organizationId,id,existing.revision):null;
  const writes=[];if(lock)writes.push(lock);
  if(body.isDefault)writes.push(env.DB.prepare("UPDATE report_print_layouts SET is_default=0 WHERE organization_id=?1 AND campus_id=?2 AND report_key='fees.receivables' AND is_default=1").bind(auth.organizationId,body.campusId));
  writes.push(env.DB.prepare(`INSERT INTO report_print_layouts(id,organization_id,campus_id,report_key,name,config_json,revision,is_default,updated_by) VALUES(?1,?2,?3,'fees.receivables',?4,?5,?6,?7,?8)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,config_json=excluded.config_json,revision=excluded.revision,is_default=excluded.is_default,updated_by=excluded.updated_by,updated_at=unixepoch()*1000`).bind(id,auth.organizationId,body.campusId,body.name.trim(),JSON.stringify(config),revision,Number(body.isDefault),auth.userId));
  writes.push(env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,'report.layout.save','report_print_layout',?5,'success',?6)").bind(crypto.randomUUID(),auth.organizationId,body.campusId||null,auth.userId,id,safeMetadata({name:body.name,revision,isDefault:body.isDefault})));
  try{await env.DB.batch(writes);}catch{return json({error:"The design could not be saved. Reopen it and try again."},409);}
  return json({ok:true,id,revision});
}
