import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,load,read} from './support/assessment-fixture.mjs';

test('academic preview executes against the real schema and does not queue or send messages',async()=>{
 const t=setup();
 t.sql.prepare(`INSERT INTO assessments(id,organization_id,campus_id,academic_year_id,examination_type_id,class_id,subject_id,title,assessment_date,status,created_by,published_at) VALUES('exam','org','campus','year','type','class','math','October Mathematics','2026-10-28','published','teacher',?)`).run(Date.now());
 const auth={...t.getAuth(),organizationWide:true,permissions:new Set(['communications.view','whatsapp.manage']),campuses:[{id:'campus',isMain:1}]};
 const helper=load(read('lib/whatsapp-academic.ts'),{'cloudflare:workers':{env:t.env}});
 const route=load(read('app/api/communications/whatsapp/academic/route.ts'),{
  'cloudflare:workers':{env:t.env},
  '../../../../../lib/authorization':{authorize:async()=>auth,requireCampusAccess:async()=>null},
  '../../../../../lib/security':{enforceRateLimit:async()=>true,requireSameOrigin:()=>null,safeMetadata:JSON.stringify},
  '../../../../../lib/whatsapp-academic':helper
 });
 const response=await route.GET();assert.equal(response.status,200);const body=await response.json();
 const result=body.candidates.find(c=>c.event_code==='result_published');assert.equal(result.subject,'October Mathematics');assert.equal(result.student_id,'student');
 assert.equal(t.sql.prepare('SELECT count(*) n FROM whatsapp_academic_queue').get().n,0);
 assert.equal(t.sql.prepare('SELECT count(*) n FROM whatsapp_message_logs').get().n,0);
 t.sql.close();
});

test('legacy Main academic queue rejects client-supplied branch events and rebuilds details from authorized rows',async()=>{
 const t=setup();
 try{
  const now=Date.now();
  for(const [id,campus,cls] of [['main','campus','class'],['hadi','campus2','wrong']]){
   t.sql.prepare(`INSERT INTO assessments(id,organization_id,campus_id,academic_year_id,examination_type_id,class_id,subject_id,title,assessment_date,status,created_by,published_at) VALUES(?,'org',?,'year','type',?,'math',?,'2026-10-28','published','teacher',?)`).run(id,campus,cls,id+' verified',now);
  }
  t.sql.prepare("UPDATE enrollments SET campus_id='campus2' WHERE student_id='peer'").run();
  let activeCampusId='campus';
  const auth=()=>({...t.getAuth(),activeCampusId,organizationWide:true,permissions:new Set(['communications.view','whatsapp.manage','whatsapp.send']),campuses:[{id:'campus',isMain:1},{id:'campus2',isMain:0}]});
  const route=load(read('app/api/communications/whatsapp/academic/route.ts'),{
   'cloudflare:workers':{env:t.env},'../../../../../lib/authorization':{authorize:async()=>auth(),requireCampusAccess:async()=>null},
   '../../../../../lib/security':{enforceRateLimit:async()=>true,requireSameOrigin:()=>null,safeMetadata:JSON.stringify},
   '../../../../../lib/whatsapp-academic':load(read('lib/whatsapp-academic.ts'),{'cloudflare:workers':{env:t.env}}),
  });
  const request=items=>new Request('https://school.test/api/communications/whatsapp/academic',{method:'POST',body:JSON.stringify({action:'queue',items})});
  const main={event_code:'result_published',source_id:'main',student_id:'student',subject:'Untrusted fake'};
  const hadi={event_code:'result_published',source_id:'hadi',student_id:'peer'};
  assert.equal((await route.POST(request([main,hadi]))).status,200);
  assert.deepEqual(t.sql.prepare('SELECT subject,campus_id FROM whatsapp_academic_queue').all().map(x=>({...x})),[{subject:'main verified',campus_id:'campus'}]);
  activeCampusId='campus2';
  assert.equal((await route.POST(request([hadi]))).status,403);
 }finally{t.sql.close();}
});
