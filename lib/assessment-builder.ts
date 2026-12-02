import type {D1Database} from '@cloudflare/workers-types';
import type {AuthzContext} from './authorization';
import {canTeach,enrolled,type Assessment as Row} from './assessment-safety';
import {parseObject,validateQuestion} from './question-types';
import {timingSettings,TIMER_MODES} from './assessment-timing';
export const ASSESSMENT_MODES=[{id:'practice',label:'Practice',enabled:true},{id:'topic_quiz',label:'Topic quiz',enabled:true},{id:'formal',label:'Formal LMS test',enabled:true},{id:'level_challenge',label:'Level challenge',enabled:true},{id:'certification',label:'Final certification — planned',enabled:false}];
const text=(v:unknown)=>String(v??'').trim();
const fail=(error:string,status=400)=>Response.json({error},{status});
const array=(v:unknown):any[]=>{if(Array.isArray(v))return v;if(typeof v==='string'){try{const p=JSON.parse(v);if(Array.isArray(p))return p;}catch{}}return [];};
const date=(value:unknown)=>{if(value===null||value==='')return null;const n=typeof value==='number'?value:Date.parse(text(value));if(!Number.isFinite(n))throw Error('Invalid availability date.');return n;};
export function pickQuestions(plan:Row,random=true):Row[]{
 const shuffle=(arr:Row[])=>{const out=[...arr];if(random)for(let i=out.length-1;i>0;i--){const a=new Uint32Array(1);crypto.getRandomValues(a);const j=a[0]%(i+1);[out[i],out[j]]=[out[j],out[i]];}return out;};
 if(plan.config.selection_mode==='manual')return plan.config.shuffle_questions?shuffle(plan.questions):[...plan.questions];
 const used=new Set<string>(),selected:Row[]=[];
 for(const row of plan.blueprint){const pool=shuffle(plan.questions.filter((q:Row)=>row.questionIds.includes(q.id)&&!used.has(q.id)));if(pool.length<row.count)throw Error('Question pool cannot fulfil the blueprint.');for(const q of pool.slice(0,row.count)){used.add(q.id);selected.push(q);}}
 return plan.config.shuffle_questions?shuffle(selected):selected;
}
export async function loadPublishedPlan(db:D1Database,organizationId:string,x:Row){
 if(!x.published_version)return null;
 const version=await db.prepare('SELECT snapshot_json FROM lms_assessment_versions WHERE organization_id=?1 AND assessment_id=?2 AND version_no=?3').bind(organizationId,x.id,x.published_version).first<{snapshot_json:string}>();
 if(!version)throw Error('Published assessment snapshot is missing.');return JSON.parse(version.snapshot_json);
}
type Dependencies={bankAccess:(id:string)=>Promise<Row|null>;scopeValid:(x:Row)=>Promise<boolean>;questionSet:(x:Row)=>Promise<Row[]>;audit:(action:string,id:string,meta?:Record<string,unknown>)=>Promise<void>};
export async function assessmentBuilderAction(db:D1Database,a:AuthzContext,b:Row,method:string,deps:Dependencies):Promise<Response>{
 const first=(sql:string,...args:any[])=>db.prepare(sql).bind(...args).first<Row>();
 const rows=async(sql:string,...args:any[])=>(await db.prepare(sql).bind(...args).all<Row>()).results;
 try{
  const prior=b.id?await first('SELECT * FROM lms_assessments WHERE id=?1 AND organization_id=?2',text(b.id),a.organizationId):null;
  if(b.id&&(!prior||!await canTeach(db,a,prior)))return fail('Assessment not found.',404);
  if(method==='PATCH'&&!prior)return fail('Assessment not found.',404);
  if(prior&&b.expectedRevision!==undefined&&Number(b.expectedRevision)!==Number(prior.revision_no))return fail('Assessment changed. Reload before saving.',409);
  if(prior&&b.builderVersion===1&&b.expectedRevision===undefined)return fail('An expected assessment revision is required.');
  for(const key of ['questionIds','studentIds','blueprint','requiredTopics'])if(b[key]!==undefined&&!Array.isArray(b[key]))return fail(`Invalid ${key} list.`);
  const id=prior?.id||crypto.randomUUID();
  const count=await first('SELECT count(*) n FROM lms_assessment_attempts WHERE assessment_id=?1 AND organization_id=?2',id,a.organizationId),hasAttempts=!!count?.n;
  const masteryLink=prior?await first('SELECT pathway_id FROM lms_mastery_pathway_assessments WHERE assessment_id=?1 AND organization_id=?2',id,a.organizationId):null;
  const status=text(b.status||prior?.status||'draft');if(!['draft','published','closed','archived'].includes(status))return fail('Invalid assessment status.');
  if(b.action==='assessment_status'){
   if(!prior)return fail('Assessment not found.',404);
   if(status==='published'&&!ASSESSMENT_MODES.find(m=>m.id===prior.assessment_type)?.enabled)return fail('This assessment mode is not yet available.');
   if(status==='published'&&!prior.published_version){if(prior.revision_key!==null)return fail('Preview and publish the assessment through the builder first.');const legacy=await deps.questionSet(prior);if(!legacy.length||legacy.some(q=>q.status!=='active'||q.review_status!=='published'||validateQuestion(q)))return fail('Legacy assessment requires valid published questions before reopening.');}
   if(status==='draft'&&(hasAttempts||masteryLink))return fail('A linked or attempted assessment cannot return to draft.');
   if(status==='published'&&a.linkedStaffId&&!a.organizationWide){const settings=await first('SELECT teacher_can_publish FROM lms_settings WHERE organization_id=?1',a.organizationId);if(settings?.teacher_can_publish===0)return fail('School settings require administrator publication.',403);}
   const r=await db.prepare('UPDATE lms_assessments SET status=?1,show_result=?2,revision_no=revision_no+1,updated_at=?3 WHERE id=?4 AND organization_id=?5 AND revision_no=?6').bind(status,b.showResult===undefined?prior.show_result:b.showResult?1:0,Date.now(),id,a.organizationId,prior.revision_no).run();
   if(!r.meta.changes)return fail('Assessment changed. Reload before saving.',409);await deps.audit('learning.assessment.status',id,{status,showResult:b.showResult??prior.show_result});return Response.json({ok:true,id});
  }
  if(masteryLink)return fail('This assessment is linked to a mastery pathway and its content cannot be changed.',409);
  const value=(key:string,column:string,fallback:unknown)=>b[key]!==undefined?b[key]:prior?.[column]??fallback;
  const x:Row={id,organization_id:a.organizationId,campus_id:value('campusId','campus_id',a.activeCampusId),academic_year_id:value('academicYearId','academic_year_id',null),class_id:value('classId','class_id',null),section_id:value('sectionId','section_id',null)||null,subject_id:value('subjectId','subject_id',null),term_id:value('termId','term_id',null)||null};
  if(!await deps.scopeValid(x))return fail('A valid authorized year, campus, class, subject and section are required.');
  if(x.term_id&&!await first("SELECT id FROM academic_terms WHERE id=?1 AND organization_id=?2 AND academic_year_id=?3 AND status='active'",x.term_id,a.organizationId,x.academic_year_id))return fail('Term does not belong to the academic year.');
  const title=text(value('title','title','')),instructions=text(value('instructions','instructions','')),mode=text(value('assessmentType','assessment_type','topic_quiz'));
  if(!title||title.length>160||instructions.length>4000||!ASSESSMENT_MODES.some(m=>m.id===mode))return fail('Invalid title, instructions or assessment mode.');
  const duration=Number(value('durationMinutes','duration_minutes',30)),limit=Number(value('maxAttempts','max_attempts',mode==='practice'?0:1)),pass=Number(value('passMark','pass_mark',60));
  const timer=text(value('timerMode','timer_mode',mode==='practice'?'none':'assessment'));
  const runner=value('runnerEnabled','runner_enabled',false)?1:0,timing=timingSettings(value('timing','timing_json',{}));
  if(!(TIMER_MODES as readonly string[]).includes(timer)||!runner&&!['none','assessment'].includes(timer)||timer==='practice'&&mode!=='practice'||!Number.isInteger(duration)||duration<1||duration>1440||!Number.isInteger(limit)||limit<0||limit>100||limit===0&&mode!=='practice'||!Number.isFinite(pass)||pass<0||pass>100)return fail('Invalid duration, timer, attempts or pass mark.');
  const opens=date(value('opensAt','opens_at',null)),closes=date(value('closesAt','closes_at',null));if(opens!==null&&closes!==null&&closes<=opens)return fail('Closing time must follow opening time.');
  const selection=text(value('selectionMode','selection_mode','manual')),assignment=text(value('assignmentMode','assignment_mode','class'));
  if(!['manual','blueprint'].includes(selection)||!['class','students'].includes(assignment))return fail('Invalid selection or assignment mode.');
  const required=array(value('requiredTopics','required_topics_json',[])).map(text);if(required.length>20||required.some(t=>!t||t.length>160)||new Set(required).size!==required.length)return fail('Invalid required topic list.');
  const ids=b.questionIds===undefined&&prior?(await rows('SELECT question_id FROM lms_assessment_questions WHERE assessment_id=?1 AND organization_id=?2 ORDER BY sort_order',id,a.organizationId)).map(q=>q.question_id):array(b.questionIds).map(text);
  if(ids.length>100||new Set(ids).size!==ids.length)return fail('Select at most 100 distinct questions.');
  const studentIds=b.studentIds===undefined&&prior?(await rows('SELECT student_id FROM lms_assessment_assignments WHERE assessment_id=?1 AND organization_id=?2',id,a.organizationId)).map(s=>s.student_id):array(b.studentIds).map(text);
  if(studentIds.length>200||studentIds.some(s=>!s)||new Set(studentIds).size!==studentIds.length)return fail('Select at most 200 distinct students.');
  if(assignment==='students')for(const studentId of studentIds)if(!await enrolled(db,a,x,studentId,true))return fail('A selected student is outside this enrollment scope.');
  const config={...x,runner_enabled:runner,timing_json:JSON.stringify(timing),title,instructions,assessment_type:mode,timer_mode:timer,duration_minutes:duration,max_attempts:limit,pass_mark:pass,assignment_mode:assignment,selection_mode:selection,required_topics_json:JSON.stringify(required),shuffle_questions:value('shuffleQuestions','shuffle_questions',false)?1:0,show_result:value('showResult','show_result',true)?1:0,opens_at:opens,closes_at:closes};
  if(mode==='level_challenge'&&(!runner||!config.show_result))return fail('Level challenges require the question runner and visible results.');
  const previousBlueprint=array(value('blueprint','blueprint_json',[]));if(previousBlueprint.length>10)return fail('Use at most ten blueprint rows.');
  const blueprint=previousBlueprint.map((r:Row)=>({bankId:text(r.bankId),topic:text(r.topic),difficulty:text(r.difficulty),count:Number(r.count)}));
  if(blueprint.some(r=>r.topic.length>160||!['','easy','medium','hard'].includes(r.difficulty)||!Number.isInteger(r.count)||r.count<1||r.count>100)||blueprint.reduce((n,r)=>n+r.count,0)>100)return fail('Invalid blueprint count, topic or difficulty.');
  if(hasAttempts)return fail('Content and assignments are locked after an attempt starts. Create a new assessment; use status controls to close or release results.',409);
  const issues:string[]=[],questions:Row[]=[],checks:Row[]=[];
  const c=await first('SELECT grade_level_id FROM classes WHERE id=?1 AND organization_id=?2',x.class_id,a.organizationId),cache=new Map<string,Row|null>();
  async function bank(bankId:string){if(!cache.has(bankId))cache.set(bankId,await deps.bankAccess(bankId));return cache.get(bankId);}
  async function eligible(q:Row){const qb=await bank(q.bank_id);return !!qb&&qb.status==='active'&&(!qb.subject_id||qb.subject_id===x.subject_id)&&(!qb.grade_level_id||qb.grade_level_id===c?.grade_level_id)&&q.status==='active'&&q.review_status==='published'&&!validateQuestion(q);}
  const allOptions=await rows('SELECT * FROM lms_question_options WHERE organization_id=?1 ORDER BY sort_order',a.organizationId);
  async function withOptions(q:Row){q.options=allOptions.filter(o=>o.question_id===q.id);q.awarded_points=Number(q.points);return q;}
  const planRows:Row[]=[];
  if(selection==='manual'){
   for(const qid of ids){const q=await first('SELECT * FROM lms_questions WHERE id=?1 AND organization_id=?2',qid,a.organizationId);if(!q||!await eligible(await withOptions(q)))return fail('A selected question is unavailable or outside the subject/grade scope.');questions.push(q);}
   if(!questions.length)issues.push('Select at least one published question.');
   for(const topic of required)if(!questions.some(q=>parseObject(q.metadata_json).topic===topic))issues.push(`Required topic has no question: ${topic}`);
  }else{
   if(!blueprint.length)issues.push('Add at least one blueprint row.');
   const all=await rows("SELECT * FROM lms_questions WHERE organization_id=?1 AND status='active' AND review_status='published' ORDER BY id",a.organizationId);
   const used=new Set<string>();
   for(const r of blueprint){if(!r.bankId||!await bank(r.bankId))return fail('Select an authorized question bank for every blueprint row.');const pool:Row[]=[];
    for(const raw of all.filter(q=>q.bank_id===r.bankId&&(!r.difficulty||q.difficulty===r.difficulty)&&(!r.topic||parseObject(q.metadata_json).topic===r.topic))){const q=await withOptions(raw);if(await eligible(q))pool.push(q);}
    if(pool.length>500)return fail('A blueprint row exceeds 500 candidates. Add topic or difficulty filters.');
    if(new Set(pool.map(q=>q.awarded_points)).size>1)issues.push('Candidates within each blueprint row must have equal marks.');
    if(pool.length<r.count)issues.push(`Blueprint row needs ${r.count} questions but has ${pool.length} eligible candidates.`);
    if(pool.some(q=>used.has(q.id)))issues.push('Blueprint rows overlap. Use distinct topic/difficulty filters.');
    pool.forEach(q=>{used.add(q.id);if(!questions.some(x=>x.id===q.id))questions.push(q);});planRows.push({...r,questionIds:pool.map(q=>q.id)});checks.push({...r,poolCount:pool.length});
   }
   for(const topic of required)if(!blueprint.some(r=>r.topic===topic&&r.count>=1))issues.push(`Reserve a blueprint row for required topic: ${topic}`);
  }
  if(questions.length>1000)return fail('The total frozen pool exceeds 1,000 questions. Narrow the blueprint.');
  if(JSON.stringify(questions).length>1500000)return fail('The frozen pool is too large. Narrow the blueprint.');
  if(assignment==='students'&&!studentIds.length)issues.push('Select at least one enrolled student.');
  const audience=await rows("SELECT student_id FROM enrollments WHERE organization_id=?1 AND campus_id=?2 AND academic_year_id=?3 AND class_id=?4 AND (?5 IS NULL OR section_id=?5) AND status='active'",a.organizationId,x.campus_id,x.academic_year_id,x.class_id,x.section_id);
  if(assignment==='class'&&!audience.length)issues.push('No active enrolled students match this class/section.');
  if(!ASSESSMENT_MODES.find(m=>m.id===mode)?.enabled)issues.push('This mode depends on later mastery/timer/certification sprints and cannot yet be published.');
  const plan={version:1,config,blueprint:planRows,questions,assignedStudentIds:assignment==='students'?studentIds:[]};
  const selected=issues.length?[]:pickQuestions(plan,false),summary={issues,canPublish:issues.length===0,questionCount:selection==='manual'?questions.length:blueprint.reduce((n,r)=>n+r.count,0),poolCount:questions.length,audienceCount:assignment==='students'?studentIds.length:audience.length,marks:selection==='manual'?questions.reduce((n,q)=>n+q.awarded_points,0):planRows.reduce((n,r)=>n+r.count*(questions.find(q=>r.questionIds.includes(q.id))?.awarded_points||0),0),blueprint:checks,preview:selected.map(q=>({id:q.id,prompt:q.prompt,points:q.awarded_points,question_type:q.question_type,topic:parseObject(q.metadata_json).topic||''})),formalGradeSync:false,credentialsEnabled:false};
  if(b.action==='assessment_preview')return Response.json(summary,{headers:{'cache-control':'private, no-store'}});
  if(status==='published'){
   if(issues.length)return Response.json({error:'Publication checks failed.',issues},{status:400});
   const settings=await first('SELECT teacher_can_publish FROM lms_settings WHERE organization_id=?1',a.organizationId);if(a.linkedStaffId&&!a.organizationWide&&settings?.teacher_can_publish===0)return fail('School settings require administrator publication.',403);
  }
  if(!prior&&['closed','archived'].includes(status))return fail('Create a draft or publish a validated assessment first.');
  const previousVersion=await first('SELECT max(version_no) n FROM lms_assessment_versions WHERE assessment_id=?1 AND organization_id=?2',id,a.organizationId);
  const now=Date.now(),token=crypto.randomUUID(),next=Number(prior?.revision_no||0)+1,pubVersion=status==='published'?Number(previousVersion?.n||0)+1:null;
  const columns=['campus_id','academic_year_id','class_id','section_id','subject_id','term_id','title','instructions','assessment_type','timer_mode','duration_minutes','max_attempts','pass_mark','assignment_mode','selection_mode','required_topics_json','shuffle_questions','show_result','opens_at','closes_at','runner_enabled','timing_json'];
  const values=columns.map(k=>config[k as keyof typeof config]);const jsonBlueprint=JSON.stringify(blueprint);
  const stmts=prior?[db.prepare(`UPDATE lms_assessments SET ${columns.map((k,i)=>`${k}=?${i+1}`).join(',')},blueprint_json=?23,status=?24,revision_no=?25,revision_key=?26,published_version=?27,updated_at=?28 WHERE id=?29 AND organization_id=?30 AND revision_no=?31 AND NOT EXISTS(SELECT 1 FROM lms_assessment_attempts WHERE assessment_id=?29 AND organization_id=?30)`).bind(...values,jsonBlueprint,status,next,token,pubVersion,now,id,a.organizationId,prior.revision_no)]:[db.prepare(`INSERT INTO lms_assessments(id,organization_id,${columns.join(',')},blueprint_json,status,revision_no,revision_key,published_version,created_by) VALUES (${Array.from({length:30},(_,i)=>'?'+(i+1)).join(',')})`).bind(id,a.organizationId,...values,jsonBlueprint,status,next,token,pubVersion,a.userId)];
  if(prior){stmts.push(db.prepare('DELETE FROM lms_assessment_questions WHERE assessment_id=?1 AND organization_id=?2 AND EXISTS(SELECT 1 FROM lms_assessments WHERE id=?1 AND revision_key=?3)').bind(id,a.organizationId,token));stmts.push(db.prepare('DELETE FROM lms_assessment_assignments WHERE assessment_id=?1 AND organization_id=?2 AND EXISTS(SELECT 1 FROM lms_assessments WHERE id=?1 AND revision_key=?3)').bind(id,a.organizationId,token));}
  if(selection==='manual')ids.forEach((qid,i)=>stmts.push(db.prepare('INSERT INTO lms_assessment_questions(organization_id,assessment_id,question_id,sort_order) SELECT ?1,?2,?3,?4 WHERE EXISTS(SELECT 1 FROM lms_assessments WHERE id=?2 AND revision_key=?5)').bind(a.organizationId,id,qid,i+1,token)));
  if(assignment==='students')studentIds.forEach(sid=>stmts.push(db.prepare('INSERT INTO lms_assessment_assignments(organization_id,assessment_id,student_id,created_by) SELECT ?1,?2,?3,?4 WHERE EXISTS(SELECT 1 FROM lms_assessments WHERE id=?2 AND revision_key=?5)').bind(a.organizationId,id,sid,a.userId,token)));
  if(status==='published')stmts.push(db.prepare('INSERT INTO lms_assessment_versions(id,organization_id,assessment_id,version_no,snapshot_json,created_by) SELECT ?1,?2,?3,?4,?5,?6 WHERE EXISTS(SELECT 1 FROM lms_assessments WHERE id=?3 AND revision_key=?7)').bind(crypto.randomUUID(),a.organizationId,id,pubVersion,JSON.stringify(plan),a.userId,token));
  const result=await db.batch(stmts);if(prior&&!result[0].meta.changes)return fail('Assessment changed. Reload before saving.',409);
  await deps.audit(status==='published'?'learning.assessment.publish':'learning.assessment.save',id,{revision:next,publishedVersion:pubVersion,questionCount:summary.questionCount,assignmentMode:assignment});return Response.json({ok:true,id,revision:next,status,checks:summary});
 }catch(e){if(/SQL|D1|constraint|database/i.test(String(e)))throw e;return fail(e instanceof Error?e.message:'Invalid assessment configuration.');}
}
