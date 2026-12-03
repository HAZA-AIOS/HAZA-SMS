import {env} from 'cloudflare:workers';
import {authorize,type AuthzContext} from '../../../../lib/authorization';
import {enforceRateLimit,requireSameOrigin,safeMetadata} from '../../../../lib/security';
import {assessmentAudience,assessmentCampus,canTeach,enrolled,familyStudents,visibleAssessment,releasedAttempt,validScore,available,attemptDeadline,type Assessment} from '../../../../lib/assessment-safety';
import {validateQuestion,evaluateQuestion,publicQuestion,QUESTION_TYPES,parseObject,describeResponse} from '../../../../lib/question-types';
import {questionBankAction,questionCSV,exportQuestion} from '../../../../lib/question-bank';
import {assessmentBuilderAction,loadPublishedPlan,pickQuestions,ASSESSMENT_MODES} from '../../../../lib/assessment-builder';
import {runnerAction} from '../../../../lib/assessment-runner';
import {runnerAdminAction} from '../../../../lib/assessment-runner-admin';
import {resolveAttemptTiming,globalDeadline} from '../../../../lib/assessment-timing';
import {assessmentEvidence} from '../../../../lib/mastery-evidence';
import {createPathway,pathwayProgress} from '../../../../lib/mastery-pathways';
export const dynamic='force-dynamic';
const clean=(v:unknown,n=4000)=>String(v??'').trim().slice(0,n);
const list=(v:unknown)=>Array.isArray(v)?v.slice(0,100) as Record<string,unknown>[]:[];
const fail=(error:string,status=400)=>Response.json({error},{status});
const rows=async(sql:string,...args:any[])=>(await env.DB.prepare(sql).bind(...args).all<Assessment>()).results;
const first=async(sql:string,...args:any[])=>env.DB.prepare(sql).bind(...args).first<Assessment>();
async function audit(a:AuthzContext,action:string,id:string,meta:Record<string,unknown>={}) {
  await env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,?5,'lms_assessment',?6,'success',?7)")
    .bind(crypto.randomUUID(),a.organizationId,a.activeCampusId||null,a.userId,action,id,safeMetadata(meta)).run();
}
async function assessment(a:AuthzContext,id:string){return first('SELECT * FROM lms_assessments WHERE id=?1 AND organization_id=?2',id,a.organizationId);}
const management=(a:AuthzContext)=>['manager','teacher'].includes(assessmentAudience(a))&&a.permissions.has('assignments.manage');
async function bankAccess(a:AuthzContext,id:string){
  const b=await first('SELECT b.*,s.campus_id subject_campus_id FROM lms_question_banks b LEFT JOIN subjects s ON s.id=b.subject_id AND s.organization_id=b.organization_id WHERE b.id=?1 AND b.organization_id=?2',id,a.organizationId);
  if(!b || !management(a) || (b.subject_campus_id && !assessmentCampus(a,b.subject_campus_id))) return null;
  if(a.organizationWide || b.created_by===a.userId) return b;
  if(a.linkedStaffId && b.subject_id){const assignments=await rows("SELECT campus_id FROM teacher_subject_assignments WHERE organization_id=?1 AND staff_id=?2 AND subject_id=?3 AND status='active'",a.organizationId,a.linkedStaffId,b.subject_id);if(assignments.some(x=>assessmentCampus(a,x.campus_id)))return b;}
  return null;
}
async function scopeValid(a:AuthzContext,x:Assessment){
  if(!x.campus_id||!x.class_id||!x.academic_year_id||!x.subject_id)return false;
  const campus=await first("SELECT id FROM campuses WHERE id=?1 AND organization_id=?2 AND status='active'",x.campus_id,a.organizationId);
  const c=await first("SELECT id FROM classes WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND status='active' AND (academic_year_id IS NULL OR academic_year_id=?4)",x.class_id,a.organizationId,x.campus_id,x.academic_year_id);
  const y=await first('SELECT id FROM academic_years WHERE id=?1 AND organization_id=?2',x.academic_year_id,a.organizationId);
  const s=await first("SELECT id FROM subjects WHERE id=?1 AND organization_id=?2 AND status='active'",x.subject_id,a.organizationId);
  const section=!x.section_id||await first("SELECT id FROM sections WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND class_id=?4 AND status='active'",x.section_id,a.organizationId,x.campus_id,x.class_id);
  return !!(campus&&c&&y&&s&&section&&await canTeach(env.DB,a,x));
}
async function questionSet(a:AuthzContext,x:Assessment):Promise<Assessment[]>{
  const qs=await rows(`SELECT q.*,coalesce(aq.points_override,q.points) awarded_points FROM lms_assessment_questions aq
    JOIN lms_questions q ON q.id=aq.question_id AND q.organization_id=aq.organization_id
    WHERE aq.assessment_id=?1 AND aq.organization_id=?2 ORDER BY aq.sort_order`,x.id,a.organizationId);
  const options=await rows('SELECT * FROM lms_question_options WHERE organization_id=?1 AND question_id IN (SELECT question_id FROM lms_assessment_questions WHERE assessment_id=?2 AND organization_id=?1) ORDER BY sort_order',a.organizationId,x.id);
  return qs.map(q=>({...q,options:options.filter(o=>o.question_id===q.id)}));
}
const validQuestion=(q:Assessment)=>!validateQuestion(q);
const shuffled=<T,>(values:T[])=>{const out=[...values];for(let i=out.length-1;i>0;i--){const n=new Uint32Array(1);crypto.getRandomValues(n);const j=n[0]%(i+1);[out[i],out[j]]=[out[j],out[i]];}return out;};
const parseSnapshot=(at:Assessment)=>{try{return JSON.parse(at.snapshot_json||'null')}catch{return null}};
async function snapshot(a:AuthzContext,at:Assessment,x:Assessment){
  const saved=parseSnapshot(at);if(saved)return saved;
  // Legacy attempts cannot recover past content; freeze the current content once and label it explicitly.
  const qs=await questionSet(a,x),data={version:1,legacy:true,assessment:{id:x.id,title:x.title},questions:qs};
  const deadline=attemptDeadline(x,Number(at.started_at));
  await env.DB.prepare('UPDATE lms_assessment_attempts SET snapshot_json=?1,deadline_at=?2 WHERE id=?3 AND organization_id=?4 AND snapshot_json IS NULL').bind(JSON.stringify(data),deadline,at.id,a.organizationId).run();
  const frozen=await first('SELECT * FROM lms_assessment_attempts WHERE id=?1 AND organization_id=?2',at.id,a.organizationId);
  at.deadline_at=frozen!.deadline_at;return parseSnapshot(frozen!);
}
export async function GET(request?:Request){
  const a=await authorize('assignments.view');if(!a)return fail('Permission denied.',403);
  const audience=assessmentAudience(a);if(audience==='denied')return fail('A linked learner or authorized assessment role is required.',403);
  const query=request?new URL(request.url).searchParams:null;
  if(query?.get('assessmentHistoryId')){if(!management(a))return fail('Permission denied.',403);const x=await assessment(a,query.get('assessmentHistoryId')!);if(!x||!await canTeach(env.DB,a,x))return fail('Assessment not found.',404);return Response.json({versions:await rows('SELECT version_no,created_at FROM lms_assessment_versions WHERE assessment_id=?1 AND organization_id=?2 ORDER BY version_no DESC',x.id,a.organizationId)},{headers:{'cache-control':'private, no-store'}});}
  if(query?.get('questionId')||query?.get('format')){
    if(!management(a))return fail('Question management permission is required.',403);
    if(query.get('questionId')){const q=await first('SELECT * FROM lms_questions WHERE id=?1 AND organization_id=?2',query.get('questionId'),a.organizationId);if(!q||!await bankAccess(a,q.bank_id))return fail('Question not found.',404);const versions=await rows('SELECT * FROM lms_question_versions WHERE question_id=?1 AND organization_id=?2 ORDER BY version_no DESC',q.id,a.organizationId);return Response.json({versions},{headers:{'cache-control':'private, no-store'}});}
    const bank=await bankAccess(a,query!.get('bankId')||'');if(!bank)return fail('Bank not found.',404);
    const qs=await rows('SELECT * FROM lms_questions WHERE bank_id=?1 AND organization_id=?2 ORDER BY created_at,id',bank.id,a.organizationId);
    for(const q of qs)q.options=await rows('SELECT * FROM lms_question_options WHERE question_id=?1 AND organization_id=?2 ORDER BY sort_order',q.id,a.organizationId);
    if(query!.get('format')==='csv')return new Response(questionCSV(qs),{headers:{'content-type':'text/csv;charset=utf-8','content-disposition':'attachment; filename=question-bank.csv','cache-control':'private, no-store'}});
    if(query!.get('format')!=='json')return fail('Unsupported export format.');
    return Response.json({schemaVersion:1,questions:qs.map(exportQuestion)},{headers:{'content-disposition':'attachment; filename=question-bank.json','cache-control':'private, no-store'}});
  }
  const learner=audience==='student'||audience==='parent',family=audience==='parent'?await familyStudents(env.DB,a):[];
  const all=await rows(`SELECT a.*,s.name subject_name,c.name class_name,se.name section_name,(SELECT count(*) FROM lms_assessment_questions aq WHERE aq.assessment_id=a.id) question_count FROM lms_assessments a LEFT JOIN subjects s ON s.id=a.subject_id LEFT JOIN classes c ON c.id=a.class_id LEFT JOIN sections se ON se.id=a.section_id WHERE a.organization_id=?1 ORDER BY a.updated_at DESC`,a.organizationId);
  const visible:Assessment[]=[];for(const x of all)if((!a.activeCampusId||a.activeCampusId===x.campus_id)&&await visibleAssessment(env.DB,a,x,family)){if(x.assessment_type==='level_challenge'){const link=await first('SELECT m.assessment_id,p.retired_at FROM lms_mastery_pathway_assessments m JOIN lms_mastery_pathways p ON p.organization_id=m.organization_id AND p.id=m.pathway_id WHERE m.organization_id=?1 AND m.assessment_id=?2',a.organizationId,x.id);if(learner&&!link)continue;x.masteryLinked=!!link;x.masteryArchived=!!link&&link.retired_at!==null;}visible.push(x);}
  if(query?.get('previewAssessmentId')){
    if(!management(a))return fail('Teacher assessment preview permission is required.',403);
    const x=visible.find(row=>row.id===query.get('previewAssessmentId'));if(!x)return fail('Assessment not found.',404);
    const plan=await loadPublishedPlan(env.DB,a.organizationId,x),qs=plan?pickQuestions(plan,false):await questionSet(a,x);
    return Response.json({title:x.title,instructions:x.instructions,questions:qs.map(q=>({...publicQuestion(q),options:(q.options||[]).map((o:Assessment)=>({id:o.id,option_text:o.option_text}))})),previewOnly:true},{headers:{'cache-control':'private, no-store'}});
  }
  for(const x of visible)if(x.selection_mode==='blueprint'){try{x.question_count=JSON.parse(x.blueprint_json).reduce((n:number,r:Assessment)=>n+Number(r.count),0);}catch{x.question_count=0;}}
  const ids=new Set(visible.map(x=>x.id));
  const attempts=(await rows(`SELECT at.*,st.first_name||' '||coalesce(st.last_name,'') student_name,st.admission_number,x.title assessment_title FROM lms_assessment_attempts at JOIN students st ON st.id=at.student_id AND st.organization_id=at.organization_id JOIN lms_assessments x ON x.id=at.assessment_id AND x.organization_id=at.organization_id WHERE at.organization_id=?1 ORDER BY at.started_at DESC`,a.organizationId))
    .filter(at=>ids.has(at.assessment_id)&&(!learner||(audience==='student'?at.student_id===a.linkedStudentId:family.includes(at.student_id))));
  if(query?.get('attemptId')&&!attempts.some(at=>at.id===query.get('attemptId')))return fail('Attempt not found.',404);
  const attemptIds=new Set(attempts.map(x=>x.id));
  const safeAttempts:Assessment[]=attempts.map(at=>{const {snapshot_json,submission_key,...safe}=at;const released=releasedAttempt(safe,visible.find(x=>x.id===at.assessment_id)!,learner),snap=parseSnapshot(at);const max=Array.isArray(snap?.questions)?snap.questions.reduce((sum:number,q:Assessment)=>sum+Number(q.awarded_points||0),0):null;return {...released,maxScore:released.percentage===null?null:max,passed:released.percentage!==null&&released.status==='graded'?Number(released.percentage)>=Number(snap?.assessment?.pass_mark??60):null};});
  if(query?.get('resultHistoryId')){
    if(!management(a)||!a.permissions.has('lms.review'))return fail('Review permission is required.',403);
    const at=attempts.find(x=>x.id===query.get('resultHistoryId'));if(!at)return fail('Attempt not found.',404);
    const history=await rows("SELECT actor_user_id,action,metadata_json,created_at FROM audit_logs WHERE organization_id=?1 AND entity_type='lms_assessment' AND entity_id=?2 AND (action='learning.assessment.result.override' OR action='learning.assessment.attempt.review') ORDER BY created_at DESC",a.organizationId,at.id);
    return Response.json({history},{headers:{'cache-control':'private, no-store'}});
  }
  if(query?.get('exportResults')==='csv'){
    if(learner||!management(a))return fail('Permission denied.',403);
    const cell=(v:unknown)=>{let s=String(v??'');if(/^[\s]*[=+@\-\t\r]/.test(s))s="'"+s;return `"${s.replaceAll('"','""')}"`;};
    const lines=['Student,Admission number,Assessment,Attempt,Status,Score,Maximum,Percentage,Outcome',...safeAttempts.filter(x=>['submitted','graded','expired'].includes(x.status)).map(x=>[x.student_name,x.admission_number,x.assessment_title,x.attempt_no,x.status,x.status==='graded'?x.total_score:'',x.status==='graded'?x.maxScore:'',x.status==='graded'?x.percentage:'',x.passed===null?'':x.passed?'Passed':'Not passed'].map(cell).join(','))];
    return new Response(lines.join('\r\n'),{headers:{'content-type':'text/csv;charset=utf-8','content-disposition':'attachment; filename=assessment-results.csv','cache-control':'private, no-store'}});
  }
  const banks:Assessment[]=[];let questions:Assessment[]=[],options:Assessment[]=[],links:Assessment[]=[];
  if(!learner){for(const b of await rows('SELECT * FROM lms_question_banks WHERE organization_id=?1 ORDER BY title',a.organizationId))if(await bankAccess(a,b.id))banks.push(b);
    const bankIds=new Set(banks.map(x=>x.id));questions=(await rows('SELECT * FROM lms_questions WHERE organization_id=?1 ORDER BY updated_at DESC',a.organizationId)).filter(x=>bankIds.has(x.bank_id));
    for(const b of banks)b.question_count=questions.filter(q=>q.bank_id===b.id&&q.status==='active').length;
    const qids=new Set(questions.map(q=>q.id));options=(await rows('SELECT * FROM lms_question_options WHERE organization_id=?1 ORDER BY sort_order',a.organizationId)).filter(o=>qids.has(o.question_id));
    links=(await rows('SELECT * FROM lms_assessment_questions WHERE organization_id=?1 ORDER BY sort_order',a.organizationId)).filter(x=>ids.has(x.assessment_id));
  }else if(audience==='student'){
    // Runner content is fetched only after start/resume; no answer keys in student payloads.
    for(const at of attempts.filter(x=>x.status==='in_progress'&&!x.runner_version&&(!query?.get('attemptId')||x.id===query.get('attemptId')))){const x=visible.find(x=>x.id===at.assessment_id)!;const snap=await snapshot(a,at,x);for(const q of snap.questions){if(!questions.some(v=>v.id===q.id)){questions.push(publicQuestion(q));options.push(...q.options.map((o:Assessment)=>({id:o.id,question_id:q.id,option_text:o.option_text,sort_order:o.sort_order})));}links.push({assessment_id:x.id,question_id:q.id});}}
  }
  const responses=learner?[]:(await rows('SELECT * FROM lms_assessment_responses WHERE organization_id=?1',a.organizationId)).filter(x=>attemptIds.has(x.attempt_id)).map(r=>{const at=attempts.find(at=>at.id===r.attempt_id),q=at?parseSnapshot(at)?.questions?.find((q:Assessment)=>q.id===r.question_id):null;return {...r,question_prompt:q?.prompt,question_type:q?.question_type,max_points:q?.awarded_points,answer_display:q?describeResponse(q,r):r.answer_text,rubric_guidance:q?parseObject(q.metadata_json).rubric:null};});
  const subjects=await rows("SELECT id,name FROM subjects WHERE organization_id=?1 AND status='active' AND (?2='' OR campus_id IS NULL OR campus_id=?2) ORDER BY name",a.organizationId,a.activeCampusId||"");
  const grades=learner?[]:await rows("SELECT id,name FROM grade_levels WHERE organization_id=?1 AND status='active' ORDER BY sort_order",a.organizationId);
  const years=learner?[]:await rows('SELECT id,name,is_current FROM academic_years WHERE organization_id=?1 ORDER BY starts_on DESC',a.organizationId);
  const classes=learner?[]:(await rows("SELECT id,name,campus_id,grade_level_id,academic_year_id FROM classes WHERE organization_id=?1 AND status='active' ORDER BY name",a.organizationId)).filter(x=>!x.campus_id||assessmentCampus(a,x.campus_id)).map((x):Assessment=>({...x,campus_id:x.campus_id||a.activeCampusId}));
  const classIds=new Set(classes.map(x=>x.id)),sections=learner?[]:(await rows("SELECT id,name,class_id,campus_id FROM sections WHERE organization_id=?1 AND status='active' ORDER BY name",a.organizationId)).filter(x=>classIds.has(x.class_id)&&assessmentCampus(a,x.campus_id));
  const subjectIds=new Set(subjects.map(s=>s.id));
  const objectives=learner?[]:await rows("SELECT id,title,subject_id,grade_level_id FROM learning_objectives WHERE organization_id=?1 AND status!='archived' ORDER BY title",a.organizationId).then(rows=>rows.filter(row=>!row.subject_id||subjectIds.has(row.subject_id)));
  const units:Assessment[]=[];if(!learner)for(const unit of await rows("SELECT * FROM lms_units WHERE organization_id=?1 AND status!='archived' ORDER BY title",a.organizationId))if(await canTeach(env.DB,a,unit))units.push({id:unit.id,title:unit.title,subject_id:unit.subject_id,grade_level_id:unit.grade_level_id});
  const terms=learner?[]:await rows("SELECT id,name,academic_year_id FROM academic_terms WHERE organization_id=?1 AND status='active' ORDER BY starts_on",a.organizationId);
  const students:Assessment[]=[];if(!learner){const enrollments=await rows("SELECT e.*,s.first_name||' '||coalesce(s.last_name,'') name FROM enrollments e JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id WHERE e.organization_id=?1 AND e.status='active' AND s.enrollment_status='active'",a.organizationId);for(const e of enrollments){const scopes=visible.some(x=>x.campus_id===e.campus_id&&x.class_id===e.class_id&&x.academic_year_id===e.academic_year_id&&(!x.section_id||x.section_id===e.section_id));if(assessmentCampus(a,e.campus_id)&&(a.organizationWide||scopes||a.permissions.has('assignments.manage')&&!a.linkedStaffId))students.push({id:e.student_id,name:e.name,class_id:e.class_id,section_id:e.section_id,academic_year_id:e.academic_year_id,campus_id:e.campus_id});else if(a.linkedStaffId){const assigned=await first("SELECT id FROM teacher_subject_assignments WHERE organization_id=?1 AND staff_id=?2 AND class_id=?3 AND campus_id=?4 AND academic_year_id=?5 AND (section_id IS NULL OR section_id=?6) AND status='active'",a.organizationId,a.linkedStaffId,e.class_id,e.campus_id,e.academic_year_id,e.section_id);if(assigned&&assessmentCampus(a,e.campus_id))students.push({id:e.student_id,name:e.name,class_id:e.class_id,section_id:e.section_id,academic_year_id:e.academic_year_id,campus_id:e.campus_id});}}}
  const assignments=learner?[]:(await rows('SELECT * FROM lms_assessment_assignments WHERE organization_id=?1',a.organizationId)).filter(x=>ids.has(x.assessment_id));
  const timingProfiles=learner?[]:await rows('SELECT * FROM lms_timing_profiles WHERE organization_id=?1',a.organizationId).then(rows=>rows.filter(row=>!row.subject_id||subjectIds.has(row.subject_id)));
  const accommodations=learner?[]:(await rows('SELECT * FROM lms_assessment_accommodations WHERE organization_id=?1',a.organizationId)).filter(x=>ids.has(x.assessment_id));
  const mastery:Assessment[]=[];
  if(audience==='student'||management(a)){
    const paths=await rows('SELECT DISTINCT p.* FROM lms_mastery_pathways p JOIN lms_mastery_pathway_assessments m ON m.pathway_id=p.id AND m.organization_id=p.organization_id WHERE p.organization_id=?1 AND p.retired_at IS NULL',a.organizationId);
    for(const p of paths){const mappings=await rows('SELECT * FROM lms_mastery_pathway_assessments WHERE organization_id=?1 AND pathway_id=?2 ORDER BY level',a.organizationId,p.id);if(mappings.length!==5||!mappings.every(m=>ids.has(m.assessment_id)))continue;const studentId=audience==='student'?a.linkedStudentId:management(a)?clean(query?.get('masteryStudentId'),80):null;if(studentId&&management(a)){let allowed=true;for(const m of mappings){const x=visible.find(v=>v.id===m.assessment_id);if(!x||!await enrolled(env.DB,a,x,studentId)){allowed=false;break;}}if(!allowed)continue;}const policy=JSON.parse(p.policy_json),levels=studentId?(await pathwayProgress(env.DB,a.organizationId,p.id,studentId,Date.now())).progress:policy.levels,objectiveNames:Record<string,string>={};for(const oid of new Set<string>(policy.levels.flatMap((level:Assessment)=>level.requiredObjectiveIds||[]))){const objective=await first('SELECT title FROM learning_objectives WHERE organization_id=?1 AND id=?2',a.organizationId,oid);if(objective)objectiveNames[oid]=objective.title;}mastery.push({id:p.id,subjectId:p.subject_id,classId:p.class_id,academicYearId:p.academic_year_id,version:policy.version,levels,objectiveNames,mappings:mappings.map(m=>({assessmentId:m.assessment_id,level:m.level}))});}
  }
  if(management(a)){const finalizations=await rows('SELECT attempt_id,attempt_version FROM lms_mastery_finalizations WHERE organization_id=?1',a.organizationId),voids=await rows('SELECT attempt_id FROM lms_mastery_voids WHERE organization_id=?1',a.organizationId);for(const at of safeAttempts){at.masteryVoided=voids.some(v=>v.attempt_id===at.id);at.masteryFinalized=!at.masteryVoided&&finalizations.some(f=>f.attempt_id===at.id&&f.attempt_version===at.state_version);}}
  return Response.json({banks,questions,options,objectives,units,terms,students,assignments,timingProfiles,accommodations,mastery,canManageTimingProfiles:a.organizationWide&&a.permissions.has('lms.settings.manage'),assessmentModes:ASSESSMENT_MODES,questionTypes:QUESTION_TYPES,assessments:learner?visible.map(({blueprint_json,revision_key,...safe})=>safe):visible,links,attempts:safeAttempts,responses,subjects,grades,years,classes,sections,isStudent:audience==='student',isParent:audience==='parent',linkedStudentId:a.linkedStudentId,canManage:management(a),canReview:management(a)&&a.permissions.has('lms.review'),advancedAssessmentEnabled:false},{headers:{'cache-control':'private, no-store'}});
}
export async function POST(request:Request){return write(request,'POST');}
export async function PATCH(request:Request){return write(request,'PATCH');}
async function write(request:Request,method:string):Promise<Response>{
  const origin=requireSameOrigin(request);if(origin)return origin;
  const a=await authorize('assignments.view');if(!a)return fail('Permission denied.',403);
  const b=await request.json().catch(()=>null) as Record<string,unknown>|null;if(!b)return fail('Invalid JSON.');
  const action=clean(b.action,30),id=clean(b.id,80),now=Date.now();
  if(!await enforceRateLimit(a,action.startsWith('runner_')?'lms.runner.write':'lms.assessment.write',action.startsWith('runner_')?600:90,300))return fail('Too many changes.',429);
  if(['runner_state','runner_open','runner_save','runner_next','runner_finish'].includes(action))return runnerAction(env.DB,a,b,(action,id,meta)=>audit(a,action,id,meta));
  if(method==='POST'&&action==='start'){
    if(assessmentAudience(a)!=='student')return fail('A linked student account is required.',403);
    const x=await assessment(a,clean(b.assessmentId,80));if(!x||!await enrolled(env.DB,a,x,a.linkedStudentId!))return fail('Assessment not found.',404);
    if(!available(x,now))return fail('Assessment is not available.');
    // A legitimately started attempt remains resumable if a teacher later changes prerequisite evidence.
    const active=await first("SELECT * FROM lms_assessment_attempts WHERE organization_id=?1 AND assessment_id=?2 AND student_id=?3 AND status='in_progress' ORDER BY started_at DESC LIMIT 1",a.organizationId,x.id,a.linkedStudentId);
    if(active){await snapshot(a,active,x);return Response.json({ok:true,id:active.id,resumed:true,deadlineAt:active.deadline_at,runnerVersion:active.runner_version});}
    const mapping=await first('SELECT m.*,p.state_version pathway_state_version,p.retired_at FROM lms_mastery_pathway_assessments m JOIN lms_mastery_pathways p ON p.id=m.pathway_id AND p.organization_id=m.organization_id WHERE m.organization_id=?1 AND m.assessment_id=?2',a.organizationId,x.id);
    if(x.assessment_type==='level_challenge'&&!mapping)return fail('This level challenge is waiting for a mastery pathway.',409);
    if(mapping){
      if(mapping.retired_at!==null)return fail('This challenge belongs to a previous mastery pathway.',409);
      if(x.published_version!==mapping.published_version)return fail('This level changed and needs teacher review.',409);
      const result=await pathwayProgress(env.DB,a.organizationId,mapping.pathway_id,a.linkedStudentId!,now),level=result.progress[mapping.level-1];
      if(!level?.unlocked)return fail('Complete the previous level before starting this assessment.',403);
      if(level.nextAttemptAt)return fail(`The retake becomes available at ${new Date(level.nextAttemptAt).toISOString()}.`,409);
      mapping.pathway_state_version=result.pathway.state_version;
    }
    const plan=await loadPublishedPlan(env.DB,a.organizationId,x);let qs=plan?pickQuestions(plan):await questionSet(a,x);if(!qs.length||qs.some(q=>q.status!=='active'||q.review_status!=='published'||!validQuestion(q)))return fail('This assessment needs teacher review before it can be attempted.');
    if(!plan&&x.shuffle_questions)qs=shuffled(qs);
    const policy=plan?.config||x,accommodation=await first('SELECT * FROM lms_assessment_accommodations WHERE organization_id=?1 AND assessment_id=?2 AND student_id=?3',a.organizationId,x.id,a.linkedStudentId);
    const grade=await first('SELECT grade_level_id FROM classes WHERE id=?1 AND organization_id=?2',x.class_id,a.organizationId);
    const profiles=policy.runner_enabled?await rows("SELECT * FROM lms_timing_profiles WHERE organization_id=?1 AND status='active' AND (grade_level_id IS NULL OR grade_level_id=?2) AND (subject_id IS NULL OR subject_id=?3)",a.organizationId,grade?.grade_level_id||null,x.subject_id):[];
    const timing=policy.runner_enabled?resolveAttemptTiming(policy,qs,profiles,accommodation):null;
    const attemptId=crypto.randomUUID(),deadline=timing?globalDeadline(policy,now,timing):attemptDeadline(policy,now),data=JSON.stringify({version:timing?3:2,legacy:false,publishedVersion:x.published_version,timing,assessment:{id:x.id,title:policy.title,duration_minutes:policy.duration_minutes,timer_mode:timing?.mode||policy.timer_mode,assessment_type:policy.assessment_type,pass_mark:policy.pass_mark,max_attempts:policy.max_attempts},questions:qs});
    const createAttempt=env.DB.prepare(`INSERT INTO lms_assessment_attempts (id,organization_id,assessment_id,student_id,attempt_no,status,started_at,snapshot_json,deadline_at,runner_version)
      SELECT ?1,?2,?3,?4,coalesce(max(attempt_no),0)+1,'in_progress',?5,?6,?7,?10 FROM lms_assessment_attempts
      WHERE organization_id=?2 AND assessment_id=?3 AND student_id=?4 HAVING (?8=0 OR count(*)<?8) AND coalesce(sum(CASE WHEN status='in_progress' THEN 1 ELSE 0 END),0)=0 AND EXISTS(SELECT 1 FROM lms_assessments WHERE id=?3 AND organization_id=?2 AND revision_no=?9 AND status='published') AND (?11 IS NULL OR EXISTS(SELECT 1 FROM lms_mastery_pathways WHERE id=?11 AND organization_id=?2 AND state_version=?12 AND retired_at IS NULL)) AND (?11 IS NOT NULL OR NOT EXISTS(SELECT 1 FROM lms_mastery_pathway_assessments WHERE organization_id=?2 AND assessment_id=?3))`)
      .bind(attemptId,a.organizationId,x.id,a.linkedStudentId,now,data,deadline,x.max_attempts===0?0:Number(x.max_attempts)+Number(accommodation?.extra_attempts||0),x.revision_no,timing?1:0,mapping?.pathway_id||null,mapping?.pathway_state_version??null);
    const initialization=[createAttempt];if(timing)qs.forEach((q,i)=>initialization.push(env.DB.prepare('INSERT INTO lms_attempt_questions(organization_id,attempt_id,question_id,position,section_no) SELECT ?1,?2,?3,?4,?5 WHERE EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE id=?2 AND organization_id=?1)').bind(a.organizationId,attemptId,q.id,i,Math.floor(i/timing.sectionSize))));await env.DB.batch(initialization);
    const made=await first('SELECT id FROM lms_assessment_attempts WHERE id=?1',attemptId);
    if(!made){const concurrent=await first("SELECT id,deadline_at,runner_version FROM lms_assessment_attempts WHERE organization_id=?1 AND assessment_id=?2 AND student_id=?3 AND status='in_progress'",a.organizationId,x.id,a.linkedStudentId);if(concurrent)return Response.json({ok:true,id:concurrent.id,resumed:true,deadlineAt:concurrent.deadline_at,runnerVersion:concurrent.runner_version});const mapped=await first('SELECT pathway_id FROM lms_mastery_pathway_assessments WHERE organization_id=?1 AND assessment_id=?2',a.organizationId,x.id);return mapped?fail('The assessment or progression changed, or the maximum attempts were reached. Reload and try again.',409):fail('Maximum attempts reached.');}
    await audit(a,'learning.assessment.attempt.start',attemptId,{assessmentId:x.id});return Response.json({ok:true,id:attemptId,deadlineAt:deadline,runnerVersion:timing?1:0});
  }
  if(method==='POST'&&action==='submit'){
    if(assessmentAudience(a)!=='student')return fail('Student access is required.',403);
    const at=await first('SELECT * FROM lms_assessment_attempts WHERE id=?1 AND organization_id=?2 AND student_id=?3',clean(b.attemptId,80),a.organizationId,a.linkedStudentId);
    if(!at)return fail('Attempt not found.',404);if(at.runner_version)return fail('Use the saved question runner to submit this attempt.',409);const x=await assessment(a,at.assessment_id);
    if(!x||!await enrolled(env.DB,a,x,a.linkedStudentId!))return fail('Attempt not found.',404);
    if(at.status!=='in_progress')return ['graded','submitted','expired'].includes(at.status)?Response.json({ok:true,alreadySubmitted:true}):fail('Attempt cannot be submitted.',409);
    const snap=await snapshot(a,at,x);
    if(at.deadline_at!==null&&now>=Number(at.deadline_at)||!available(x,now)){
      await env.DB.prepare("UPDATE lms_assessment_attempts SET status='expired',submitted_at=?1,state_version=state_version+1,updated_at=?1 WHERE id=?2 AND organization_id=?3 AND status='in_progress'").bind(now,at.id,a.organizationId).run();
      await audit(a,'learning.assessment.attempt.expire',at.id);return fail('The attempt has expired; late answers were not accepted.',409);
    }
    const answers=list(b.answers),qs=snap.questions as Assessment[],key=crypto.randomUUID();let auto=0,max=0;
    const stmts=[env.DB.prepare("UPDATE lms_assessment_attempts SET status='submitting',submission_key=?1,state_version=state_version+1 WHERE id=?2 AND organization_id=?3 AND status='in_progress'").bind(key,at.id,a.organizationId)];
    for(const q of qs){const points=Number(q.awarded_points),input=answers.find(v=>v.questionId===q.id)||{};
      let evaluation;try{evaluation=evaluateQuestion(q,input);}catch(e){return fail(e instanceof Error?e.message:'Invalid answer.');}
      const answer=typeof input.answer==='string'?clean(input.answer,2000):input.answer===undefined||input.answer===null?null:JSON.stringify(input.answer);
      if(answer&&answer.length>10000)return fail('Response exceeds the supported size.');
      const selected=Array.isArray(input.selectedOptionIds)?input.selectedOptionIds:[];
      const score=evaluation.score;auto+=score;max+=points;
      stmts.push(env.DB.prepare(`INSERT INTO lms_assessment_responses (id,organization_id,attempt_id,question_id,answer_text,selected_option_ids_json,is_correct,auto_score)
        SELECT ?1,?2,?3,?4,?5,?6,?7,?8 WHERE EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE id=?3 AND organization_id=?2 AND status='submitting' AND submission_key=?9)`)
        .bind(crypto.randomUUID(),a.organizationId,at.id,q.id,answer||null,JSON.stringify(selected),evaluation.isCorrect,score,key));
    }
    const pending=qs.some(q=>q.question_type==='essay'),pct=max?auto/max*100:0;
    stmts.push(env.DB.prepare("UPDATE lms_assessment_attempts SET status=?1,submitted_at=?2,auto_score=?3,total_score=?3,percentage=?4,updated_at=?2 WHERE id=?5 AND organization_id=?6 AND status='submitting' AND submission_key=?7").bind(pending?'submitted':'graded',now,auto,pct,at.id,a.organizationId,key));
    await env.DB.batch(stmts);const saved=await first('SELECT * FROM lms_assessment_attempts WHERE id=?1 AND organization_id=?2',at.id,a.organizationId);
    if(saved?.submission_key===key)await audit(a,'learning.assessment.attempt.submit',at.id,{auto:saved.auto_score,pct:saved.percentage});
    const resultReleased=!!x.show_result&&saved?.status==='graded';
    return Response.json({ok:true,resultReleased,...(resultReleased?{autoScore:saved!.auto_score,percentage:saved!.percentage}:{})});
  }
  if(!management(a))return fail('Assessment management permission is required.',403);
  if(method==='POST'&&action==='mastery_pathway')return createPathway(env.DB,a,b!);
  if(['runner_accommodation','runner_suspend','runner_resume','runner_restart','timing_profile'].includes(action))return runnerAdminAction(env.DB,a,b!,(action,id,meta)=>audit(a,action,id,meta));
  if(['assessment','assessment_preview','assessment_status'].includes(action))return assessmentBuilderAction(env.DB,a,b!,method,{bankAccess:id=>bankAccess(a,id),scopeValid:x=>scopeValid(a,x),questionSet:x=>questionSet(a,x),audit:(action,id,meta)=>audit(a,action,id,meta)});
  if(['question','question_status','question_import','question_import_preview'].includes(action))return questionBankAction(env.DB,a,b!,method,id=>bankAccess(a,id),(action,id,meta)=>audit(a,action,id,meta));
  if(method==='PATCH'&&action==='mastery_finalize'){
    if(!a.permissions.has('lms.review'))return fail('Review permission is required.',403);
    const at=await first('SELECT * FROM lms_assessment_attempts WHERE id=?1 AND organization_id=?2',id,a.organizationId),x=at?await assessment(a,at.assessment_id):null;
    if(!at||!x||!await canTeach(env.DB,a,x))return fail('Attempt not found.',404);
    if(!Number.isInteger(b.expectedVersion)||b.expectedVersion!==at.state_version)return fail('This result changed. Reload before finalizing.',409);
    if(await first('SELECT attempt_id FROM lms_mastery_voids WHERE organization_id=?1 AND attempt_id=?2',a.organizationId,id))return fail('This result has been voided for mastery.',409);
    const responses=await rows('SELECT * FROM lms_assessment_responses WHERE attempt_id=?1 AND organization_id=?2',id,a.organizationId);
    if(!assessmentEvidence(at,x,{attempt_id:id,attempt_version:at.state_version},responses,1))return fail('The result must be released, fully marked, and have a valid original topic-scored snapshot.',409);
    const results=await env.DB.batch([
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json,created_at) SELECT ?1,?2,?3,?4,'learning.assessment.mastery.finalize','lms_assessment',?5,'success',?6,?7 WHERE EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE id=?5 AND organization_id=?2 AND status='graded' AND state_version=?8 AND EXISTS(SELECT 1 FROM lms_assessments x WHERE x.id=lms_assessment_attempts.assessment_id AND x.organization_id=?2 AND x.show_result=1)) AND NOT EXISTS(SELECT 1 FROM lms_mastery_finalizations WHERE organization_id=?2 AND attempt_id=?5 AND attempt_version=?8) AND NOT EXISTS(SELECT 1 FROM lms_mastery_voids WHERE organization_id=?2 AND attempt_id=?5)").bind(crypto.randomUUID(),a.organizationId,x.campus_id,a.userId,id,safeMetadata({attemptVersion:at.state_version}),now,at.state_version),
      env.DB.prepare("INSERT OR IGNORE INTO lms_mastery_finalizations(organization_id,attempt_id,attempt_version,finalized_by,finalized_at) SELECT ?1,?2,?3,?4,?5 WHERE EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE organization_id=?1 AND id=?2 AND status='graded' AND state_version=?3 AND EXISTS(SELECT 1 FROM lms_assessments x WHERE x.id=lms_assessment_attempts.assessment_id AND x.organization_id=?1 AND x.show_result=1)) AND NOT EXISTS(SELECT 1 FROM lms_mastery_voids WHERE organization_id=?1 AND attempt_id=?2)").bind(a.organizationId,id,at.state_version,a.userId,now)
    ]);
    const saved=await first("SELECT f.attempt_id FROM lms_mastery_finalizations f JOIN lms_assessment_attempts at ON at.organization_id=f.organization_id AND at.id=f.attempt_id AND at.state_version=f.attempt_version AND at.status='graded' JOIN lms_assessments x ON x.organization_id=at.organization_id AND x.id=at.assessment_id AND x.show_result=1 WHERE f.organization_id=?1 AND f.attempt_id=?2 AND f.attempt_version=?3 AND NOT EXISTS(SELECT 1 FROM lms_mastery_voids v WHERE v.organization_id=f.organization_id AND v.attempt_id=f.attempt_id)",a.organizationId,id,at.state_version);
    if(!saved)return fail('This result changed. Reload before finalizing.',409);
    return Response.json({ok:true,replayed:!results[1]?.meta.changes});
  }
  if(method==='PATCH'&&action==='mastery_void'){
    if(!a.permissions.has('lms.review'))return fail('Review permission is required.',403);
    const at=await first('SELECT * FROM lms_assessment_attempts WHERE id=?1 AND organization_id=?2',id,a.organizationId),x=at?await assessment(a,at.assessment_id):null,reason=clean(b.reason,500);
    if(!at||!x||!await canTeach(env.DB,a,x))return fail('Attempt not found.',404);
    if(reason.length<5)return fail('A reason of at least five characters is required.');
    if(!Number.isInteger(b.expectedVersion)||b.expectedVersion!==at.state_version)return fail('This result changed. Reload before voiding.',409);
    const result=await env.DB.batch([
      env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json,created_at) SELECT ?1,?2,?3,?4,'learning.assessment.mastery.void','lms_assessment',?5,'success',?6,?7 WHERE EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE organization_id=?2 AND id=?5 AND state_version=?8 AND status='graded') AND NOT EXISTS(SELECT 1 FROM lms_mastery_voids WHERE organization_id=?2 AND attempt_id=?5)").bind(crypto.randomUUID(),a.organizationId,x.campus_id,a.userId,id,safeMetadata({reason,attemptVersion:at.state_version}),now,at.state_version),
      env.DB.prepare("INSERT OR IGNORE INTO lms_mastery_voids(organization_id,attempt_id,reason,voided_by,voided_at) SELECT ?1,?2,?3,?4,?5 WHERE EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE organization_id=?1 AND id=?2 AND state_version=?6 AND status='graded')").bind(a.organizationId,id,reason,a.userId,now,at.state_version)
    ]);
    if(!result[1]?.meta.changes)return fail('This result changed or was already voided.',409);
    return Response.json({ok:true});
  }
  if(method==='PATCH'&&action==='result_override'){
    if(!a.permissions.has('lms.review'))return fail('Review permission is required.',403);
    const at=await first('SELECT * FROM lms_assessment_attempts WHERE id=?1 AND organization_id=?2',id,a.organizationId),x=at?await assessment(a,at.assessment_id):null;
    if(!at||!x||!await canTeach(env.DB,a,x))return fail('Attempt not found.',404);
    if(at.status!=='graded')return fail('Only fully graded attempts can be corrected.',409);
    const snap=parseSnapshot(at);if(!Array.isArray(snap?.questions))return fail('The original scoring snapshot is unavailable.',409);
    const max=snap.questions.reduce((sum:number,q:Assessment)=>sum+Number(q.awarded_points||0),0),score=validScore(b.score,max),reason=clean(b.reason,500);
    if(!max||score===null||reason.length<5)return fail('Enter a valid score and a reason of at least five characters.');
    if(!Number.isInteger(b.expectedVersion)||b.expectedVersion!==at.state_version)return fail('This result changed. Reload before correcting it.',409);
    const token=crypto.randomUUID(),pct=score/max*100,meta=safeMetadata({previousScore:at.total_score,previousPercentage:at.percentage,score,percentage:pct,max,reason});
    const result=await env.DB.batch([
      env.DB.prepare("UPDATE lms_assessment_attempts SET total_score=?1,percentage=?2,reviewed_by=?3,reviewed_at=?4,updated_at=?4,state_version=state_version+1,submission_key=?5 WHERE id=?6 AND organization_id=?7 AND status='graded' AND state_version=?8").bind(score,pct,a.userId,now,token,id,a.organizationId,at.state_version),
      env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json,created_at) SELECT ?1,?2,?3,?4,'learning.assessment.result.override','lms_assessment',?5,'success',?6,?7 WHERE EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE id=?5 AND organization_id=?2 AND submission_key=?8)").bind(crypto.randomUUID(),a.organizationId,x.campus_id,a.userId,id,meta,now,token)
    ]);
    if(!result[0]?.meta.changes)return fail('This result changed. Reload before correcting it.',409);
    return Response.json({ok:true});
  }
  if(method==='PATCH'&&action==='review'){
    if(!a.permissions.has('lms.review'))return fail('Review permission is required.',403);
    const at=await first('SELECT * FROM lms_assessment_attempts WHERE id=?1 AND organization_id=?2',id,a.organizationId),x=at?await assessment(a,at.assessment_id):null;
    if(!at||!x||!await canTeach(env.DB,a,x))return fail('Attempt not found.',404);
    if(!['submitted','graded'].includes(at.status))return fail('Only submitted attempts can be graded.',409);
    if(at.status==='graded'&&(!Number.isInteger(b.expectedVersion)||b.expectedVersion!==at.state_version||clean(b.reason,500).length<5))return fail('Regrading requires the current result version and a reason of at least five characters.',409);
    const snap=await snapshot(a,at,x),responses=await rows('SELECT * FROM lms_assessment_responses WHERE attempt_id=?1 AND organization_id=?2',id,a.organizationId),scores=list(b.scores),changes=[];
    const essays=(snap.questions as Assessment[]).filter(q=>q.question_type==='essay');
    let manual=0;
    for(const q of essays){const r=responses.find(r=>r.question_id===q.id),s=scores.find(s=>s.id===r?.id),score=validScore(s?.score,Number(q.awarded_points));if(!r||score===null)return fail('Every teacher-marked answer needs a score between zero and its maximum.');manual+=score;changes.push(env.DB.prepare('UPDATE lms_assessment_responses SET manual_score=?1,teacher_feedback=?2,updated_at=?3 WHERE id=?4 AND attempt_id=?5 AND organization_id=?6 AND EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE id=?5 AND state_version=?7)').bind(score,clean(s?.feedback,1000)||null,now,r.id,id,a.organizationId,at.state_version));}
    if(scores.some(s=>!responses.some(r=>r.id===s.id)))return fail('Invalid grading response.');
    const max=(snap.questions as Assessment[]).reduce((sum,q)=>sum+Number(q.awarded_points),0),total=Number(at.auto_score)+manual,pct=max?total/max*100:0;
    changes.push(env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json,created_at) SELECT ?1,?2,?3,?4,'learning.assessment.attempt.review','lms_assessment',?5,'success',?6,?7 WHERE EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE id=?5 AND organization_id=?2 AND state_version=?8 AND status IN ('submitted','graded'))").bind(crypto.randomUUID(),a.organizationId,x.campus_id,a.userId,id,safeMetadata({previousScore:at.total_score,score:total,pct,reason:at.status==='graded'?clean(b.reason,500):null}),now,at.state_version));
    changes.push(env.DB.prepare("UPDATE lms_assessment_attempts SET status='graded',manual_score=?1,total_score=?2,percentage=?3,teacher_feedback=?4,reviewed_by=?5,reviewed_at=?6,updated_at=?6,state_version=state_version+1 WHERE id=?7 AND organization_id=?8 AND state_version=?9").bind(manual,total,pct,clean(b.teacherFeedback,1200)||null,a.userId,now,id,a.organizationId,at.state_version));
    const result=await env.DB.batch(changes);if(!result.at(-1)?.meta.changes)return fail('This attempt changed. Reload before grading.',409);
    return Response.json({ok:true});
  }
  if(action==='bank'){
    const title=clean(b.title,160);if(!title)return fail('Bank title is required.');
    const subject=clean(b.subjectId,80)||null,grade=clean(b.gradeLevelId,80)||null;
    if(subject&&!await first('SELECT id FROM subjects WHERE id=?1 AND organization_id=?2',subject,a.organizationId)||grade&&!await first('SELECT id FROM grade_levels WHERE id=?1 AND organization_id=?2',grade,a.organizationId))return fail('Invalid bank academic scope.');
    if(method==='PATCH') {if(!await bankAccess(a,id))return fail('Bank not found.',404);await env.DB.prepare('UPDATE lms_question_banks SET title=?1,description=?2,subject_id=?3,grade_level_id=?4,status=?5,updated_at=?6 WHERE id=?7 AND organization_id=?8').bind(title,clean(b.description)||null,subject,grade,b.status==='archived'?'archived':'active',now,id,a.organizationId).run();}
    else {const bankId=crypto.randomUUID();await env.DB.prepare("INSERT INTO lms_question_banks (id,organization_id,title,description,subject_id,grade_level_id,status,created_by) VALUES (?1,?2,?3,?4,?5,?6,'active',?7)").bind(bankId,a.organizationId,title,clean(b.description)||null,subject,grade,a.userId).run();await audit(a,'learning.question_bank.create',bankId);return Response.json({ok:true,id:bankId});}
  }else return fail('Unsupported action.');
  await audit(a,`learning.${action}.update`,id);return Response.json({ok:true});
}
export async function DELETE(request:Request){
  const origin=requireSameOrigin(request);if(origin)return origin;const a=await authorize('assignments.manage');if(!a||!management(a))return fail('Permission denied.',403);
  if(!await enforceRateLimit(a,'lms.assessment.write',90,300))return fail('Too many changes.',429);
  const url=new URL(request.url),id=clean(url.searchParams.get('id'),80),kind=clean(url.searchParams.get('kind'),20);let table:string;
  if(kind==='bank'){if(!await bankAccess(a,id))return fail('Bank not found.',404);table='lms_question_banks';}
  else if(kind==='question'){const q=await first('SELECT bank_id FROM lms_questions WHERE id=?1 AND organization_id=?2',id,a.organizationId);if(!q||!await bankAccess(a,q.bank_id))return fail('Question not found.',404);const current=await first('SELECT version_no FROM lms_questions WHERE id=?1 AND organization_id=?2',id,a.organizationId);return questionBankAction(env.DB,a,{action:'question_status',id,expectedVersion:current!.version_no,reviewStatus:'archived'},'PATCH',id=>bankAccess(a,id),(action,id,meta)=>audit(a,action,id,meta));}
  else if(kind==='assessment'){const x=await assessment(a,id);if(!x||!await canTeach(env.DB,a,x))return fail('Assessment not found.',404);return assessmentBuilderAction(env.DB,a,{action:'assessment_status',id,expectedRevision:x.revision_no,status:'archived'},'PATCH',{bankAccess:id=>bankAccess(a,id),scopeValid:x=>scopeValid(a,x),questionSet:x=>questionSet(a,x),audit:(action,id,meta)=>audit(a,action,id,meta)});}
  else return fail('Invalid archive kind.');
  await env.DB.prepare(`UPDATE ${table} SET status='archived',updated_at=?1 WHERE id=?2 AND organization_id=?3`).bind(Date.now(),id,a.organizationId).run();await audit(a,`learning.${kind}.archive`,id);return Response.json({ok:true});
}
