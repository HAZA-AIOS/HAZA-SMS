import type {D1Database} from '@cloudflare/workers-types';
import type {AuthzContext} from './authorization';
import {assessmentAudience,familyStudents} from './assessment-safety';
import {badgeView} from './badge-achievements';
import {certificateView} from './lms-certificates';
type Row=Record<string,any>;
export type WorkspaceFilters={campusId?:string;academicYearId?:string;classId?:string;sectionId?:string;subjectId?:string;studentId?:string};
/** Scope SQL before aggregation or pagination. Values are bound, including all user filters. */
export async function workspaceScope(db:D1Database,a:AuthzContext,f:WorkspaceFilters={},alias='x',enrollment=false){
 const args:any[]=[];const bind=(v:any)=>{args.push(v);return '?'+args.length;};
 const where=[alias+'.organization_id='+bind(a.organizationId)],role=assessmentAudience(a);
 const campuses=a.organizationWide?null:[...a.allowedCampusIds];
 if(campuses)where.push(campuses.length?alias+'.campus_id IN ('+campuses.map(bind).join(',')+')':'0');
 if(a.activeCampusId)where.push(alias+'.campus_id='+bind(a.activeCampusId));
 for(const [key,column] of Object.entries({campusId:'campus_id',academicYearId:'academic_year_id',classId:'class_id',sectionId:'section_id',...(!enrollment?{subjectId:'subject_id'}:{})}))if(f[key as keyof WorkspaceFilters])where.push(alias+'.'+column+'='+bind(f[key as keyof WorkspaceFilters]));
 const family=role==='parent'?await familyStudents(db,a):[];
 const studentId=role==='student'?a.linkedStudentId||'':f.studentId||'';
 if(role==='student'||role==='parent'){
  const ids=role==='student'?[a.linkedStudentId||'']:family;
  where.push(ids.length?(enrollment?alias+'.student_id':"e.student_id")+' IN ('+ids.map(bind).join(',')+')':'0');
  if(studentId)where.push((enrollment?alias+'.student_id':'e.student_id')+'='+bind(studentId));
 }else if(role==='teacher'){
  where.push(`EXISTS(SELECT 1 FROM teacher_subject_assignments ta WHERE ta.organization_id=${alias}.organization_id AND ta.staff_id=${bind(a.linkedStaffId)} AND ta.status='active' AND ta.campus_id=${alias}.campus_id AND ta.academic_year_id=${alias}.academic_year_id AND ta.class_id=${alias}.class_id ${enrollment?(f.subjectId?'AND ta.subject_id='+bind(f.subjectId):''):'AND ta.subject_id='+alias+'.subject_id'} AND (ta.section_id IS NULL OR ta.section_id=${alias}.section_id))`);
 }else if(role!=='manager')where.push('0');
 if(enrollment&&studentId&&role!=='student'&&role!=='parent')where.push(alias+'.student_id='+bind(studentId));
 return {where:where.join(' AND '),args,role,studentId};
}
export async function workspaceAssignments(db:D1Database,a:AuthzContext,f:WorkspaceFilters={}){
 const q=await workspaceScope(db,a,f),learner=['student','parent'].includes(q.role);
 const join=learner?`JOIN enrollments e ON e.organization_id=x.organization_id AND e.campus_id=x.campus_id AND e.academic_year_id=x.academic_year_id AND e.class_id=x.class_id AND (x.section_id IS NULL OR e.section_id=x.section_id) AND e.status='active' JOIN students st ON st.id=e.student_id AND st.organization_id=e.organization_id AND st.enrollment_status='active'`:'';
 const audience=learner?`AND x.status IN ('published','closed') AND (x.available_from IS NULL OR x.available_from<=${Date.now()}) AND (x.target_student_id IS NULL OR x.target_student_id=e.student_id)
 AND (NOT EXISTS(SELECT 1 FROM assignment_targets t WHERE t.organization_id=x.organization_id AND t.assignment_id=x.id) OR EXISTS(SELECT 1 FROM assignment_targets t WHERE t.organization_id=x.organization_id AND t.assignment_id=x.id AND t.campus_id=e.campus_id AND t.class_id=e.class_id AND (t.section_id IS NULL OR t.section_id=e.section_id) AND (t.student_id IS NULL OR t.student_id=e.student_id)))`:'';
 return (await db.prepare(`SELECT DISTINCT x.id,x.organization_id,x.campus_id,x.academic_year_id,x.class_id,x.section_id,x.subject_id,x.title,x.instructions,x.kind,x.target_student_id,x.max_points,x.status,x.due_at,x.available_from,x.created_by,x.updated_at,c.name class_name,s.name subject_name,ca.name campus_name,y.name year_name,
 ${learner?"e.student_id,trim(st.first_name||' '||coalesce(st.last_name,'')) student_name":"NULL student_id,NULL student_name"}
 FROM assignments x ${join} JOIN classes c ON c.id=x.class_id AND c.organization_id=x.organization_id JOIN subjects s ON s.id=x.subject_id AND s.organization_id=x.organization_id JOIN campuses ca ON ca.id=x.campus_id AND ca.organization_id=x.organization_id JOIN academic_years y ON y.id=x.academic_year_id AND y.organization_id=x.organization_id WHERE ${q.where} AND x.is_template=0 AND x.status!='archived' ${audience} ORDER BY coalesce(x.due_at,32503680000000),x.id`).bind(...q.args).all<Row>()).results;
}
export async function learningWorkspace(db:D1Database,a:AuthzContext,f:WorkspaceFilters={}){
 const role=assessmentAudience(a),learner=['student','parent'].includes(role),now=Date.now(),canView=a.permissions.has('assignments.view');
 const rosterScope=await workspaceScope(db,a,{...f,studentId:''},'e',true);
 const roster=canView?(await db.prepare(`SELECT DISTINCT st.id,trim(st.first_name||' '||coalesce(st.last_name,'')) name,e.campus_id,e.class_id,e.academic_year_id,e.section_id,c.name class_name,ca.name campus_name,y.name year_name FROM enrollments e JOIN students st ON st.id=e.student_id AND st.organization_id=e.organization_id JOIN classes c ON c.id=e.class_id AND c.organization_id=e.organization_id JOIN campuses ca ON ca.id=e.campus_id AND ca.organization_id=e.organization_id JOIN academic_years y ON y.id=e.academic_year_id AND y.organization_id=e.organization_id WHERE ${rosterScope.where} AND e.status='active' AND st.enrollment_status='active' ORDER BY name,st.id`).bind(...rosterScope.args).all<Row>()).results:[];
 const learners=[...new Map(roster.map(r=>[r.id,{id:r.id,name:r.name}])).values()];
 const selected=role==='student'?a.linkedStudentId||'':f.studentId||(role==='parent'?learners[0]?.id||'':'');
 if(selected&&!learners.some(s=>s.id===selected))throw Error('Learner is not available in this scope.');
 const query={...f,studentId:selected};
 const q=await workspaceScope(db,a,query),activityRows=canView?await workspaceAssignments(db,a,query):[];
 const join=learner?`JOIN enrollments e ON e.organization_id=x.organization_id AND e.campus_id=x.campus_id AND e.academic_year_id=x.academic_year_id AND e.class_id=x.class_id AND (x.section_id IS NULL OR e.section_id=x.section_id) AND e.status='active' JOIN students st ON st.id=e.student_id AND st.organization_id=e.organization_id AND st.enrollment_status='active'`:'';
 const audience=learner?`AND x.status IN ('published','closed') AND (x.assignment_mode!='students' OR EXISTS(SELECT 1 FROM lms_assessment_assignments t WHERE t.organization_id=x.organization_id AND t.assessment_id=x.id AND t.student_id=e.student_id)) AND (x.assessment_type!='level_challenge' OR EXISTS(SELECT 1 FROM lms_mastery_pathway_assessments m WHERE m.organization_id=x.organization_id AND m.assessment_id=x.id))`:'';
 const assessments=canView?(await db.prepare(`SELECT DISTINCT x.id,x.campus_id,x.academic_year_id,x.class_id,x.section_id,x.subject_id,x.title,x.status,x.show_result,x.opens_at,x.closes_at,x.max_attempts,x.assessment_type,x.runner_enabled,c.name class_name,s.name subject_name,ca.name campus_name,y.name year_name,
 (SELECT p.retired_at FROM lms_mastery_pathway_assessments m JOIN lms_mastery_pathways p ON p.id=m.pathway_id AND p.organization_id=m.organization_id WHERE m.organization_id=x.organization_id AND m.assessment_id=x.id) retired_at
 FROM lms_assessments x ${join} JOIN classes c ON c.id=x.class_id AND c.organization_id=x.organization_id JOIN subjects s ON s.id=x.subject_id AND s.organization_id=x.organization_id JOIN campuses ca ON ca.id=x.campus_id AND ca.organization_id=x.organization_id JOIN academic_years y ON y.id=x.academic_year_id AND y.organization_id=x.organization_id WHERE ${q.where} AND x.status!='archived' ${audience} ORDER BY x.updated_at DESC,x.id`).bind(...q.args).all<Row>()).results:[];
 const ids=new Set(assessments.map(x=>x.id)),activityIds=new Set(activityRows.map(x=>x.id));
 // Only minimal result metadata enters this overview: no responses, snapshots, answer keys or private feedback.
 const attempts=canView?(await db.prepare(`SELECT at.id,at.assessment_id,at.student_id,at.status,at.started_at,at.submitted_at,at.deadline_at,at.runner_version,at.state_version,at.percentage,trim(st.first_name||' '||coalesce(st.last_name,'')) student_name,
 coalesce(json_extract(at.snapshot_json,'$.assessment.pass_mark'),60) pass_mark,
 EXISTS(SELECT 1 FROM lms_mastery_finalizations z WHERE z.organization_id=at.organization_id AND z.attempt_id=at.id AND z.attempt_version=at.state_version) finalized,
 EXISTS(SELECT 1 FROM lms_mastery_voids z WHERE z.organization_id=at.organization_id AND z.attempt_id=at.id) voided
 FROM lms_assessment_attempts at JOIN students st ON st.id=at.student_id AND st.organization_id=at.organization_id WHERE at.organization_id=?1 ORDER BY at.started_at DESC,at.id`).bind(a.organizationId).all<Row>()).results.filter(at=>ids.has(at.assessment_id)&&(!selected||at.student_id===selected)):[];
 const submissions=canView?(await db.prepare("SELECT id,assignment_id,student_id,status,attempt_no,updated_at,resubmission_allowed FROM assignment_submissions WHERE organization_id=?1 ORDER BY attempt_no DESC,updated_at DESC").bind(a.organizationId).all<Row>()).results.filter(s=>activityIds.has(s.assignment_id)&&(!selected||s.student_id===selected)):[];
 const deliveryTargets=canView?(await db.prepare('SELECT assignment_id,campus_id,class_id,section_id,student_id FROM assignment_targets WHERE organization_id=?1').bind(a.organizationId).all<Row>()).results:[];
 const eligibleSubmissions=submissions.filter(s=>activityRows.some(x=>x.id===s.assignment_id&&(!x.target_student_id||x.target_student_id===s.student_id)&&roster.some(e=>e.id===s.student_id&&e.campus_id===x.campus_id&&e.academic_year_id===x.academic_year_id&&e.class_id===x.class_id&&(!x.section_id||x.section_id===e.section_id)&&(!deliveryTargets.some(t=>t.assignment_id===x.id)||deliveryTargets.some(t=>t.assignment_id===x.id&&t.campus_id===e.campus_id&&t.class_id===e.class_id&&(!t.section_id||t.section_id===e.section_id)&&(!t.student_id||t.student_id===e.id))))));
 const activities=activityRows.map(x=>{const s=eligibleSubmissions.find(s=>s.assignment_id===x.id&&(!x.student_id||s.student_id===x.student_id));return {...x,submissionStatus:s?.status||'not_submitted',pending:learner&&x.status==='published'&&(!s||s.status==='draft'||(s.status==='returned'&&s.resubmission_allowed))};});
 const enriched=attempts.map(at=>{const x=assessments.find(x=>x.id===at.assessment_id)!;const released=at.status==='graded'&&!!x.show_result;return {id:at.id,assessmentId:x.id,title:x.title,studentId:at.student_id,studentName:at.student_name,className:x.class_name,subject:x.subject_name,campusId:x.campus_id,classId:x.class_id,status:at.status,percentage:released?at.percentage:null,released,belowPass:released&&at.percentage!==null&&Number(at.percentage)<Number(at.pass_mark),needsFinalization:!learner&&a.permissions.has('lms.review')&&released&&x.assessment_type==='level_challenge'&&!at.finalized&&!at.voided,needsRelease:!learner&&at.status==='graded'&&!x.show_result,needsMarking:!learner&&at.status==='submitted',resume:role==='student'&&at.status==='in_progress'&&(!at.deadline_at||at.deadline_at>now),when:at.submitted_at||at.started_at};});
 const settings=await db.prepare('SELECT show_student_progress,show_parent_progress FROM lms_settings WHERE organization_id=?1').bind(a.organizationId).first<Row>();
 const progressVisible=role==='student'?settings?.show_student_progress!==0:role==='parent'?settings?.show_parent_progress!==0:true;
 const pathways:Row[]=[];let pathwayCount=0;
 if(canView&&selected&&progressVisible){
  const pscope=await workspaceScope(db,a,query,'x');
  const paths=(await db.prepare(`SELECT x.id,s.name subject_name,c.name class_name FROM (SELECT p.*,NULL section_id FROM lms_mastery_pathways p) x ${learner?join:''} JOIN subjects s ON s.id=x.subject_id AND s.organization_id=x.organization_id JOIN classes c ON c.id=x.class_id AND c.organization_id=x.organization_id WHERE ${pscope.where} AND x.retired_at IS NULL ORDER BY x.created_at DESC,x.id`).bind(...pscope.args).all<Row>()).results;
  // Enrollment and achievement access are checked again before loading detailed evidence.
  for(const p of paths){
   const record=await db.prepare('SELECT * FROM lms_mastery_pathways WHERE organization_id=?1 AND id=?2').bind(a.organizationId,p.id).first<Row>();
   const en=roster.some(e=>e.id===selected&&e.campus_id===record?.campus_id&&e.academic_year_id===record?.academic_year_id&&e.class_id===record?.class_id);
   if(!en)continue;pathwayCount++;if(pathways.length>=20)continue;
   const v=await badgeView(db,a.organizationId,p.id,selected),cert=await certificateView(db,a.organizationId,p.id,selected,v);
   pathways.push({id:p.id,subject:p.subject_name,className:p.class_name,completed:v.progress.filter(l=>l.completed).length,levels:v.progress.map(l=>({level:l.level,completed:l.completed,unlocked:l.unlocked,nextAttemptAt:l.nextAttemptAt})),mappings:v.mappings.map((m:Row)=>({assessmentId:m.assessment_id,level:m.level})),badges:v.badges.filter(b=>b.status==='earned').length,readyBadges:v.badges.filter(b=>b.status==='eligible').length,certificate:cert});
  }
 }
 const availableAssessments=assessments.filter(x=>{
  if(x.status!=='published'||x.retired_at||x.opens_at&&x.opens_at>now||x.closes_at&&x.closes_at<=now)return false;
  if(learner&&x.assessment_type==='level_challenge'){
   const path=pathways.find(p=>p.mappings.some((m:Row)=>m.assessmentId===x.id));
   const mapping=path?.mappings.find((m:Row)=>m.assessmentId===x.id),level=path?.levels.find((l:Row)=>l.level===mapping?.level);
   if(!level?.unlocked||level.nextAttemptAt&&level.nextAttemptAt>now)return false;
  }
  const mine=attempts.filter(at=>at.assessment_id===x.id);
  if(mine.some(at=>['in_progress','suspended'].includes(at.status)))return false;
  if(x.max_attempts>0&&mine.length>=x.max_attempts)return false;
  // The assessment runner remains the authority on eligibility, cooldowns and current evidence.
  return true;
 }).map(x=>({id:x.id,title:x.title,subject:x.subject_name,className:x.class_name,type:x.assessment_type,closesAt:x.closes_at}));
 const classSummaries=[...new Map([...assessments,...activityRows,...roster].map(x=>[x.campus_id+':'+x.class_id,{campusId:x.campus_id,classId:x.class_id,campus:x.campus_name,className:x.class_name}])).values()].map(c=>({...c,assessments:assessments.filter(x=>x.campus_id===c.campusId&&x.class_id===c.classId).length,activities:activityRows.filter(x=>x.campus_id===c.campusId&&x.class_id===c.classId).length,learners:new Set(roster.filter(x=>x.campus_id===c.campusId&&x.class_id===c.classId).map(x=>x.id)).size,marking:enriched.filter(x=>x.campusId===c.campusId&&x.classId===c.classId&&x.needsMarking).length}));
 const options=(key:string,name:string)=>[...new Map([...assessments,...activityRows,...roster].filter(r=>r[key]).map(r=>[r[key],{id:String(r[key]),name:String(r[name]||r[key])}])).values()];
 const count={pendingActivities:activities.filter(x=>x.pending).length,assessments:assessments.length,availableAssessments:availableAssessments.length,activeAttempts:enriched.filter(x=>['in_progress','suspended'].includes(x.status)).length,releasedResults:enriched.filter(x=>x.released).length,marking:enriched.filter(x=>x.needsMarking).length,awaitingRelease:enriched.filter(x=>x.needsRelease).length,awaitingFinalization:enriched.filter(x=>x.needsFinalization).length,belowPass:enriched.filter(x=>x.belowPass).length,learners:learners.length,assignmentMarking:eligibleSubmissions.filter(s=>s.status==='submitted').length};
 return {role,progressVisible,selectedStudentId:selected,learners:learners.slice(0,200),learnerCount:learners.length,canView,canReview:!learner&&a.permissions.has('assignments.manage')&&a.permissions.has('lms.review'),canManage:!learner&&a.permissions.has('assignments.manage'),count,activities:activities.slice(0,30),activityCount:activities.length,assessments:availableAssessments.slice(0,20),attempts:enriched.filter(x=>learner||x.needsMarking||x.needsRelease||x.needsFinalization||x.belowPass).slice(0,40),attemptCount:enriched.length,pathways,pathwayCount,classes:classSummaries.slice(0,50),classCount:classSummaries.length,options:{campuses:options('campus_id','campus_name'),years:options('academic_year_id','year_name'),classes:options('class_id','class_name'),subjects:options('subject_id','subject_name')},generatedAt:now};
}
