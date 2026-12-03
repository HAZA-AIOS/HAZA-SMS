import assert from 'node:assert/strict';
import test from 'node:test';
import {setup,read,load} from './support/assessment-fixture.mjs';
import {layout,identity,reportDeps,register,request,sampleIdentity} from './support/report-print-fixture.mjs';

test('campus letterheads read explicit campus contacts and exact configured logos for each tenant', async t=>{
  const {sql,env}=setup();t.after(()=>sql.close());
  sql.exec(`INSERT INTO organization_settings(organization_id,address,phone,email,website,currency,timezone)
    VALUES('org','Central Road','central phone','central@example.test','central.test','GBP','Asia/Karachi'),
    ('other','Foreign Road','foreign phone','foreign@example.test','foreign.test','EUR','UTC');
    INSERT INTO campus_settings(campus_id,address,use_school_address,use_school_logo1,institution_details_json)
    VALUES('campus','West Road',1,0,'{"email":"west@example.test","useSchoolContact":true}');
    INSERT INTO storage_assets(id,organization_id,campus_id,asset_type,r2_key,original_name,content_type,size_bytes,uploaded_by)
    VALUES('org-logo','org',NULL,'logo_primary','school','school.png','image/png',10,'teacher'),
    ('west-logo','org','campus','logo_primary','west','west.png','image/png',10,'teacher'),
    ('foreign-logo','other',NULL,'logo_primary','foreign','foreign.png','image/png',10,'teacher');`);
  const get=(org,campus)=>identity.loadReportIdentity(env.DB,org,campus,new Date('2026-12-02T22:30:00Z'));
  const west=await get('org','campus'),empty=await get('org','campus2'),school=await get('org',null),other=await get('other',null);
  assert.equal(west.address,'West Road');assert.equal(west.email,'west@example.test');assert.equal(west.website,'');assert.equal(west.phone,'');
  assert.match(west.logo,/fileId=west-logo$/);assert.equal(west.date,'03 Dec 2026');
  for(const field of ['address','email','phone','website'])assert.equal(empty[field],'');
  assert.match(empty.logo,/fileId=org-logo$/);assert.equal(empty.campus,'Second');
  assert.equal(school.campus,'All campuses');assert.equal(school.address,'Central Road');assert.equal(school.currency,'GBP');
  assert.equal(other.address,'Foreign Road');assert.equal(other.date,'02 Dec 2026');assert.match(other.logo,/fileId=foreign-logo$/);
  await assert.rejects(get('org','foreign'));sql.exec("UPDATE campus_settings SET use_school_logo1=0 WHERE campus_id='campus'; DELETE FROM storage_assets WHERE id='west-logo'");
  assert.equal((await get('org','campus')).logo,'');
});

test('all six reference layouts retain blank values, true zero and real print page numbering',()=>{
  for(const variant of ['general','official','wide','student','student-wide','employee']){
    const html=layout.renderReport({identity:{...sampleIdentity,school:'School & College',logo:'',email:''},title:'Test title',layout:variant,values:[['Total','0']],facts:[['Guardian','']],content:layout.reportTable(['Count'],[[0]])});
    assert.ok(html.includes('data-layout="'+variant+'"'));assert.ok(html.includes('School &amp; College'));assert.ok(!html.includes('<img'));
    assert.ok(html.includes('<td>0</td>'));assert.ok(html.includes('counter(page) " of " counter(pages)'));
    assert.ok(html.includes('size:A4 '+(variant.includes('wide')?'landscape':'portrait')));
  }
  const output=rows=>register.registerReport(request,sampleIdentity,'Class report',[['class','Class']],rows,[],true);
  assert.match(output([{class:'Class A'},{class:'Class A'}]),/<dd dir="auto">Class A<\/dd>/);
  assert.doesNotMatch(output([{class:'Class A'},{class:'Class B'}]),/<dd dir="auto">Class [AB]<\/dd>/);
});

test('student statements and employee profiles enforce selection when opened directly and use the record campus in All campuses', async t=>{
  const f=setup();t.after(()=>f.sql.close());f.admin();
  f.setAuth({campuses:[{id:'campus'},{id:'campus2'}],allowedCampusIds:new Set(['campus','campus2']),permissions:new Set(['staff.view','reports.export','fees.print'])});
  f.sql.exec(`INSERT INTO organization_settings(organization_id,address) VALUES('org','Head office only');
    INSERT INTO campus_settings(campus_id,address) VALUES('campus','Local Road');
    UPDATE classes SET campus_id='campus2' WHERE id='class' AND organization_id='org';
    INSERT INTO staff(id,organization_id,campus_id,employee_number,first_name,last_name,phone,designation,joined_on,created_by)
    VALUES('employee','org','campus','E01','Example','Employee','0','Teacher','2025-04-01','teacher');`);
  const common={'cloudflare:workers':{env:f.env}};
  const auth={authorize:async()=>f.getAuth(),requireCampusAccess:async(a,id)=>a.allowedCampusIds.has(id)?null:new Response('Forbidden',{status:403})};
  const feeBase='../../../../../../lib/';
  const stmt=load(read('app/api/fees/students/[id]/statement/route.ts'),{...common,...reportDeps(feeBase),
    [feeBase+'authorization']:auth,[feeBase+'collective-finance']:load(read('lib/collective-finance.ts')),
    [feeBase+'imported-ledger']:{ensureImportedLedgerRemovalSchema:async()=>{}},
    [feeBase+'student-report-print']:load(read('lib/student-report-print.ts'),{'./report-layout':layout})});
  const reportsBase='../../../lib/';
  const center=load(read('app/api/reports/route.ts'),{...common,...reportDeps(reportsBase),[reportsBase+'authorization']:auth,
    ...Object.fromEntries(['additional-report-registers','financial-statement-reports','report-selection','report-operational-criteria'].map(name=>[reportsBase+name,load(read('lib/'+name+'.ts'))])),
    [reportsBase+'report-finance-read']:{readReportRows:async(key,sql,args)=>(await f.env.DB.prepare(sql).bind(...args).all()).results},
    [reportsBase+'security']:{safeMetadata:JSON.stringify},[reportsBase+'operational-reports']:load(read('lib/operational-reports.ts')),
    [reportsBase+'student-statement-search']:load(read('lib/student-statement-search.ts'))});
  const fee=(id='student',extra='')=>stmt.GET(new Request('https://school.test/statement?orientation=landscape'+extra),{params:Promise.resolve({id})});
  const employee=()=>center.GET(new Request('https://school.test/api/reports?key=staff.profile&employeeId=employee&format=print'));
  for(const scope of ['campus',null]){
    f.setAuth({activeCampusId:scope});
    for(const [get,variant] of [[fee,'student-wide'],[employee,'employee']]){
      const response=await get();assert.equal(response.status,200,await response.clone().text());
      const html=await response.text();assert.ok(html.includes('Local Road'));assert.ok(!html.includes('Head office only'));assert.ok(html.includes('data-layout="'+variant+'"'));
      if(variant==='student-wide')assert.ok(html.includes('<dd dir="auto">Grade 6</dd>'));
    }
  }
  f.setAuth({activeCampusId:'campus2'});assert.equal((await fee()).status,404);assert.equal((await employee()).status,404);
  assert.equal((await fee('student','&campusId=campus')).status,403);
  f.setAuth({activeCampusId:'campus'});assert.equal((await fee('outsider')).status,404);
});
