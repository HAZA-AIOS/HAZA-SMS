import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,req,load,read,types} from './support/assessment-fixture.mjs';
const media={id:'media',kind:'image',description:'Fictional teaching diagram'};
const variants=[
 ['classification',{categories:['Living','Non-living'],items:[{text:'Leaf',categoryIndex:0},{text:'Stone',categoryIndex:1}],partialCredit:true}],
 ['hotspot',{media,areas:[{x:10,y:20,width:25,height:30}]}],
 ['diagram_label',{media,labels:['Leaf','Root'],regions:[{x:10,y:10,width:20,height:20,labelIndex:0},{x:40,y:60,width:20,height:20,labelIndex:1}],partialCredit:true}]
];
const content=(type,spec)=>({action:'question',bankId:'bank',questionType:type,prompt:'Fictional '+type+' '+crypto.randomUUID(),points:4,difficulty:'medium',responseSpec:spec,metadata:{topic:'Biology'}});
function correct(q){const s=JSON.parse(q.response_spec_json);return q.question_type==='classification'?Object.fromEntries(s.items.map(i=>[i.id,i.categoryId])):q.question_type==='hotspot'?{x:20,y:30}:Object.fromEntries(s.regions.map(r=>[r.id,r.labelId]));}
function seedMedia(t){t.sql.exec("INSERT INTO lms_question_media(id,organization_id,bank_id,r2_key,kind,content_type,size_bytes,original_name,description,created_by,created_at) VALUES('media','org','bank','test/media','image','image/png',100,'diagram.png','Fictional diagram','teacher',1)");}
async function publish(t,id){for(const reviewStatus of ['under_review','approved','published']){const version=t.sql.prepare('SELECT version_no FROM lms_questions WHERE id=?').get(id).version_no,r=await t.route.PATCH(req({action:'question_status',id,expectedVersion:version,reviewStatus},'PATCH'));assert.equal(r.status,200,await r.clone().text());}}
function student(t){t.setAuth({userId:'student-user',linkedStudentId:'student',linkedStaffId:null,organizationWide:false,permissions:new Set(['assignments.view'])});}
for(const [type,spec] of variants)test(type+': authoring, bounded scoring and private learner projection',()=>{
 const q={...types.authorQuestion(content(type,spec)),id:'q',awarded_points:4},s=JSON.parse(q.response_spec_json),p=types.publicQuestion(q),pub=JSON.parse(p.public_spec_json);
 assert.equal(types.validateQuestion(q),null);assert.equal(types.evaluateQuestion(q,{answer:correct(q)}).score,4);assert.equal(types.evaluateQuestion(q,{}).score,0);
 const encoded=JSON.stringify(pub);for(const key of ['categoryId','labelId','areas','partialCredit'])assert.ok(!encoded.includes('"'+key+'"'),key);
 assert.equal(p.response_spec_json,undefined);assert.equal(p.correct_answer,null);
 if(type==='classification'){assert.equal(types.evaluateQuestion(q,{answer:{[s.items[0].id]:s.items[0].categoryId}}).score,2);assert.throws(()=>types.evaluateQuestion(q,{answer:{foreign:'value'}}));}
 if(type==='diagram_label'){assert.equal(types.evaluateQuestion(q,{answer:{[s.regions[0].id]:s.regions[0].labelId}}).score,2);assert.throws(()=>types.evaluateQuestion(q,{answer:{[s.regions[0].id]:s.labels[0].id,[s.regions[1].id]:s.labels[0].id}}));}
 if(type==='hotspot'){assert.equal(types.evaluateQuestion(q,{answer:{x:35,y:50}}).score,4);assert.equal(types.evaluateQuestion(q,{answer:{x:36,y:50}}).score,0);for(const point of [{x:101,y:10},{x:10,y:-1},{x:'NaN',y:4},{x:0},[]])assert.throws(()=>types.evaluateQuestion(q,{answer:point}));}
});
test('advanced author specs reject malformed keys, rectangles and foreign media references',async()=>{
 for(const spec of [{media,areas:[{x:null,y:0,width:20,height:20}]},{media,areas:[{x:90,y:10,width:20,height:20}]},{media:{...media,id:'https://evil.test/a'},areas:[{x:1,y:1,width:2,height:2}]}])assert.throws(()=>types.authorQuestion(content('hotspot',spec)));
 assert.throws(()=>types.authorQuestion(content('classification',{categories:['Same','same'],items:[{text:'A',categoryIndex:0},{text:'B',categoryIndex:1}]})));
 const t=setup();t.teacher();const r=await t.route.POST(req(content('hotspot',variants[1][1])));assert.equal(r.status,400);assert.equal(t.sql.prepare("SELECT count(*) n FROM lms_questions WHERE question_type='hotspot'").get().n,0);t.sql.close();
});
for(const [type,spec] of variants)test(type+': full timed runner saves/restores and scores frozen evidence',async()=>{
 const t=setup();seedMedia(t);t.teacher();let r=await t.route.POST(req(content(type,spec)));assert.equal(r.status,200,await r.clone().text());const qid=(await r.json()).id;await publish(t,qid);
 r=await t.route.POST(req({action:'assessment',title:'Advanced timed test',campusId:'campus',academicYearId:'year',classId:'class',subjectId:'math',questionIds:[qid],runnerEnabled:true,timerMode:'question',timing:{defaultQuestionSeconds:60},durationMinutes:10,maxAttempts:1,status:'published',showResult:true}));assert.equal(r.status,200,await r.clone().text());const assessmentId=(await r.json()).id;
 const q=t.sql.prepare('SELECT * FROM lms_questions WHERE id=?').get(qid);student(t);r=await t.route.POST(req({action:'start',assessmentId}));assert.equal(r.status,200);const attemptId=(await r.json()).id;
 const call=(action,s,extra={})=>t.route.POST(req({action,attemptId,expectedVersion:s?.stateVersion,questionId:s?.current?.question?.id,...extra}));
 let state=await(await call('runner_state')).json();state=await(await call('runner_open',state)).json();const deadline=state.current.deadlineAt;
 const response={questionId:qid,answer:correct(q),selectedOptionIds:[]};
 state=await(await call('runner_save',state,{response})).json();assert.deepEqual(state.current.answer.answer,response.answer);assert.equal(state.current.deadlineAt,deadline);
 const restored=await(await call('runner_state')).json();assert.deepEqual(restored.current.answer,response);
 // Teacher edits cannot rewrite the already-started question snapshot.
 t.sql.prepare("UPDATE lms_questions SET response_spec_json='{}' WHERE id=?").run(qid);
 if(type==='hotspot'){
  t.sql.prepare('UPDATE lms_attempt_questions SET deadline_at=? WHERE attempt_id=? AND question_id=?').run(Date.now()-1,attemptId,qid);
  state=await(await call('runner_save',state,{response:{questionId:qid,answer:{x:99,y:99},selectedOptionIds:[]}})).json();assert.equal(state.discardedLateAnswer,true);
 }else state=await(await call('runner_next',state)).json();assert.equal(state.status,'graded');assert.equal(state.percentage,100);
 const saved=t.sql.prepare('SELECT * FROM lms_assessment_responses WHERE attempt_id=?').get(attemptId);assert.equal(saved.auto_score,4);assert.ok(types.describeResponse(q,saved).length);
 const snapshot=t.sql.prepare('SELECT snapshot_json FROM lms_assessment_attempts WHERE id=?').get(attemptId).snapshot_json;assert.equal(JSON.parse(snapshot).questions[0].response_spec_json,q.response_spec_json);t.sql.close();
});
test('internal JSON round trips regenerate private ids while preserving advanced answer mappings',()=>{
 for(const [type,spec] of variants){
  const q={...types.authorQuestion(content(type,spec)),id:'old',metadata_json:'{}'},raw={questionType:q.question_type,prompt:q.prompt,points:q.points,difficulty:q.difficulty,responseSpec:JSON.parse(q.response_spec_json)},copy=types.authorQuestion(raw);
  assert.equal(types.evaluateQuestion(copy,{answer:correct(copy)}).score,4);
  if(type==='classification')assert.notEqual(JSON.parse(copy.response_spec_json).items[0].id,JSON.parse(q.response_spec_json).items[0].id);
 }
});
test('audio is a private-school stimulus on existing question formats, not an answer-key channel',async()=>{
 const q={...types.authorQuestion(content('short_answer',{acceptedAnswers:['four'],media:{id:'audio',kind:'audio',description:'Listen and enter the spoken number.'}})),id:'audio-question'};
 const p=types.publicQuestion(q),s=JSON.parse(p.public_spec_json);assert.equal(s.media.kind,'audio');assert.equal(s.acceptedAnswers,undefined);assert.equal(types.evaluateQuestion(q,{answer:'four'}).score,4);
 const t=setup();seedMedia(t);t.teacher();const r=await t.route.POST(req(content('short_answer',{acceptedAnswers:['four'],media:{id:'media',kind:'audio',description:'Wrong type'}})));assert.equal(r.status,400);t.sql.close();
});
test('structured author form validates category numbers and nonempty image coordinates',()=>{
 const helpers=load(read('lib/advanced-question-authoring.ts'),{'./question-types':types}),form=new FormData();form.set('categories','Living\nNon-living');form.set('classificationItems','Plant | 1\nStone | 2');
 const parsed=helpers.advancedSpecFromForm('classification',form),q=types.authorQuestion(content('classification',parsed));assert.equal(types.evaluateQuestion(q,{answer:correct(q)}).score,4);
 form.set('regions','1, 2, , 4');assert.throws(()=>helpers.advancedSpecFromForm('hotspot',form));
 form.set('classificationItems','Plant | invalid');assert.throws(()=>helpers.advancedSpecFromForm('classification',form));
});
