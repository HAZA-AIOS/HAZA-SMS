import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
const load=async path=>import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(
  await readFile(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}
).outputText).toString('base64'));

test('standalone School Administrator gets scoped financial reads, not shared payroll writes',async()=>{
  const {campusAdministratorPermissions}=await load('../lib/campus-administrator-permissions.ts');
  const base=new Set(['fees.view','staff.financial','payroll.view','payroll.configure','payroll.generate','payroll.approve']);
  const roles=[{role_key:'school_administrator',campus_id:'HADI'}];
  const hadi={activeCampusId:'HADI',organizationWide:false,personal:false};
  assert.deepEqual([...campusAdministratorPermissions(base,roles,hadi)],['fees.view','staff.financial','payroll.view','communications.view','campus.communications.manage','fees.financial','payroll.salary_profiles.manage']);
  for(const context of [{...hadi,activeCampusId:'MAIN'},{...hadi,activeCampusId:null},{...hadi,personal:true},{...hadi,organizationWide:true}])
    assert.deepEqual(campusAdministratorPermissions(base,roles,context),base);
  assert.deepEqual(campusAdministratorPermissions(base,[{role_key:'receptionist',campus_id:'HADI'}],hadi),base);
});
test('fee copying matches Hadi classes and rates, leaves shared and differing plans alone, and is idempotent',async()=>{
  const {planCampusFeeCopy}=await load('../lib/fee-structure-copy.ts');
  const c=(id,campus_id,code)=>({id,campus_id,code,name:code,grade_level_id:'5',academic_year_id:'2026'});
  const classes=[c('main-five','MAIN','grade 5'),c('hadi-five','HADI','grade 5'),c('main-other','MAIN','grade 6')];
  const items=['Admission','Annual','Monthly'].map((name,i)=>({categoryId:name,name,frequency:name,amount:i*500,mandatory:1}));
  const st=(id,campus_id,class_id,code,name=code)=>({id,campus_id,class_id,code,name,effective_from:'2026-04-01',due_day:10,status:'active',items});
  const source=st('s','MAIN','main-five','FEE-5');
  const other=st('o','MAIN','main-other','FEE-6');
  const shared=st('h',null,null,'FEE-ALL');
  const check=(rows)=>planCampusFeeCopy('MAIN','HADI','2026',classes,rows);
  assert.deepEqual(check([source,other,shared]).map(row=>[row.status,row.targetClassId]),[['copy','hadi-five'],['unmapped',null],['shared',null]]);
  const copied=st('copy','HADI','hadi-five','FEE-5-HADI','FEE-5');
  assert.equal(check([source,copied])[0].status,'matched');
  assert.equal(check([source,{...copied,items:items.slice(1)}])[0].status,'conflict');
});

test('real authorization treats a managed Hadi administrator as Hadi-only',async()=>{
  const {setup,read,load:fixtureLoad}=await import('./support/assessment-fixture.mjs');
  const t=setup();
  try{
    t.sql.exec(`UPDATE users SET status='active';
      INSERT INTO organization_memberships(id,organization_id,user_id,status) VALUES('hm','org','teacher','active');
      INSERT INTO roles(id,organization_id,key,name,scope) VALUES('role:org:school_administrator','org','school_administrator','School Administrator','organization');
      INSERT INTO membership_roles(membership_id,role_id,campus_id) VALUES('hm','role:org:school_administrator','campus2');`);
    const a=fixtureLoad(read('lib/authorization.ts'),{
      './campus-administrator-permissions':fixtureLoad(read('lib/campus-administrator-permissions.ts')),
      './teacher-permissions':fixtureLoad(read('lib/teacher-permissions.ts')),
      'cloudflare:workers':{env:t.env},'next/headers':{cookies:async()=>({get:()=>({value:'campus'})})},
      './managed-auth':{getApplicationIdentity:async()=>({provider:'managed',userId:'teacher',email:'teacher@test.invalid',displayName:'Hadi Campus',organizationId:'org'})},
      './subscriptions':{organizationAllowsDashboard:async()=>true},
    });
    await Promise.all([a.ensureStaffAccess('org'),a.ensureFeeAccess('org')]);
    const auth=await a.authorize('fees.financial');
    assert.equal(auth.organizationWide,false);
    assert.equal(auth.activeCampusId,'campus2');
    assert.deepEqual([...auth.allowedCampusIds],['campus2']);
    assert.equal(a.canAccessCampus(auth,'campus'),false);
    assert.ok(auth.permissions.has('staff.financial'));
    assert.ok(await a.authorize('payroll.view'));
    assert.ok(await a.authorize('payroll.salary_profiles.manage'));
    assert.equal(await a.authorize('payroll.configure'),null);
    assert.equal(await a.authorize('payroll.approve'),null);
  }finally{t.sql.close();}
});
