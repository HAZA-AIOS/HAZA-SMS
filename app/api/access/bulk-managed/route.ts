import type {D1PreparedStatement} from "@cloudflare/workers-types";
import {env} from "cloudflare:workers";
import {authorize} from "../../../../lib/authorization";
import {derivePassword,normalizeUsername,randomTemporaryPassword,sha256} from "../../../../lib/managed-auth";
import {enforceRateLimit,requireSameOrigin} from "../../../../lib/security";
import {isolateDuplicateParents,isolateDuplicateStaff,kinds,nameKey,strongNationalId,type BulkPerson,type PersonKind} from "../../../../lib/bulk-managed-roster";
import {nextFamilyUsername} from "../../../../lib/family-username";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"private, no-store"}});
type Campus={id:string;name:string;code:string};
type Auth=NonNullable<Awaited<ReturnType<typeof authorize>>>;
type Student={id:string;name:string;reference:string;campus_id:string;existing:number};
type ParentRow={id:string;name:string;reference:string|null;campus_id:string;student_id:string;email:string|null;national_id:string|null;existing:number;primary_link:number};
type Staff={id:string;name:string;reference:string;campus_id:string;email:string|null;father_name:string|null;joined_on:string;national_id:string|null;staff_category:string;existing:number;has_salary:number};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const validExclusions=(value:unknown):string[]=>Array.isArray(value)?[...new Set(value.filter((v):v is string=>typeof v==="string"&&/^[a-z0-9_-]{4,45}$/i.test(v)).map(v=>v.toUpperCase()))].slice(0,20).sort():[];
const ACTIVE_STUDENTS=`
 SELECT s.id,trim(s.first_name||' '||coalesce(s.last_name,'')) name,s.admission_number reference,e.campus_id
 FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND e.status='active'
 JOIN academic_years y ON y.id=e.academic_year_id AND y.organization_id=s.organization_id AND y.is_current=1 AND y.status!='archived'
 LEFT JOIN classes cl ON cl.id=e.class_id AND cl.organization_id=s.organization_id
 WHERE s.organization_id=?1 AND s.enrollment_status='active' AND e.campus_id IN (?2,?3)
 AND upper(s.admission_number) NOT LIKE '%DEMO%' AND upper(coalesce(cl.code,'')) NOT LIKE 'DEMO-%'`;

