import {env} from "cloudflare:workers";
import {actor,writer,staff,checkFile,error,json,page,PAGE,offsetOf,textValue} from "../../../../lib/study-access";
import {workRows} from "../../../../lib/study-work";
export const dynamic="force-dynamic";
export async function GET(request:Request) {
  const who=await actor(); if(!who)return error("School account access is required.",403);
  const p=new URL(request.url).searchParams;
  if(p.get("mode")==="history") {
    const assignment=textValue(p.get("assignmentId"),80),student=textValue(p.get("studentId"),80);
    if(!assignment||!student)return error("Select a student’s work.");
    const [r]=await workRows(who,p.get("childId")||"",{assignment,student,limit:1});
    if(!r)return error("Work history unavailable.",404);
    const events=await env.DB.prepare("SELECT revision,action,score,feedback,created_at FROM study_work_events WHERE assignment_id=? AND student_id=? ORDER BY revision DESC LIMIT ? OFFSET ?")
      .bind(assignment,student,PAGE+1,offsetOf(p.get("offset"))).all();
    return page(events.results,"events");
  }
  const rows=await workRows(who,p.get("childId")||"",{assignment:textValue(p.get("assignmentId"),80),kind:textValue(p.get("kind"),20),q:textValue(p.get("q"),120),offset:offsetOf(p.get("offset")),limit:PAGE+1});
  return page(rows,"rows");
}
export async function POST(request:Request) {
  const who=await writer(request,"work");if(who instanceof Response)return who;
  if(who.role==="parent" || staff(who.role)&&!who.auth.permissions.has("assignments.manage"))return error("This account has read-only access.",403);
  if(Number(request.headers.get("content-length"))>11*1024*1024)return error("The file limit is 10 MB.",413);
  const f=await request.formData().catch(()=>null);if(!f)return error("Enter the work details.");
  const id=textValue(f.get("assignmentId"),80),studentId=textValue(f.get("studentId"),80),action=textValue(f.get("action"),20);
  if(!id||!studentId)return error("Choose a student and assignment.");
  const own=who.role==="student",handoff=action==="submit"||action==="paper";
  if(own?(action!=="submit"||studentId!==who.auth.linkedStudentId):!staff(who.role)||!["paper","release","return"].includes(action))return error("This action is unavailable.",403);
  const [r]=await workRows(who,own?studentId:"",{assignment:id,student:studentId,limit:1});
  if(!r)return error("Assigned work unavailable.",404);
  const version=Number(f.get("version"));
  if(!f.has("version")||r.updated_at!==version)return error("This record has changed. Reopen it to see the latest work.",409);
  if(handoff && (!["assigned","returned"].includes(r.status)||r.assignment_status!=="published"))return error("This assignment is not accepting work.",409);
  if(!handoff && (!r.submission_id||!(action==="return"?["submitted","marked"]:["submitted","marked","returned"]).includes(r.status)))return error("Review the current hand-in before continuing.",409);
  const feedback=textValue(f.get("feedback"),3000), value=f.get("score");
  const score=action==="release"&&r.max_points!==null&&value!==null&&String(value).trim()!==""?Number(value):null;
  if(action==="release"&&r.max_points!==null&&(score===null||!Number.isFinite(score)||score<0||score>r.max_points))return error("Enter marks between zero and the assignment maximum.");
  if(action==="return"&&!feedback)return error("Explain the correction the student should make.");
  const file=action==="submit"?await checkFile(f.get("file"),true):null;
  if(action==="submit"&&!file)return error("Choose a PDF, JPEG or PNG up to 10 MB.");
  const now=Date.now(),org=who.auth.organizationId,uid=who.auth.userId,rev=version+1,sub=handoff?crypto.randomUUID():r.submission_id!;
  const key=file?"organizations/"+org+"/study/responses/"+sub+"/"+crypto.randomUUID():null;
  const db=env.DB, statements=[];
  if(handoff){
    statements.push(db.prepare(`INSERT INTO assignment_submissions(id,organization_id,assignment_id,student_id,attempt_no,status,submitted_at,is_late,created_at,updated_at)
      SELECT ?,?,?,?,coalesce(max(attempt_no),0)+1,'submitted',?,?,?,? FROM assignment_submissions WHERE assignment_id=? AND student_id=? AND organization_id=?`).bind(sub,org,id,studentId,now,Number(!!r.due_at&&now>r.due_at),now,now,id,studentId,org));
  }else{
    statements.push(db.prepare("UPDATE assignment_submissions SET status=?,score=?,teacher_feedback=?,feedback_by=?,feedback_at=?,returned_at=?,resubmission_allowed=?,updated_at=? WHERE id=? AND organization_id=?").bind(action==="return"?"returned":"accepted",score,feedback||null,uid,now,action==="return"?now:null,Number(action==="return"),now,sub,org));
  }
  if(action==="release"&&score!==null&&r.max_points!==null) {
    const pct=Math.round(10000*score/r.max_points)/100;
    statements.push(db.prepare(`INSERT INTO lms_gradebook_entries(id,organization_id,assignment_id,student_id,submission_id,raw_score,percentage,status,graded_by,graded_at,published_at,updated_at)
      VALUES(?,?,?,?,?,?,?,'published',?,?,?,?) ON CONFLICT(organization_id,assignment_id,student_id) DO UPDATE SET submission_id=excluded.submission_id,raw_score=excluded.raw_score,percentage=excluded.percentage,letter_grade=NULL,override_score=NULL,override_reason=NULL,status='published',graded_by=excluded.graded_by,graded_at=excluded.graded_at,published_at=excluded.published_at,updated_at=excluded.updated_at`).bind(crypto.randomUUID(),org,id,studentId,sub,score,pct,uid,now,now,now));
  }else if(action==="return"){
    statements.push(db.prepare("UPDATE lms_gradebook_entries SET status='draft',published_at=NULL,updated_at=? WHERE organization_id=? AND assignment_id=? AND student_id=?").bind(now,org,id,studentId));
  }
  // The unique event revision rolls the entire batch back if another user changed this same response.
  statements.push(db.prepare("INSERT INTO study_work_events(assignment_id,student_id,revision,actor_id,action,submission_id,file_key,mime,score,feedback,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(id,studentId,rev,uid,action,sub,key,file?.type??null,score,feedback||null,now),
    db.prepare("UPDATE study_recipients SET submission_id=?,revision=? WHERE assignment_id=? AND student_id=? AND revision=?").bind(sub,rev,id,studentId,version));
  if(file&&key)await env.BUCKET.put(key,await file.arrayBuffer());
  try {await db.batch(statements);}catch(e){
    if(key)await env.BUCKET.delete(key);
    if(/unique constraint/i.test(String(e)))return error("This record has changed. Reopen it to continue.",409);
    throw e;
  }
  return json({ok:true,id:sub,version:rev});
}
