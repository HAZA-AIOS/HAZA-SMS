import {env} from "cloudflare:workers";
import {authorize} from "../../../../lib/authorization";
import {requireSameOrigin} from "../../../../lib/security";

export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{"cache-control":"private, no-store"}});
const fees=[
  {name:"Monthly Fee 2026",frequency:"monthly",amount:2000,mandatory:1},
  {name:"Annual Funds 2027",frequency:"annual",amount:5000,mandatory:0},
  {name:"Admission Fee 2027",frequency:"once",amount:2000,mandatory:0},
] as const;
type ClassRow={id:string;campus_id:string|null;name:string;grade:string|null;code:string};
type Rate={id:string;name:string;frequency:string;amount:number;mandatory:number};
type Campus={id:string;name:string;code:string};

async function readBatch() {
  const auth=await authorize("fees.manage");
  if(!auth?.organizationWide||!auth.permissions.has("settings.edit")||!auth.permissions.has("fees.financial"))
    return {error:reply({error:"Organization administrator access is required."},403)} as const;
  const org=auth.organizationId;
  const [year,campuses,categories]=await Promise.all([
    env.DB.prepare("SELECT id,name,starts_on,ends_on FROM academic_years WHERE organization_id=?1 AND is_current=1 AND status!='archived'").bind(org).first<{id:string;name:string;starts_on:string;ends_on:string}>(),
    env.DB.prepare("SELECT id,name,upper(code) code FROM campuses WHERE organization_id=?1 AND status='active' AND ((upper(code)='TMS-MAIN' AND is_main=1) OR (upper(code)='TMS-HADI' AND is_main=0)) ORDER BY is_main DESC").bind(org).all<Campus>(),
    env.DB.prepare("SELECT id,name,frequency FROM fee_categories WHERE organization_id=?1 AND status='active' ORDER BY id").bind(org).all<{id:string;name:string;frequency:string}>(),
  ]);
  if(!year||!year.starts_on.startsWith("2026-")||!year.ends_on.startsWith("2027-")||campuses.results.length!==2||!campuses.results.some(c=>c.id===auth.activeCampusId))
    return {error:reply({error:"Select Main or Hadi Campus during the 2026–27 session."},409)} as const;
  const canonical=fees.map(fee=>({fee,matches:categories.results.filter(c=>c.frequency===fee.frequency&&c.name===fee.name)}));
  if(canonical.some(c=>c.matches.length!==1)) return {error:reply({error:"The established monthly, annual and admission categories could not be uniquely verified."},409)} as const;
  const [main,hadi]=campuses.results;
  const [classes,plans,items]=await Promise.all([
    env.DB.prepare(`SELECT cl.id,cl.campus_id,cl.name,cl.code,g.name grade FROM classes cl LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id
      WHERE cl.organization_id=?1 AND cl.status='active' AND (cl.campus_id IS NULL OR cl.campus_id IN (?2,?3)) AND upper(cl.code) NOT LIKE 'DEMO-%' AND upper(cl.name) NOT LIKE 'DEMO%'
      ORDER BY coalesce(g.sort_order,cl.sort_order),cl.sort_order,cl.id`).bind(org,main.id,hadi.id).all<ClassRow>(),
    env.DB.prepare("SELECT id,campus_id,class_id FROM fee_structures WHERE organization_id=?1 AND academic_year_id=?2 AND status='active' AND (campus_id IS NULL OR campus_id IN (?3,?4)) ORDER BY id")
      .bind(org,year.id,main.id,hadi.id).all<{id:string;campus_id:string|null;class_id:string|null}>(),
    env.DB.prepare(`SELECT i.fee_structure_id structureId,c.id,c.name,c.frequency,i.amount,i.mandatory FROM fee_structure_items i
      JOIN fee_structures f ON f.id=i.fee_structure_id AND f.organization_id=i.organization_id
      JOIN fee_categories c ON c.id=i.fee_category_id AND c.organization_id=i.organization_id AND c.status='active'
      WHERE i.organization_id=?1 AND f.academic_year_id=?2 AND f.status='active' AND (f.campus_id IS NULL OR f.campus_id IN (?3,?4)) ORDER BY c.id`).bind(org,year.id,main.id,hadi.id).all<Rate & {structureId:string}>(),
  ]);
  const labels=["Reception 1","Reception 2",...Array.from({length:8},(_,i)=>`Grade ${i+1}`)];
  const rows=[];
  for(const campus of [main,hadi]){
    const scope=classes.results.filter(cls=>!cls.campus_id||cls.campus_id===campus.id);
    for(const label of labels){
      const matches=scope.filter(cls=>cls.grade===label||cls.name===label);
      if(matches.length!==1)return {error:reply({error:`${campus.name}: expected one active class for ${label}, found ${matches.length}.`},409)} as const;
      const cls=matches[0];
      const existing=plans.results.filter(plan=>plan.class_id===cls.id&&(plan.campus_id===campus.id||!plan.campus_id));
      if(existing.length>1)return {error:reply({error:`${campus.name}: multiple active fee plans for ${label}. No changes were made.`},409)} as const;
      const plan=existing[0];
      const existingItems=items.results.filter(item=>item.structureId===plan?.id);
      const additions:Rate[]=[];
      const rates:Rate[]=[];
      for(const {fee,matches} of canonical){
        // Keep the existing monthly category on Reception 1 so historical vouchers keep their references.
        const existingRates=existingItems.filter(i=>i.frequency===fee.frequency&&(
          fee.frequency==="monthly" ? /^monthly fee(?:\s|$)/i.test(i.name) :
          fee.frequency==="annual" ? /^annual (funds|charges|fee)(?:\s|$)/i.test(i.name) :
            /^admission fee(?:\s|$)/i.test(i.name)
        ));
        if(existingRates.length>1||existingRates.some(i=>i.amount!==fee.amount))
          return {error:reply({error:`${campus.name}: ${label} has a conflicting ${fee.frequency} rate. No changes were made.`},409)} as const;
        const rate=existingRates[0]??{...fee,id:matches[0].id};
        if(!existingRates.length)additions.push(rate);
        rates.push(rate);
      }
      if(plan&&!plan.campus_id&&additions.length)
        return {error:reply({error:`${label} uses a shared plan and cannot safely be changed for these two campuses only.`},409)} as const;
      rows.push({campus,cls,label,planId:plan?.id??null,rates,additions});
    }
  }
  return {auth,year,rows} as const;
}
function preview(plan:Extract<Awaited<ReturnType<typeof readBatch>>,{rows:unknown}>){
  return {year:plan.year.name,rows:plan.rows.map(row=>({campus:row.campus.name,className:row.label,planId:row.planId,
    classId:row.cls.id,rates:row.rates.map(({name,amount,frequency})=>({name,amount,frequency})),additions:row.additions.length}))};
}
async function token(data:unknown){
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(data)));
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function GET(){
  const plan=await readBatch();if(plan.error)return plan.error;
  const data=preview(plan);return reply({...data,token:await token(data)});
}
export async function POST(request:Request){
  const denied=requireSameOrigin(request);if(denied)return denied;
  const plan=await readBatch();if(plan.error)return plan.error;
  const data=preview(plan),input=await request.json().catch(()=>null);
  if(input?.token!==await token(data))return reply({error:"Fee plans changed since the preview. Refresh the preview before continuing."},409);
  const changed=plan.rows.filter(row=>!row.planId||row.additions.length);
  if(!changed.length)return reply({...data,created:0,completed:0,verified:true});
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const {organizationId:org,userId}=plan.auth;
  const commands=changed.flatMap(row=>{
    const id=row.planId??crypto.randomUUID();
    const code=`STANDARD-2627-${row.campus.code==="TMS-MAIN"?"M":"H"}-${row.label.replace("Reception ","R").replace("Grade ","G")}`;
    return [
      ...(!row.planId?[env.DB.prepare(`INSERT INTO fee_structures (id,organization_id,campus_id,academic_year_id,class_id,name,code,effective_from,due_day,status,created_by)
        VALUES (?1,?2,?3,?4,?5,?6,?7,?8,10,'active',?9)`)
        .bind(id,org,row.campus.id,plan.year.id,row.cls.id,`${row.label} Standard Fees 2026–27`,code,today,userId)]:[]),
      ...row.additions.map(rate=>env.DB.prepare(`INSERT INTO fee_structure_items (id,organization_id,fee_structure_id,fee_category_id,amount,mandatory)
        VALUES (?1,?2,?3,?4,?5,?6)`).bind(crypto.randomUUID(),org,id,rate.id,rate.amount,rate.mandatory)),
    ];
  });
  const campuses=[...new Set(changed.map(row=>row.campus.id))];
  try{
    await env.DB.batch([...commands,...campuses.map(campusId=>env.DB.prepare(`INSERT INTO audit_logs
      (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
      VALUES (?1,?2,?3,?4,'fee.structure.standardize','academic_year',?5,'success',?6)`)
      .bind(crypto.randomUUID(),org,campusId,userId,plan.year.id,JSON.stringify({classIds:changed.filter(row=>row.campus.id===campusId).map(row=>row.cls.id),monthly:2000,annual:5000,admission:2000})))]);
  }catch{return reply({error:"The batch did not save. No structures or rates were changed. Refresh the preview before retrying."},409);}
  const check=await readBatch(),created=changed.filter(row=>!row.planId).length;
  const result={created,completed:changed.length-created,verified:!check.error&&check.rows.every(row=>row.planId&&!row.additions.length)};
  return reply(check.error?result:{...preview(check),...result});
}
