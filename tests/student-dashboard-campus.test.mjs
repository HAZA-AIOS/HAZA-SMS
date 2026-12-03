import test from 'node:test';
import assert from 'node:assert/strict';
import {load,read,setup} from './support/assessment-fixture.mjs';

const scope=load(read('lib/dashboard-campus.ts'));
const page=read('app/page.tsx');
const loader=page.slice(page.indexOf('async function loadStudentDirectoryData('),page.indexOf('async function loadAdmissionsData('));
test('student directory, counts, archived search and CSV follow the header campus',async()=>{
 const {sql,env}=setup();
 try {
  sql.exec("DELETE FROM enrollments; DELETE FROM students; INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name,enrollment_status) VALUES('sm','org','campus','MA-1','Main','active'),('sh','org','campus2','HA-1','Hadi','active'),('sx','org','campus2','HA-2','History','archived'),('foreign-student','other','foreign','FOREIGN-1','Other school','active')");
  const campuses=[{id:'campus',name:'Main'},{id:'campus2',name:'Hadi'}];
  let auth={organizationId:'org',userId:'teacher',organizationWide:true,campuses,activeCampusId:'campus2'};
  const deps={'cloudflare:workers':{env},'../../../lib/dashboard-campus':scope,'../../../../lib/dashboard-campus':scope,'../../../lib/student-number':{},'../../../lib/security':{},'../../../lib/authorization':{authorize:async()=>auth,requireCampusAccess:async()=>null},'../../../../lib/authorization':{authorize:async()=>auth},'../../../../lib/csv':{csvCell:v=>String(v??'')}};
  const directory=load(read('app/api/students/route.ts'),deps);
  const csv=load(read('app/api/students/export/route.ts'),deps);
  const bootstrap=load('import {env} from "cloudflare:workers"; export '+loader, deps).loadStudentDirectoryData;
  for(const [selected,total,active,archived] of [['campus2',2,1,1],['campus',1,1,0],[null,3,2,1]]){
   auth={...auth,activeCampusId:selected};
   const initial=await bootstrap('org',selected,campuses,true,true);
   assert.deepEqual(initial.summary,{total,active,archived,applicants:0});
   const req=new Request('https://school.test/api/students?directory=archived'+(selected==='campus2'?'&campusId=campus':''));
   const found=await (await directory.GET(req)).json();
   assert.equal(found.total,archived);assert.equal(found.summary.total,total);
   const text=await (await csv.GET(new Request('https://school.test/api/students/export'))).text();
   assert.equal(text.includes('MA-1'),selected!=='campus2');assert.equal(text.includes('HA-2'),selected!=='campus');assert.ok(!text.includes('FOREIGN-1'));
  }
  assert.equal(scope.dashboardCampusId({...auth,organizationWide:false},'campus2'),'__no_dashboard_campus__');
 }finally{sql.close();}
});
