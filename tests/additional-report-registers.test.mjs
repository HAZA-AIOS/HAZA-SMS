import test from 'node:test';
import assert from 'node:assert/strict';
import {load,read,setup} from './support/assessment-fixture.mjs';
const {additionalRegisters}=load(read('lib/additional-report-registers.ts'));

const run=(sql,key,organization='org',campus='campus',from='2026-01-01',to='2026-12-31')=>{
  const query=additionalRegisters.find(row=>row.key===key).sql;
  return sql.prepare(query).all(query.includes('?3')?{'1':organization,'2':campus,'3':from,'4':to}:{'1':organization,'2':campus});
};

test('requested registers execute in the selected school, with no cross-campus student logins or duplicated invoice lines',t=>{
  const {sql}=setup(); t.after(()=>sql.close());
  sql.exec(`INSERT INTO fee_categories(id,organization_id,name,code,created_by) VALUES('cat','org','Tuition','T','teacher');
    INSERT INTO fee_invoices(id,organization_id,campus_id,academic_year_id,student_id,fee_assignment_id,invoice_number,billing_month,issued_on,due_on,created_by)
    VALUES('bill','org','campus','year','student','assignment','B1','2026-05','2026-05-01','2026-05-15','teacher');
    INSERT INTO fee_invoice_items(id,organization_id,invoice_id,fee_category_id,description,amount)
    VALUES('l1','org','bill','cat','First installment',40),('l2','org','bill','cat','Second installment',60);
    INSERT INTO managed_accounts(id,organization_id,user_id,student_id,username,account_type,password_hash,password_salt,created_by)
    VALUES('account','org','user','student','test-s1','student','fixture-private-hash','fixture-private-salt','teacher');
    INSERT INTO organization_memberships(id,organization_id,user_id,status) VALUES('membership','org','user','active');`);
  for(const definition of additionalRegisters){
    assert.ok(Array.isArray(run(sql,definition.key)));
    assert.equal(run(sql,definition.key,'org','foreign').length,0,definition.key);
  }
  const bills=run(sql,'fees.billing');assert.equal(bills.length,1);assert.equal(bills[0].students,1);assert.equal(bills[0].invoices,1);assert.equal(bills[0].amount,100);
  assert.equal(run(sql,'fees.billing','org','campus','2026-06-01','2026-06-30').length,0);
  let accounts=run(sql,'academics.accounts');assert.equal(accounts.find(row=>row.username==='test-s1').status,'active');assert.doesNotMatch(JSON.stringify(accounts),/fixture-private/);
  sql.exec("UPDATE enrollments SET campus_id='campus2' WHERE id='en'");
  accounts=run(sql,'academics.accounts');assert.ok(!accounts.some(row=>row.username==='test-s1'));assert.ok(run(sql,'academics.accounts','org','campus2').some(row=>row.username==='test-s1'));
});

test('asset entries preserve dated history, isolate campuses and reject duplicate references and disposals',async t=>{
  const f=setup();t.after(()=>f.sql.close());
  const auth={organizationId:'org',userId:'teacher',activeCampusId:'campus',organizationWide:true,campuses:[{id:'campus'},{id:'campus2'}],permissions:new Set(['operations.manage','operations.view'])};
  const api=load(read('app/api/operations/route.ts'),{'cloudflare:workers':{env:f.env},'../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true},'../../../lib/authorization':{authorize:async()=>auth,canAccessCampus:()=>true}});
  const submit=(assetEvent,referenceCode,effectiveOn,amount,assetId,campusId)=>api.POST(new Request('https://school.test/api/operations',{method:'POST',body:JSON.stringify({category:'assets',title:'Fixture desktop',assetEvent,referenceCode,effectiveOn,amount,assetId,campusId})}));
  const created=await submit('register','A1','2026-01-01',1000);assert.equal(created.status,200);const {id}=await created.json();
  assert.equal((await submit('depreciation','DP1','2025-12-31',10,id)).status,409);
  assert.equal((await submit('depreciation','DP1','2026-03-01',10,id)).status,200);
  assert.equal((await submit('depreciation','DP1','2026-03-01',10,id)).status,409);
  assert.equal((await submit('depreciation','DP2','2026-04-01',20,id)).status,200);
  assert.equal((await submit('disposal','D1','2026-03-15',null,id)).status,409);
  assert.equal((await submit('disposal','D1','2026-07-01',null,id)).status,200);
  assert.equal((await submit('disposal','D2','2026-07-02',null,id)).status,409);
  assert.equal((await submit('depreciation','DP3','2026-08-01',20,id)).status,409);
  assert.equal(run(f.sql,'assets.summary')[0].depreciation,30);assert.equal(run(f.sql,'assets.summary')[0].disposed,'2026-07-01');
  assert.equal(run(f.sql,'assets.depreciation','org','campus','2026-04-01','2026-04-30').length,1);assert.equal(run(f.sql,'assets.disposals').length,1);
  auth.activeCampusId=null;assert.equal((await submit('register','A2','2026-01-01',10,null,'foreign')).status,403);
  assert.equal((await submit('depreciation','DP5','2026-02-01',10,id,'campus2')).status,409);
});
