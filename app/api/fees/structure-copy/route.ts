import {env} from "cloudflare:workers";
import {authorize} from "../../../../lib/authorization";
import {requireSameOrigin} from "../../../../lib/security";
import {planCampusFeeCopy,type CopyClass,type CopyStructure,type CopyFeeItem} from "../../../../lib/fee-structure-copy";

export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"private, no-store"}});

async function readPlan() {
  const auth=await authorize("fees.manage");
  if(!auth?.organizationWide || !auth.permissions.has("settings.edit") || !auth.permissions.has("fees.financial")) {
    return {error:reply({error:"Organization administrator access is required."},403)} as const;
  }
  const org=auth.organizationId;
  const target=await env.DB.prepare("SELECT id,name FROM campuses WHERE organization_id=?1 AND upper(code)='TMS-HADI' AND status='active' AND is_main=0")
    .bind(org).first<{id:string;name:string}>();
  if(!target || auth.activeCampusId!==target.id) return {error:reply({error:"Select Hadi Campus before copying fee structures."},400)} as const;
  const [source,years]=await Promise.all([
    env.DB.prepare("SELECT id,name FROM campuses WHERE organization_id=?1 AND upper(code)='TMS-MAIN' AND status='active' AND is_main=1").bind(org).first<{id:string;name:string}>(),
    env.DB.prepare("SELECT id,name FROM academic_years WHERE organization_id=?1 AND status!='archived' ORDER BY is_current DESC,starts_on DESC,id").bind(org).all<{id:string;name:string}>(),
  ]);
  if(!source||!years.results.length) return {error:reply({error:"The active Main Campus or an academic year could not be verified."},409)} as const;
  const [classes,structureRows,itemRows]=await Promise.all([
    env.DB.prepare("SELECT id,campus_id,code,name,grade_level_id,academic_year_id FROM classes WHERE organization_id=?1 AND (campus_id IS NULL OR campus_id IN (?2,?3)) AND status='active'")
      .bind(org,source.id,target.id).all<CopyClass>(),
    env.DB.prepare("SELECT f.id,f.campus_id,f.class_id,f.code,f.name,f.effective_from,f.due_day,f.status,f.academic_year_id FROM fee_structures f JOIN academic_years y ON y.id=f.academic_year_id AND y.organization_id=f.organization_id AND y.status!='archived' WHERE f.organization_id=?1 AND (f.campus_id IS NULL OR f.campus_id IN (?2,?3)) ORDER BY f.name,f.id")
      .bind(org,source.id,target.id).all<Omit<CopyStructure,"items"> & {academic_year_id:string}>(),
    env.DB.prepare(`SELECT i.fee_structure_id structureId,i.fee_category_id categoryId,c.name,c.frequency,i.amount,i.mandatory
      FROM fee_structure_items i JOIN fee_structures f ON f.id=i.fee_structure_id AND f.organization_id=i.organization_id
      JOIN fee_categories c ON c.id=i.fee_category_id AND c.organization_id=i.organization_id
      JOIN academic_years y ON y.id=f.academic_year_id AND y.organization_id=f.organization_id AND y.status!='archived'
      WHERE i.organization_id=?1 AND (f.campus_id IS NULL OR f.campus_id IN (?2,?3)) ORDER BY c.name,c.id`)
      .bind(org,source.id,target.id).all<CopyFeeItem & {structureId:string}>(),
  ]);
  const structureItems=new Map<string,CopyFeeItem[]>();
  for(const {structureId,...item} of itemRows.results) {
    const group=structureItems.get(structureId)??[];group.push(item);structureItems.set(structureId,group);
  }
  const rows=years.results.flatMap(year=>planCampusFeeCopy(source.id,target.id,year.id,classes.results,
    structureRows.results.filter(row=>row.academic_year_id===year.id).map(row=>({...row,items:structureItems.get(row.id)??[]}))
  ).map(row=>({...row,yearId:year.id,year:year.name})));
  return {auth,source,target,rows} as const;
}
const publicPlan=(p:Extract<Awaited<ReturnType<typeof readPlan>>,{rows:unknown}>)=>({
  source:p.source.name,target:p.target.name,rows:p.rows,
});
async function planToken(plan:ReturnType<typeof publicPlan>) {
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(plan)));
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function GET() {
  const plan=await readPlan(); if(plan.error)return plan.error;
  const data=publicPlan(plan);
  return reply({...data,token:await planToken(data)});
}
export async function POST(request:Request) {
  const same=requireSameOrigin(request);if(same)return same;
  const plan=await readPlan();if(plan.error)return plan.error;
  const data=publicPlan(plan),body=await request.json().catch(()=>null);
  if(body?.token!==await planToken(data))return reply({error:"The fee setup changed. Preview the current structures again before copying."},409);
  const copies=plan.rows.filter(row=>row.status==="copy");
  if(!copies.length)return reply({...data,copied:0});
  if(copies.length>70)return reply({error:"The preview contains too many plans for one safe copy."},409);
  const commands=copies.flatMap(row=>{
    const id=crypto.randomUUID();
    return [
      env.DB.prepare("INSERT INTO fee_structures (id,organization_id,campus_id,academic_year_id,class_id,name,code,effective_from,due_day,status,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,'active',?10)")
        .bind(id,plan.auth.organizationId,plan.target.id,row.yearId,row.targetClassId,row.name,row.code,row.effectiveFrom,row.dueDay,plan.auth.userId),
      env.DB.prepare("INSERT INTO fee_structure_items (id,organization_id,fee_structure_id,fee_category_id,amount,mandatory) SELECT lower(hex(randomblob(16))),organization_id,?1,fee_category_id,amount,mandatory FROM fee_structure_items WHERE organization_id=?2 AND fee_structure_id=?3")
        .bind(id,plan.auth.organizationId,row.sourceId),
    ];
  });
  try{
    await env.DB.batch([...commands,
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'fee.structure.copy','campus',?5,'success',?6)")
        .bind(crypto.randomUUID(),plan.auth.organizationId,plan.target.id,plan.auth.userId,plan.target.id,JSON.stringify({sourceCampusId:plan.source.id,sourceStructureIds:copies.map(row=>row.sourceId)}))]);
  }catch{
    return reply({error:"The copy did not complete. No fee structures were created. Refresh the preview and check for a duplicate code."},409);
  }
  const verified=await readPlan();
  if(verified.error)return reply({copied:copies.length,verified:false});
  return reply({...publicPlan(verified),copied:copies.length,verified:copies.every(copy=>verified.rows.some(row=>row.sourceId===copy.sourceId && row.status==="matched"))});
}
