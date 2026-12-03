import type {ReadableStream as WorkerStream} from "@cloudflare/workers-types";
import {env} from "cloudflare:workers";
import {actor,writer,children,childFor,staff,campusIds,campusOK,checkFile,error,json,page,PAGE,offsetOf,textValue,targetFrom,verifiedTarget,rosterSQL,rosterBindings} from "../../../lib/study-access";
import {catalog} from "../../../lib/study-worksheets";
import {teachingScopes} from "../../../lib/teaching-scope";
export const dynamic="force-dynamic";
export async function GET(request:Request) {
  const who=await actor();
  if(!who)return error("School account access is required.",403);
  const {auth,role}=who, p=new URL(request.url).searchParams,mode=p.get("mode")||"catalog";
  if(mode==="options") {
    const base={role,canAssign:staff(role)&&auth.permissions.has("assignments.manage"),activeCampusId:auth.activeCampusId,schoolWide:auth.organizationWide,teacherScoped:role==="teacher"};
    if(!staff(role)) return json({...base,children:role==="parent"?await children(auth):[],campuses:[],grades:[],teaching:[],classes:[],sections:[],years:[],subjects:[]});
    const org=auth.organizationId, campuses=auth.campuses.filter(c=>campusIds(auth).includes(c.id));
    const scopes=role==="teacher"?(await teachingScopes(env.DB,auth)).filter(s=>campuses.some(c=>c.id===s.campus_id)):[];
    const campusJSON=JSON.stringify(campuses.map(c=>c.id));
    const [grades,classes,sections,years,subjects]=await Promise.all([
      env.DB.prepare("SELECT id,name FROM grade_levels WHERE organization_id=? AND status='active' ORDER BY sort_order,name").bind(org).all(),
      env.DB.prepare("SELECT c.id,c.campus_id,c.academic_year_id,c.grade_level_id,CASE WHEN g.name IS NULL THEN c.name ELSE g.name||' — '||c.name END name FROM classes c LEFT JOIN grade_levels g ON g.organization_id=c.organization_id AND g.id=c.grade_level_id WHERE c.organization_id=? AND c.status='active' AND (c.campus_id IS NULL OR c.campus_id IN (SELECT value FROM json_each(?))) ORDER BY g.sort_order,c.sort_order,c.name").bind(org,campusJSON).all(),
      env.DB.prepare("SELECT id,class_id,campus_id,name FROM sections WHERE organization_id=? AND status='active' AND campus_id IN (SELECT value FROM json_each(?)) ORDER BY name").bind(org,campusJSON).all(),
      env.DB.prepare("SELECT id,name,is_current FROM academic_years WHERE organization_id=? AND status='active' ORDER BY is_current DESC,starts_on DESC").bind(org).all(),
      env.DB.prepare("SELECT id,name FROM subjects WHERE organization_id=? AND status='active' AND (campus_id IS NULL OR campus_id IN (SELECT value FROM json_each(?))) ORDER BY name").bind(org,campusJSON).all()
    ]);
    const scoped=(rows:Record<string,unknown>[],key:string)=>role==="teacher"?rows.filter(r=>scopes.some(s=>s[key]===r.id)):rows;
    return json({...base,campuses,grades:grades.results,teaching:scopes,classes:scoped(classes.results,"class_id"),sections:role==="teacher"?sections.results.filter(r=>scopes.some(s=>s.class_id===r.class_id&&s.campus_id===r.campus_id&&(!s.section_id||s.section_id===r.id))):sections.results,years:scoped(years.results,"academic_year_id"),subjects:scoped(subjects.results,"subject_id")});
  }
  const q=textValue(p.get("q"),120),offset=offsetOf(p.get("offset"));
  if(mode==="roster"){
    const t=targetFrom(k=>p.get(k));
    if(!await verifiedTarget(who,t))return error("Choose a class and subject you teach.",403);
    const rows=await env.DB.prepare("SELECT DISTINCT s.id,trim(s.first_name||' '||coalesce(s.last_name,''))||' · '||s.admission_number name "+rosterSQL+" AND instr(lower(s.first_name||' '||coalesce(s.last_name,'')||' '||s.admission_number),lower(?6))>0 ORDER BY name,s.id LIMIT ?7 OFFSET ?8").bind(...rosterBindings(auth.organizationId,t),q,PAGE+1,offset).all();
    return page(rows.results,"students");
  }
  const child=staff(role)?null:await childFor(who,p.get("childId")||"");
  if(!staff(role)&&!child)return error("Select an enrolled child with academic access.",403);
  const {rows,filters}=await catalog(who,child,q,offset,textValue(p.get("course")),textValue(p.get("chapter")),textValue(p.get("level")));
  return json({worksheets:rows.slice(0,PAGE).map(r=>({...r,has_key:staff(role)?r.has_key:0})),hasMore:rows.length>PAGE,filters});
}

