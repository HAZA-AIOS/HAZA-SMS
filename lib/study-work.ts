import {env} from "cloudflare:workers";
import {campusIds,childFor,staff,type StudyActor} from "./study-access";
import {teachingPredicate} from "./teaching-scope";
export type WorkRow={assignment_id:string;student_id:string;worksheet_id:string;submission_id:string|null;title:string;subject_name:string;class_name:string;student_name:string;instructions:string;kind:string;due_at:number|null;updated_at:number;score:number|null;max_points:number|null;feedback:string|null;submitted_at:number|null;has_file:number;status:string;assignment_status:string};
export async function workRows(who:StudyActor, child:string, filters:{assignment?:string;student?:string;submission?:string;kind?:string;q?:string;limit:number;offset?:number}) {
  const {auth,role}=who, args:(string|number)[]=[auth.organizationId];
  const where=["t.organization_id=?1","x.organization_id=t.organization_id"];
  const val=(v:string|number)=>{args.push(v);return "?"+args.length};
  if(staff(role)){
    where.push("x.campus_id IN (SELECT value FROM json_each("+val(JSON.stringify(campusIds(auth)))+"))");
    if(role==="teacher")where.push("x.created_by="+val(auth.userId),teachingPredicate("x",val(auth.linkedStaffId||"")));
  }else{
    const id=await childFor(who,child);if(!id)return [];
    where.push("r.student_id="+val(id),"x.status IN ('published','closed')");
  }
  if(filters.assignment)where.push("x.id="+val(filters.assignment));
  if(filters.student)where.push("r.student_id="+val(filters.student));
  if(filters.submission)where.push("r.submission_id="+val(filters.submission));
  if(filters.kind)where.push("x.kind="+val(filters.kind));
  if(filters.q)where.push("instr(lower(x.title||' '||su.name||' '||cl.name||' '||s.first_name||' '||coalesce(s.last_name,'')||' '||y.name||' '||u.display_name),lower("+val(filters.q)+"))>0");
  const query=`SELECT x.id assignment_id,r.student_id,t.worksheet_id,r.submission_id,x.title,x.kind,x.assigned_on,u.display_name teacher_name,y.name year_name,su.name subject_name,cl.name class_name,
    trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,x.instructions,x.due_at,x.status assignment_status,r.revision updated_at,
    t.max_points,CASE WHEN evt.action='release' THEN evt.score END score,
    CASE WHEN evt.action IN ('return','release') THEN evt.feedback END feedback,sub.submitted_at,
    EXISTS(SELECT 1 FROM study_work_events f WHERE f.submission_id=sub.id AND f.file_key IS NOT NULL) has_file,
    CASE evt.action WHEN 'submit' THEN 'submitted' WHEN 'paper' THEN 'submitted' WHEN 'return' THEN 'returned' WHEN 'release' THEN 'marked' ELSE 'assigned' END status
    FROM study_tasks t JOIN assignments x ON x.id=t.assignment_id JOIN study_recipients r ON r.assignment_id=t.assignment_id
    JOIN students s ON s.id=r.student_id AND s.organization_id=x.organization_id
    JOIN classes cl ON cl.id=x.class_id JOIN subjects su ON su.id=x.subject_id
    JOIN users u ON u.id=x.created_by JOIN academic_years y ON y.id=x.academic_year_id
    LEFT JOIN study_work_events evt ON evt.assignment_id=x.id AND evt.student_id=r.student_id AND evt.revision=r.revision
    LEFT JOIN assignment_submissions sub ON sub.id=r.submission_id
    WHERE ${where.join(" AND ")} ORDER BY x.created_at DESC,x.id,student_name,r.student_id LIMIT ${val(filters.limit)} OFFSET ${val(filters.offset||0)}`;
  return (await env.DB.prepare(query).bind(...args).all<WorkRow>()).results;
}
