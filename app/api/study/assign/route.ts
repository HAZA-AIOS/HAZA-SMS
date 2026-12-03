import {env} from "cloudflare:workers";
import {writer,staff,verifiedTarget,targetFrom,rosterSQL,rosterBindings,textValue,error,json} from "../../../../lib/study-access";
import {findSheet} from "../../../../lib/study-worksheets";
export const dynamic="force-dynamic";
export async function POST(request:Request) {
  const who=await writer(request,"assign");if(who instanceof Response)return who;
  if(!staff(who.role)||!who.auth.permissions.has("assignments.manage"))return error("Teaching permission required.",403);
  const b=await request.json().catch(()=>null);if(!b||typeof b!=="object")return error("Enter the assignment details.");
  const t=targetFrom(k=>b[k]), checked=await verifiedTarget(who,t);
  if(!checked)return error("Choose a permitted campus, class, section and subject.",403);
  const org=who.auth.organizationId, id=textValue(b.requestId,80),wid=textValue(b.worksheetId,120);
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return error("Reopen the assignment form.");
  const s=await findSheet(org,wid);
  if(!s||s.archived_at||s.audience!=="students"||s.campus_id&&s.campus_id!==t.campusId||s.grade_id&&s.grade_id!==checked.grade_level_id)return error("Choose a student worksheet for this class.",403);
  const kind=b.kind, max=b.maxPoints==null?null:Number(b.maxPoints),due=b.dueAt?Date.parse(b.dueAt):null, instructions=textValue(b.instructions,4000);
  if(!["homework","assignment"].includes(kind)||!["students","class"].includes(b.target)||(max!==null&&(!Number.isFinite(max)||max<=0||max>10000))||(due!==null&&!Number.isFinite(due)))return error("Check the task type, due date and maximum marks.");
  const selected=b.target==="students";
  const ids=selected&&Array.isArray(b.studentIds)?[...new Set<string>(b.studentIds.map((i:unknown)=>textValue(i,80)))]:[];
  if(selected&&(!ids.length||ids.includes("")))return error("Select at least one enrolled student.");
  const binds=[...rosterBindings(org,t),Number(selected),JSON.stringify(ids)];
  const selection=rosterSQL+" AND (?6=0 OR e.student_id IN (SELECT value FROM json_each(?7)))";
  const now=Date.now();
  const retry=async()=>!!(await env.DB.prepare("SELECT t.assignment_id FROM study_tasks t JOIN assignments a ON a.id=t.assignment_id WHERE t.assignment_id=? AND t.worksheet_id=? AND t.organization_id=? AND a.created_by=?").bind(id,wid,org,who.auth.userId).first());
  if(await retry())return json({id});
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO assignments(id,organization_id,campus_id,academic_year_id,class_id,section_id,subject_id,kind,target_student_id,title,instructions,assigned_on,due_at,max_points,status,published_at,created_by,activity_type) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'published',?,?,'study_worksheet')").bind(id,org,t.campusId,t.academicYearId,t.classId,t.sectionId||null,t.subjectId,kind,ids.length===1?ids[0]:null,s.title,instructions,new Date(now).toISOString().slice(0,10),due,max??0,now,who.auth.userId),
      env.DB.prepare("INSERT INTO study_tasks(assignment_id,organization_id,worksheet_id,max_points,recipient_count) SELECT ?8,?1,?9,?10,CASE WHEN ?6=1 AND count(DISTINCT e.student_id)<>json_array_length(?7) THEN 0 ELSE count(DISTINCT e.student_id) END "+selection).bind(...binds,id,wid,max),
      env.DB.prepare("INSERT INTO study_recipients(assignment_id,student_id) SELECT DISTINCT ?8,e.student_id "+selection).bind(...binds,id),
      env.DB.prepare("INSERT INTO assignment_targets(id,organization_id,assignment_id,campus_id,class_id,section_id,student_id) SELECT lower(hex(randomblob(16))),?,?,?,?,?,student_id FROM study_recipients WHERE assignment_id=?").bind(org,id,t.campusId,t.classId,t.sectionId||null,id),
      env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES(?,?,?,?,'study.assign','assignment',?,'success')").bind(crypto.randomUUID(),org,t.campusId,who.auth.userId,id),
    ]);
  } catch(e) {
    if(await retry())return json({id});
    if(/study_task_has_recipients|recipient_count/i.test(String(e)))return error("The selected group must contain eligible enrolled students.");
    throw e;
  }
  return json({id},201);
}
