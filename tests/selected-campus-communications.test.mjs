import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup,read,load} from './support/assessment-fixture.mjs';

const request=path=>new Request('https://school.test/'+path);
const campuses=[{id:'campus',name:'Main',isMain:1},{id:'campus2',name:'Branch',isMain:0}];
function setupCampuses(){
 const t=setup();t.admin();
 t.setAuth({activeCampusId:'campus',campuses,permissions:new Set(['communications.view','email.manage','whatsapp.manage','analytics.view','settings.edit'])});
 const authorization={authorize:async()=>t.getAuth()};
 const deps={'cloudflare:workers':{env:t.env},'../../../lib/authorization':authorization,'../../../../lib/authorization':authorization,
   '../../../lib/campus-communications':load(read('lib/campus-communications.ts')),'../../../lib/security':{requireSameOrigin:()=>null},
   '../../../lib/csv':load(read('lib/csv.ts'))};
 return {...t,api:file=>load(read('app/api/'+file+'/route.ts'),deps)};
}

test('campus recipient and notification lists narrow together; marking read preserves the other campus',async()=>{
 const t=setupCampuses();
 try{
  t.sql.exec("UPDATE students SET home_campus_id='campus2' WHERE id='peer'");
  for(const [id,student,campus] of [['main','student','campus'],['branch','peer','campus2']]){
   t.sql.prepare("INSERT INTO users(id,email,display_name,status) VALUES(?,?,?,'active')").run(id,id+'@example.test',id);
   t.sql.prepare("INSERT INTO organization_memberships(id,organization_id,user_id,status) VALUES(?,'org',?,'active')").run(id,id);
   t.sql.prepare("INSERT INTO managed_accounts(id,organization_id,user_id,username,account_type,student_id,password_hash,password_salt,created_by) VALUES(?,'org',?,?,'student',?,'h','s','teacher')").run(id,id,id,student);
   t.sql.prepare("INSERT INTO user_notifications(id,organization_id,campus_id,user_id,event_code,title,body) VALUES(?,'org',?,'teacher','event','Fictional alert','Fictional body')").run(id,campus);
  }
  const communications=t.api('communications'),notifications=t.api('notifications');
  const getIds=async()=> (await (await communications.GET()).json()).users.map(r=>r.id).sort();
  assert.deepEqual(await getIds(),['main']);
  assert.equal((await (await notifications.GET()).json()).unread,1);
  await notifications.PATCH(request('notifications'));
  t.setAuth({activeCampusId:'campus2'});assert.deepEqual(await getIds(),['branch']);
  assert.equal((await (await notifications.GET()).json()).unread,1);
  t.setAuth({activeCampusId:null});assert.deepEqual(await getIds(),['branch','main']);
  assert.equal((await (await notifications.GET()).json()).notifications.length,2);
 }finally{t.sql.close();}
});

test('collective delivery totals include both campuses and only the signed-in organization',async()=>{
 const t=setupCampuses();
 try{
  const api=t.api('communications/activity');
  for(const [id,org,c] of [['a','org','campus'],['b','org','campus2'],['c','other','foreign']]){
   t.sql.prepare("INSERT INTO email_message_logs(id,organization_id,campus_id,recipient_email,subject) VALUES(?,?,?,'fictional@example.test','Demo')").run(id,org,c);
  }
  assert.equal((await api.GET(request('activity?channel=email'))).status,403);
  t.setAuth({activeCampusId:null});
  const data=await(await api.GET(request('activity?channel=email'))).json();
  assert.equal(data.total,2);assert.deepEqual(data.deliveries.map(x=>x.campus).sort(),['Main','Second']);
 }finally{t.sql.close();}
});

test('shared-class analytics and staged migration batches follow the same campus selection',async()=>{
 const t=setupCampuses();
 try{
  t.sql.exec("UPDATE classes SET campus_id=NULL WHERE id='class'; UPDATE enrollments SET campus_id='campus2',class_id='class' WHERE student_id='peer'; INSERT INTO migration_batches(id,organization_id,campus_id,import_type,source_file_name) VALUES('a','org','campus','academic_history','A'),('b','org','campus2','academic_history','B'); INSERT INTO migration_staging_rows(id,batch_id,row_number,status,data_json) VALUES('r','b',1,'valid','{}')");
  const analytics=t.api('analytics'),migration=t.api('migration');
  const count=async()=> (await (await analytics.GET(request('analytics'))).json()).classes.find(x=>x.name==='Grade 6').students;
  const batches=async()=>await(await migration.GET(request('migration?batchId=b'))).json();
  assert.equal(await count(),1);let d=await batches();assert.deepEqual(d.batches.map(x=>x.id),['a']);assert.equal(d.rows.length,0);
  t.setAuth({activeCampusId:null});assert.equal(await count(),2);d=await batches();assert.equal(d.batches.length,2);assert.equal(d.rows.length,1);
 }finally{t.sql.close();}
});