export async function POST(request:Request) {
  const who=await writer(request,"upload"); if(who instanceof Response)return who;
  if(who.role!=="manager")return error("Library management permission is required.",403);
  if(Number(request.headers.get("content-length"))>51*1024*1024)return error("Select files of up to 25 MB each.",413);
  const f=await request.formData().catch(()=>null); if(!f)return error("Choose a worksheet file.");
  const title=textValue(f.get("title")),course=textValue(f.get("course")),chapter=textValue(f.get("chapter")),skill=textValue(f.get("skill")),level=textValue(f.get("level"),80),language=textValue(f.get("language"),60);
  const grade=textValue(f.get("gradeId"),80), campus=textValue(f.get("campusId"),80), audience=textValue(f.get("audience")),pages=Number(f.get("pageCount")||1);
  if(!title||!course||!chapter||!skill||!level||!language||!["students","teachers"].includes(audience)||!Number.isInteger(pages)||pages<1||pages>1000)return error("Enter the worksheet details and a valid page count.");
  if(campus?!campusOK(who.auth,campus):!who.auth.organizationWide)return error("Choose a permitted campus.",403);
  if(grade&&!await env.DB.prepare("SELECT id FROM grade_levels WHERE id=? AND organization_id=? AND status='active'").bind(grade,who.auth.organizationId).first())return error("Choose an active grade.");
  const file=await checkFile(f.get("file"),"any"), rawKey=f.get("key"), key=await checkFile(rawKey,"any");
  if(!file || (rawKey instanceof File && rawKey.size>0 && !key))return error("Choose nonempty files of up to 25 MB each.");
  const id=crypto.randomUUID(), prefix="organizations/"+who.auth.organizationId+"/study/"+id+"/",pdf=prefix+"worksheet-"+encodeURIComponent(file.name.replace(/[\/\\\x00-\x1f]/g,"_").slice(-180)||"file"),answer=key?prefix+"teacher-key-"+encodeURIComponent(key.name.replace(/[\/\\\x00-\x1f]/g,"_").slice(-180)||"file"):null;
  try {
    await env.BUCKET.put(pdf,file.stream() as unknown as WorkerStream,{httpMetadata:{contentType:file.type||"application/octet-stream"}});
    if(key&&answer)await env.BUCKET.put(answer,key.stream() as unknown as WorkerStream,{httpMetadata:{contentType:key.type||"application/octet-stream"}});
    await env.DB.prepare("INSERT INTO study_worksheets(id,organization_id,campus_id,grade_id,title,course,chapter,skill,level,language,audience,pages,file_key,answer_key,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(id,who.auth.organizationId,campus||null,grade||null,title,course,chapter,skill,level,language,audience,pages,pdf,answer,who.auth.userId,Date.now()).run();
  } catch(e) {await env.BUCKET.delete(answer?[pdf,answer]:[pdf]);throw e;}
  return json({id},201);
}
export async function DELETE(request:Request) {
  const who=await writer(request,"archive");if(who instanceof Response)return who;
  if(who.role!=="manager")return error("Permission denied.",403);
  const id=new URL(request.url).searchParams.get("id")||"";
  const item=await env.DB.prepare("SELECT campus_id FROM study_worksheets WHERE organization_id=? AND id=?").bind(who.auth.organizationId,id).first<{campus_id:string|null}>();
  if(!item||(item.campus_id?!campusOK(who.auth,item.campus_id):!who.auth.organizationWide))return error("Worksheet unavailable.",404);
  await env.DB.prepare("UPDATE study_worksheets SET archived_at=coalesce(archived_at,?) WHERE organization_id=? AND id=?").bind(Date.now(),who.auth.organizationId,id).run();
  return json({ok:true});
}
