import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,req,load,read,types} from './support/assessment-fixture.mjs';
const safety=load(read('lib/assessment-safety.ts')),media=load(read('lib/question-media.ts'),{'./assessment-safety':safety,'./question-types':types});
const png=new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0]);
function apis(t){
 const stored=new Map();let writes=0;
 t.env.BUCKET={async put(key,bytes){writes++;stored.set(key,new Uint8Array(bytes));},async delete(key){stored.delete(key);},async get(key,options){const bytes=stored.get(key);if(!bytes)return null;const r=options?.range,chunk=r?bytes.slice(r.offset,r.offset+r.length):bytes;return {body:new Blob([chunk]).stream()};}};
 const authorization={authorize:async p=>t.getAuth().permissions.has(p)?t.getAuth():null};
 const security={requireSameOrigin:()=>null,enforceRateLimit:async()=>true,safeMetadata:JSON.stringify};
 const forms=load(read('lib/public-forms.ts'),{'cloudflare:workers':{env:t.env}});
 return {writes:()=>writes,stored,upload:load(read('app/api/learning/question-media/route.ts'),{'cloudflare:workers':{env:t.env},'../../../../lib/authorization':authorization,'../../../../lib/security':security,'../../../../lib/public-forms':forms,'../../../../lib/question-media':media}),
 download:load(read('app/api/learning/question-media/[id]/route.ts'),{'cloudflare:workers':{env:t.env},'../../../../../lib/authorization':authorization,'../../../../../lib/question-media':media})};
}
function uploadRequest({bank='bank',mime='image/png',bytes=png,description='Fictional diagram'}={}){
 const f=new FormData();f.set('bankId',bank);f.set('description',description);f.set('file',new File([bytes],'diagram.png',{type:mime}));return new Request('https://school.test/api/learning/question-media',{method:'POST',body:f});
}
const download=(a,id,range)=>a.download.GET(new Request('https://school.test/api/learning/question-media/'+id,{headers:range?{range}:{}}),{params:Promise.resolve({id})});
test('uploads require authorized banks, verified safe signatures and immutable metadata',async()=>{
 const t=setup();t.teacher();const a=apis(t);
 assert.equal((await a.upload.POST(uploadRequest({bank:'foreign'}))).status,404);assert.equal(a.writes(),0);
 assert.equal((await a.upload.POST(uploadRequest({mime:'image/svg+xml',bytes:new TextEncoder().encode('<svg onload=alert(1)>')}))).status,400);
 assert.equal((await a.upload.POST(uploadRequest({bytes:new TextEncoder().encode('not a real PNG file')}))).status,400);
 const r=await a.upload.POST(uploadRequest());assert.equal(r.status,200,await r.clone().text());const m=await r.json();assert.equal(m.kind,'image');assert.equal(a.writes(),1);
 assert.throws(()=>t.sql.exec("UPDATE lms_question_media SET description='Changed'"),/immutable/);
 const fetched=await download(a,m.id);assert.equal(fetched.status,200);assert.equal(fetched.headers.get('content-type'),'image/png');assert.equal(fetched.headers.get('cache-control'),'private, no-store');assert.deepEqual(new Uint8Array(await fetched.arrayBuffer()),png);
 const range=await download(a,m.id,'bytes=0-3');assert.equal(range.status,206);assert.equal(range.headers.get('content-range'),'bytes 0-3/12');assert.equal((await range.arrayBuffer()).byteLength,4);
 assert.equal((await download(a,m.id,'bytes=99-')).status,416);
 t.setAuth({organizationId:'other'});assert.equal((await download(a,m.id)).status,404);t.sql.close();
});
test('students get media only for their opened current question; completion and another identity revoke access',async()=>{
 const t=setup();t.teacher();const a=apis(t),m=await(await a.upload.POST(uploadRequest())).json();
 const body={action:'question',bankId:'bank',questionType:'hotspot',prompt:'Select the region',points:4,difficulty:'easy',metadata:{topic:'Diagram'},responseSpec:{media:m,areas:[{x:10,y:20,width:20,height:20}]}};
 const created=await t.route.POST(req(body));assert.equal(created.status,200);const qid=(await created.json()).id;
 for(const reviewStatus of ['under_review','approved','published']){const expectedVersion=t.sql.prepare('SELECT version_no FROM lms_questions WHERE id=?').get(qid).version_no;assert.equal((await t.route.PATCH(req({action:'question_status',id:qid,expectedVersion,reviewStatus},'PATCH'))).status,200);}
 const assessment=await t.route.POST(req({action:'assessment',title:'Media quiz',campusId:'campus',academicYearId:'year',classId:'class',subjectId:'math',questionIds:[qid],runnerEnabled:true,timerMode:'question',timing:{defaultQuestionSeconds:60},durationMinutes:10,maxAttempts:1,status:'published'}));assert.equal(assessment.status,200);const assessmentId=(await assessment.json()).id;
 t.setAuth({userId:'student-user',linkedStudentId:'student',linkedStaffId:null,permissions:new Set(['assignments.view'])});
 assert.equal((await download(a,m.id)).status,404);
 const started=await(await t.route.POST(req({action:'start',assessmentId}))).json(),attemptId=started.id;
 assert.equal((await download(a,m.id)).status,404);
 let state=await(await t.route.POST(req({action:'runner_state',attemptId}))).json();
 state=await(await t.route.POST(req({action:'runner_open',attemptId,expectedVersion:state.stateVersion}))).json();
 assert.equal((await download(a,m.id)).status,200);
 t.setAuth({linkedStudentId:'peer'});assert.equal((await download(a,m.id)).status,404);
 t.setAuth({linkedStudentId:'student'});
 state=await(await t.route.POST(req({action:'runner_next',attemptId,expectedVersion:state.stateVersion,questionId:qid,response:{questionId:qid,answer:{x:15,y:25},selectedOptionIds:[]}}))).json();
 assert.equal(state.status,'graded');assert.equal((await download(a,m.id)).status,404);
 t.setAuth({linkedStudentId:null,linkedGuardianId:'guardian'});assert.equal((await download(a,m.id)).status,404);
 t.sql.close();
});
test('audio byte signatures and range bounds are explicit',()=>{
 assert.equal(media.questionMediaType(new TextEncoder().encode('ID3something audio'),'audio/mpeg'),'audio');
 assert.equal(media.questionMediaType(new TextEncoder().encode('RIFF0000WAVE00'),'audio/wav'),'audio');
 assert.equal(media.questionMediaType(new TextEncoder().encode('OggS000000000'),'audio/ogg'),'audio');
 assert.equal(media.questionMediaType(png,'audio/mpeg'),null);
 assert.deepEqual(media.mediaRange('bytes=-3',12),{offset:9,length:3});
 for(const h of ['bytes=-0','bytes=3-1','bytes=0-1,2-3','wrong'])assert.throws(()=>media.mediaRange(h,12));
});
