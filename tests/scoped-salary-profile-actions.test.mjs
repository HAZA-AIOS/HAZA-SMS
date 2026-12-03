import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup,read,load} from './support/assessment-fixture.mjs';
test('Hadi salary profile actions can manage Hadi only and cannot approve or configure payroll',async()=>{
  const t=setup();
  try{
    t.sql.exec(`INSERT INTO staff (id,organization_id,campus_id,employee_number,first_name,phone,designation,joined_on,created_by,base_salary) VALUES
      ('h','org','campus2','H-1','Hadi','0','Teacher','2026-01-01','teacher',12000),
      ('m','org','campus','M-1','Main','0','Teacher','2026-01-01','teacher',18000);
      INSERT INTO staff_salary_assignments(id,organization_id,campus_id,staff_id,base_salary,effective_from,payment_method,created_by)
      VALUES ('mp','org','campus','m',18000,'2026-01-01','cash','teacher');`);
    const ctx={organizationId:'org',userId:'teacher',activeCampusId:'campus2',allowedCampusIds:new Set(['campus2','campus']),organizationWide:false,
      campuses:[{id:'campus2'}],permissions:new Set(['payroll.view','payroll.salary_profiles.manage'])};
    const route=load(read('app/api/payroll/route.ts'),{'cloudflare:workers':{env:t.env},'../../../lib/authorization':{authorize:async p=>!p||ctx.permissions.has(p)?ctx:null},'../../../lib/security':{requireSameOrigin:()=>null}});
    const request=(body,method='POST')=>new Request('https://school.test/api/payroll',{method,body:JSON.stringify(body)});
    const save=(action,values)=>route.POST(request({action,effectiveFrom:'2026-12-01',paymentMethod:'cash',payBasis:'monthly',...values}));
    const data=await (await route.GET(new Request('https://school.test/api/payroll'))).json();
    assert.equal(data.canManageSalaryProfiles,true);assert.equal(data.canConfigure,false);assert.equal(data.canApprove,false);
    assert.deepEqual(data.staff.map(x=>x.id),['h']);
    assert.equal((await save('assign_salary',{staffId:'m'})).status,400);
    assert.equal((await save('update_salary',{assignmentId:'mp',baseSalary:25000})).status,400);
    assert.equal((await save('archive_salary',{assignmentId:'mp'})).status,404);
    assert.equal((await save('create_component',{})).status,403);
    assert.equal((await route.PATCH(request({id:'any',decision:'approved'},'PATCH'))).status,403);
    const made=await save('assign_salary',{staffId:'h'});assert.equal(made.status,200);
    const {id}=await made.json();
    assert.equal((await save('update_salary',{assignmentId:id,baseSalary:13000})).status,200);
    assert.equal(t.sql.prepare("SELECT base_salary FROM staff WHERE id='h'").get().base_salary,13000);
    assert.equal((await save('archive_salary',{assignmentId:id})).status,200);
    assert.equal(t.sql.prepare("SELECT status FROM staff_salary_assignments WHERE id=?").get(id).status,'inactive');
    assert.equal(t.sql.prepare("SELECT base_salary FROM staff WHERE id='m'").get().base_salary,18000);
    assert.equal(t.sql.prepare("SELECT status FROM staff_salary_assignments WHERE id='mp'").get().status,'active');
    assert.equal(t.sql.prepare("SELECT count(*) n FROM payroll_items").get().n,0);
    ctx.permissions=new Set(['payroll.view']);assert.equal((await save('assign_salary',{staffId:'h'})).status,403);
    ctx.organizationWide=true;ctx.permissions.add('payroll.configure');
    assert.equal((await save('update_salary',{assignmentId:'mp',baseSalary:18000})).status,400);
    ctx.activeCampusId=null;
    const main=await save('update_salary',{assignmentId:'mp',baseSalary:18000});assert.equal(main.status,200);
  }finally{t.sql.close();}
});