async function roster(auth:Auth,exclude:string[]) {
 const org=auth.organizationId;
 const campuses=(await env.DB.prepare("SELECT id,name,upper(code) code FROM campuses WHERE organization_id=?1 AND status='active' AND ((upper(code)='TMS-MAIN' AND is_main=1) OR (upper(code)='TMS-HADI' AND is_main=0)) ORDER BY is_main DESC")
  .bind(org).all<Campus>()).results;
 if(campuses.length!==2||!campuses.every(c=>auth.allowedCampusIds.has(c.id)))return {error:"The two active campus scopes could not be verified."} as const;
 const [main,hadi]=campuses,bindings=[org,main.id,hadi.id] as const;
 const [years,students,parents,staff,existingEmails,roles,usernames]=await Promise.all([
  env.DB.prepare("SELECT id,name FROM academic_years WHERE organization_id=?1 AND is_current=1 AND status!='archived'").bind(org).all<{id:string;name:string}>(),
  env.DB.prepare(`WITH enrolled AS (${ACTIVE_STUDENTS}) SELECT x.*,EXISTS(SELECT 1 FROM managed_accounts a WHERE a.organization_id=?1 AND a.student_id=x.id) existing FROM enrolled x ORDER BY x.campus_id,x.reference,x.id`).bind(...bindings).all<Student>(),
  env.DB.prepare(`WITH enrolled AS (${ACTIVE_STUDENTS})
   SELECT g.id,trim(g.first_name||' '||coalesce(g.last_name,'')) name,f.family_code reference,g.email,g.national_id,
    x.campus_id,x.id student_id,sg.is_primary primary_link,EXISTS(SELECT 1 FROM managed_accounts a WHERE a.organization_id=?1 AND a.guardian_id=g.id) existing
   FROM enrolled x JOIN student_guardians sg ON sg.student_id=x.id AND (sg.receives_academic=1 OR sg.receives_financial=1)
   JOIN guardians g ON g.id=sg.guardian_id AND g.organization_id=?1 AND g.status='active'
   LEFT JOIN families f ON f.id=g.family_id AND f.organization_id=g.organization_id ORDER BY g.id,x.campus_id,x.id`).bind(...bindings).all<ParentRow>(),
  env.DB.prepare(`SELECT s.id,trim(s.first_name||' '||coalesce(s.last_name,'')) name,s.employee_number reference,s.campus_id,s.email,s.father_name,s.joined_on,s.national_id,s.staff_category,
    EXISTS(SELECT 1 FROM managed_accounts a WHERE a.organization_id=?1 AND a.staff_id=s.id) existing,
    EXISTS(SELECT 1 FROM staff_salary_assignments sa WHERE sa.organization_id=?1 AND sa.staff_id=s.id AND sa.status='active' AND sa.campus_id=s.campus_id) has_salary
   FROM staff s WHERE s.organization_id=?1 AND s.campus_id IN (?2,?3) AND s.status='active' AND upper(s.employee_number) NOT LIKE '%DEMO%' ORDER BY s.campus_id,s.employee_number,s.id`)
   .bind(...bindings).all<Staff>(),
  env.DB.prepare("SELECT lower(trim(u.email)) email FROM organization_memberships m JOIN users u ON u.id=m.user_id WHERE m.organization_id=?1 AND u.email NOT LIKE '%@managed.haza-sms.invalid'").bind(org).all<{email:string}>(),
  env.DB.prepare(`SELECT r.id,r.key,r.scope,group_concat(p.code,',') codes FROM roles r LEFT JOIN role_permissions rp ON rp.role_id=r.id LEFT JOIN permissions p ON p.id=rp.permission_id
   WHERE r.organization_id=?1 AND r.key IN ('student','parent','teacher','staff') GROUP BY r.id`).bind(org).all<{id:string;key:string;scope:string;codes:string|null}>(),
  env.DB.prepare("SELECT lower(username) username FROM managed_accounts WHERE organization_id=?1").bind(org).all<{username:string}>(),
 ]);
 if(years.results.length!==1)return {error:"Select exactly one current academic year before provisioning accounts."} as const;
 if(roles.results.length!==4||roles.results.some(r=>!r.codes||r.scope==="organization"||r.codes.split(",").some(code=>!auth.permissions.has(code))))
   return {error:"The four limited account roles or their assignable permissions could not be verified."} as const;
 const schoolEmails=new Set(existingEmails.results.map(x=>x.email)),seenStudents=new Map<string,BulkPerson>();
 for(const s of students.results){
  const duplicate=seenStudents.get(s.id);
  if(duplicate){if(duplicate.campusId!==s.campus_id)duplicate.held="More than one active campus enrollment";continue;}
  seenStudents.set(s.id,{id:s.id,name:s.name,reference:s.reference,kind:"student",role:"student",campusId:s.campus_id,campusIds:[s.campus_id],existing:Boolean(s.existing)});
 }
 const byParent=new Map<string,ParentRow[]>(),childIds=new Map<string,Set<string>>();
 for(const row of parents.results){
  const a=byParent.get(row.id)??[];a.push(row);byParent.set(row.id,a);
  const ids=childIds.get(row.id)??new Set<string>();ids.add(row.student_id);childIds.set(row.id,ids);
 }
 const guardians:BulkPerson[]=[];
 for(const [id,rows] of byParent){
   const head=rows[0],campusIds=[...new Set(rows.map(r=>r.campus_id))];
   const score=(cid:string)=>rows.filter(row=>row.campus_id===cid).reduce((sum,row)=>sum+1+Number(row.primary_link)*10,0);
   campusIds.sort((a,b)=>score(b)-score(a)||Number(b===main.id)-Number(a===main.id)||a.localeCompare(b));
   const nationalId=strongNationalId(head.national_id);
   const identity=nationalId&&nameKey(head.name)?nameKey(head.name)+":"+nationalId:undefined;
   guardians.push({id,name:head.name,reference:head.reference,kind:"parent",role:"parent",campusId:campusIds[0],campusIds,existing:Boolean(head.existing||head.email&&schoolEmails.has(nameKey(head.email))),identity});
 }
 const rosterStaff:BulkPerson[]=staff.results.map(s=>{
   const father=nameKey(s.father_name),name=nameKey(s.name),national=strongNationalId(s.national_id);
   const identity=father&&s.joined_on?name+":"+father+":"+s.joined_on:national?name+":"+national:undefined;
   return {id:s.id,name:s.name,reference:s.reference,kind:"staff",role:s.staff_category==="teaching"?"teacher":"staff",campusId:s.campus_id,campusIds:[s.campus_id],
    existing:Boolean(s.existing||s.email&&schoolEmails.has(nameKey(s.email))),identity,preferred:Boolean(s.has_salary),
    ...(exclude.includes(s.reference.toUpperCase())?{held:"Current-staff roster exception"}:{})};
 });
 const people=[...seenStudents.values(),...isolateDuplicateParents(guardians,childIds),...isolateDuplicateStaff(rosterStaff)]
  .filter(person=>!auth.activeCampusId || person.campusId===auth.activeCampusId)
  .sort((a,b)=>campuses.findIndex(c=>c.id===a.campusId)-campuses.findIndex(c=>c.id===b.campusId)||kinds.indexOf(a.kind)-kinds.indexOf(b.kind)||a.id.localeCompare(b.id));
 for(const p of people)if(!p.name.trim())p.held="Missing name on official record";
 const pending=people.filter(p=>!p.existing&&!p.held);
 const digest=await sha256(JSON.stringify({org,campus:auth.activeCampusId??null,actor:auth.userId,year:years.results[0].id,exclude,roles:roles.results.map(r=>[r.key,r.id,r.codes]),pending:pending.map(p=>[p.id,p.name,p.reference,p.role,p.campusIds])}));
 return {campuses:campuses.filter(c=>!auth.activeCampusId||c.id===auth.activeCampusId),year:years.results[0].name,people,pending,digest,roles:new Map(roles.results.map(r=>[r.key,r.id])),usernames:new Set(usernames.results.map(u=>u.username))} as const;
}
type Plan=Extract<Awaited<ReturnType<typeof roster>>,{pending:unknown}>;
async function report(auth:Auth,plan:Plan,runId:string){
 const created=runId?(await env.DB.prepare(`SELECT l.campus_id,json_extract(l.metadata_json,'$.kind') kind,count(*) n FROM audit_logs l
  JOIN managed_accounts a ON a.id=l.entity_id AND a.organization_id=l.organization_id
  JOIN organization_memberships om ON om.user_id=a.user_id AND om.organization_id=a.organization_id AND om.status='active'
  JOIN users u ON u.id=a.user_id AND u.status='active'
  JOIN membership_roles mr ON mr.membership_id=om.id AND mr.campus_id=l.campus_id
  JOIN roles r ON r.id=mr.role_id AND r.key=json_extract(l.metadata_json,'$.role')
  WHERE l.organization_id=?1 AND l.actor_user_id=?2 AND l.action='account.bulk_create' AND json_extract(l.metadata_json,'$.runId')=?3 GROUP BY l.campus_id,kind`)
  .bind(auth.organizationId,auth.userId,runId).all<{campus_id:string;kind:PersonKind;n:number}>()).results:[];
 return {year:plan.year,token:plan.digest,remaining:plan.pending.length,runId,
  rows:plan.campuses.flatMap(c=>kinds.map(kind=>{
    const own=plan.people.filter(p=>p.campusId===c.id&&p.kind===kind),newAccounts=created.find(x=>x.campus_id===c.id&&x.kind===kind)?.n??0;
    return {campus:c.name,kind,eligible:own.length,existing:own.filter(p=>p.existing).length-newAccounts,pending:own.filter(p=>!p.existing&&!p.held).length,
     held:own.filter(p=>!p.existing&&p.held).length,created:newAccounts};
  })),
  sharedParents:plan.people.filter(p=>p.kind==="parent"&&p.campusIds.length>1&&!p.held).length,
  exceptions:plan.people.filter(p=>!p.existing&&p.held).map(p=>({campus:plan.campuses.find(c=>c.id===p.campusId)?.name,kind:p.kind,reason:p.held,...(p.kind==="staff"?{reference:p.reference}: {})})),
 };
}
const access=async()=>{const a=await authorize("users.create");return a?.organizationWide&&!a.personalParent&&!a.personalStudent&&!a.personalStaff?a:null;};
export async function GET(request:Request){
 const auth=await access();if(!auth)return reply({error:"Organization-wide account creation permission is required."},403);
 const query=new URL(request.url).searchParams,runId=query.get("runId")||"",plan=await roster(auth,validExclusions(query.getAll("exclude")));
 if(plan.error)return reply({error:plan.error},409);
 return reply(await report(auth,plan,uuid.test(runId)?runId:""));
}
export async function POST(request:Request){
 const sameOrigin=requireSameOrigin(request);if(sameOrigin)return sameOrigin;
 const auth=await access();if(!auth)return reply({error:"Organization-wide account creation permission is required."},403);
 if(!await enforceRateLimit(auth,"users.bulk-managed",72,300))return reply({error:"Please wait before resuming account creation."},429);
 const body=await request.json().catch(()=>null),runId=String(body?.runId||"");
 if(!uuid.test(runId))return reply({error:"Start a new account creation run from the reviewed preview."},400);
 const excludes=validExclusions(body?.exclude),plan=await roster(auth,excludes);
 if(plan.error)return reply({error:plan.error},409);
 if(body?.token!==plan.digest)return reply({error:"The active roster or accounts changed. Refresh the preview to continue safely."},409);
 if(!plan.pending.length)return reply(await report(auth,plan,runId));
 const selected=plan.pending.slice(0,12);
 const prepared=selected.map(p=>{
   const key=p.id.toLowerCase().replace(/[^a-z0-9]/g,"").slice(0,16);
   if (p.kind === "parent") {
     const campus = plan.campuses.find(c => c.id === p.campusId)!;
     return {person:p, username:nextFamilyUsername(campus.code, plan.usernames), accountId:crypto.randomUUID(),userId:crypto.randomUUID(),membershipId:crypto.randomUUID()};
   }
   const official=normalizeUsername(p.reference||"");
   let username=official.length>=3?official:p.kind+"-"+key;
   let suffix=1;
   while(plan.usernames.has(username))username=official.slice(0,27)+"-"+key+"-"+suffix++;
   plan.usernames.add(username);
   return {person:p,username,accountId:crypto.randomUUID(),userId:crypto.randomUUID(),membershipId:crypto.randomUUID()};
 });
 const starters = prepared.map(() => randomTemporaryPassword());
 const hashes = await Promise.all(starters.map(password => derivePassword(password)));
 const check=await roster(auth,excludes);
 if(check.error||check.digest!==plan.digest)return reply({error:"The roster changed during preparation. Refresh and resume."},409);
 const org=auth.organizationId;
 const statements:D1PreparedStatement[]=prepared.flatMap(({person:p,username,accountId,userId,membershipId},i)=>{
  const roleId=plan.roles.get(p.role)!,password=hashes[i];
  return [
   env.DB.prepare("INSERT INTO users(id,email,display_name,status) VALUES (?1,?2,?3,'active')").bind(userId,`${userId}@managed.haza-sms.invalid`,p.name),
   env.DB.prepare("INSERT INTO organization_memberships(id,organization_id,user_id,status,joined_at) VALUES (?1,?2,?3,'active',unixepoch()*1000)").bind(membershipId,org,userId),
   env.DB.prepare("INSERT INTO membership_roles(membership_id,role_id,campus_id,assigned_by) VALUES (?1,?2,?3,?4)").bind(membershipId,roleId,p.campusId,auth.userId),
   ...p.campusIds.map(id=>env.DB.prepare("INSERT INTO campus_memberships(membership_id,campus_id) VALUES (?1,?2)").bind(membershipId,id)),
   env.DB.prepare("INSERT INTO managed_accounts(id,organization_id,user_id,username,account_type,student_id,guardian_id,staff_id,password_hash,password_salt,password_iterations,must_change_password,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,1,?12)")
    .bind(accountId,org,userId,username,p.kind,p.kind==="student"?p.id:null,p.kind==="parent"?p.id:null,p.kind==="staff"?p.id:null,password.hash,password.salt,password.iterations,auth.userId),
   env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'account.bulk_create','managed_account',?5,'success',?6)")
    .bind(crypto.randomUUID(),org,p.campusId,auth.userId,accountId,JSON.stringify({runId,kind:p.kind,role:p.role})),
  ];
 });
 try{await env.DB.batch(statements);}catch{return reply({error:"This batch was not written. Refresh the roster and resume; completed batches are safe."},409);}
 const verified=await roster(auth,excludes);
 return verified.error?reply({error:"The batch was written, but roster verification needs a refresh."},409):reply({...await report(auth,verified,runId),familyStarters:prepared.flatMap((account,i)=>account.person.kind==="parent"?[{username:account.username,password:starters[i]}]:[])});
}
