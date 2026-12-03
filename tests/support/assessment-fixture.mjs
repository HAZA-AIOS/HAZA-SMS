import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
const root=new URL('../../',import.meta.url),read=p=>readFileSync(new URL(p,root),'utf8');
function load(src,deps={}){const exports={};new Function('require','exports',ts.transpile(src,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(name=>{assert.ok(deps[name],name);return deps[name]},exports);return exports;}
const safety=load(read('lib/assessment-safety.ts'));
const types=load(read('lib/question-types.ts'));
const timing=load(read('lib/assessment-timing.ts'),{'./question-types':types});
const runner=load(read('lib/assessment-runner.ts'),{'./question-types':types,'./assessment-safety':safety});
const runnerAdmin=load(read('lib/assessment-runner-admin.ts'),{'./question-types':types,'./assessment-safety':safety});
const builder=load(read('lib/assessment-builder.ts'),{'./question-types':types,'./assessment-safety':safety,'./assessment-timing':timing});
const bank=load(read('lib/question-bank.ts'),{'./question-types':types,'./assessment-safety':safety});
const masteryEvidence=load(read('lib/mastery-evidence.ts'));
const masteryProgression=load(read('lib/mastery-progression.ts'));
const masteryPathways=load(read('lib/mastery-pathways.ts'),{'./mastery-evidence':masteryEvidence,'./mastery-progression':masteryProgression,'./assessment-safety':safety,'./assessment-builder':builder});
function setup(withSprint14=true){
 const sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('drizzle',root)).filter(x=>/^\d{4}_.+\.sql$/.test(x)).sort())if(withSprint14||(!f.startsWith('0080_')&&!f.startsWith('0089_')))sql.exec(read('drizzle/'+f));
 // Isolated fictional scope fixtures; unrelated school setup fields are omitted deliberately.
 sql.exec('PRAGMA foreign_keys=OFF');
 sql.exec(`INSERT INTO organizations(id,name,slug) VALUES('org','Test school','test'),('other','Other','other');
 INSERT INTO users(id,email,display_name) VALUES('teacher','teacher@test.invalid','Teacher');
 INSERT INTO campuses(id,organization_id,name,code) VALUES('campus','org','Main','M'),('campus2','org','Second','S'),('foreign','other','Other','O');
 INSERT INTO academic_years(id,organization_id,name,starts_on,ends_on) VALUES('year','org','2026','2026-01-01','2026-12-31');
 INSERT INTO classes(id,organization_id,campus_id,name,code) VALUES('class','org','campus','Grade 6','G6'),('wrong','org','campus','Grade 7','G7');
 INSERT INTO subjects(id,organization_id,name,code) VALUES('math','org','Math','M');
 INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name) VALUES('student','org','campus','S1','Fictional'),('peer','org','campus','S2','Peer'),('outsider','other','foreign','X','Other');
 INSERT INTO enrollments(id,organization_id,student_id,academic_year_id,campus_id,class_id) VALUES('en','org','student','year','campus','class'),('en2','org','peer','year','campus','wrong');
 INSERT INTO teacher_subject_assignments(id,organization_id,academic_year_id,campus_id,staff_id,subject_id,class_id,assigned_by) VALUES('ta','org','year','campus','staff','math','class','teacher');
 INSERT INTO lms_question_banks(id,organization_id,title,subject_id,created_by) VALUES('bank','org','Numbers','math','teacher');
 INSERT INTO lms_questions(id,organization_id,bank_id,question_type,prompt,correct_answer,points) VALUES('q','org','bank','short_answer','2+2?','4',2),('essay','org','bank','essay','Explain',NULL,3);
 INSERT INTO lms_assessments(id,organization_id,campus_id,academic_year_id,class_id,subject_id,title,status,duration_minutes,max_attempts,show_result,created_by) VALUES('test','org','campus','year','class','math','Test','published',30,2,0,'teacher'),('wrongtest','org','campus','year','wrong','math','Wrong class','published',30,1,1,'other'),('campustest','org','campus2','year','class','math','Wrong campus','published',30,1,1,'teacher');
 INSERT INTO lms_assessment_questions(organization_id,assessment_id,question_id,sort_order) VALUES('org','test','q',1),('org','wrongtest','q',1);`);
 let auth={organizationId:'org',userId:'student-user',activeCampusId:'campus',organizationWide:false,allowedCampusIds:new Set(['campus']),permissions:new Set(['assignments.view']),linkedStudentId:'student',linkedStaffId:null,linkedGuardianId:null};
 const prepare=query=>{let args=[];return{bind(...v){args=v;return this},query,async run(){const order=[];const q=query.replace(/\?(\d+)/g,(_,n)=>{order.push(args[Number(n)-1]);return '?'});const r=sql.prepare(q).run(...order);return {success:true,meta:{changes:Number(r.changes)}}},async first(){const order=[];const q=query.replace(/\?(\d+)/g,(_,n)=>{order.push(args[Number(n)-1]);return '?'});return sql.prepare(q).get(...order)||null},async all(){const order=[];const q=query.replace(/\?(\d+)/g,(_,n)=>{order.push(args[Number(n)-1]);return '?'});return{results:sql.prepare(q).all(...order)}}}};
 let queue=Promise.resolve();const env={DB:{prepare,batch(stmts){const result=queue.then(async()=>{sql.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(/^SELECT/i.test(s.query)?await s.all():await s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}});queue=result.catch(()=>{});return result;}}};
 const route=load(read('app/api/learning/assessments/route.ts'),{'cloudflare:workers':{env},'../../../../lib/authorization':{authorize:async p=>auth.permissions.has(p)?auth:null},'../../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true,safeMetadata:JSON.stringify},'../../../../lib/assessment-safety':safety,'../../../../lib/question-types':types,'../../../../lib/question-bank':bank,'../../../../lib/assessment-builder':builder,'../../../../lib/assessment-runner':runner,'../../../../lib/assessment-runner-admin':runnerAdmin,'../../../../lib/assessment-timing':timing,'../../../../lib/mastery-evidence':masteryEvidence,'../../../../lib/mastery-pathways':masteryPathways});
 return{sql,route,env,getAuth:()=>auth,types,bank,setAuth:x=>{auth={...auth,...x}},teacher:()=>{auth={...auth,userId:'teacher',linkedStudentId:null,linkedGuardianId:null,linkedStaffId:'staff',permissions:new Set(['assignments.view','assignments.manage','lms.review'])}},admin:()=>{auth={...auth,userId:'teacher',organizationWide:true,linkedStudentId:null,linkedGuardianId:null,linkedStaffId:null,permissions:new Set(['assignments.view','assignments.manage','lms.review'])}}};
}
const req=(body,method='POST')=>new Request('https://school.test/api/learning/assessments',{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
const start=async t=>{const r=await t.route.POST(req({action:'start',assessmentId:'test'}));assert.equal(r.status,200,await r.clone().text());return(await r.json()).id};
const submit=(t,id,answers=[{questionId:'q',answer:'4'}])=>t.route.POST(req({action:'submit',attemptId:id,answers}));

export {setup,req,start,submit,load,read,types};
