import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,read,load} from './support/assessment-fixture.mjs';

test('standard plans protect campus access, preserve existing assignment references, and are idempotent',async()=>{
  const t=setup();
  try{
    t.sql.exec(`UPDATE academic_years SET is_current=1, ends_on='2027-03-31' WHERE id='year';
      UPDATE campuses SET name='Main Campus', code='TMS-MAIN', is_main=1 WHERE id='campus';
      UPDATE campuses SET name='Hadi Campus', code='TMS-HADI', is_main=0 WHERE id='campus2';
      UPDATE classes SET status='inactive';
      INSERT INTO fee_categories (id,organization_id,name,code,frequency,created_by) VALUES
      ('monthly','org','Monthly Fee 2026','M','monthly','teacher'),
      ('annual','org','Annual Funds 2027','A','annual','teacher'),
      ('admission','org','Admission Fee 2027','AD','once','teacher');`);
    for(const [i,label] of ['Reception 1','Reception 2',...Array.from({length:8},(_,n)=>'Grade '+(n+1))].entries())
      t.sql.prepare("INSERT INTO classes(id,organization_id,name,code) VALUES(?,'org',?,?)").run('cl'+i,label,'CL'+i);
    t.sql.exec(`INSERT INTO fee_structures(id,organization_id,campus_id,academic_year_id,class_id,name,code,effective_from,created_by)
      VALUES('existing','org','campus','year','cl0','Current','CUR','2026-04-01','teacher');
      INSERT INTO fee_structure_items(id,organization_id,fee_structure_id,fee_category_id,amount)
      VALUES('existing-monthly','org','existing','monthly',2000);`);
    const auth={organizationId:'org',userId:'teacher',activeCampusId:'campus2',organizationWide:false,permissions:new Set(['fees.manage','settings.edit','fees.financial'])};
    const route=load(read('app/api/fees/standard-structures/route.ts'),{'cloudflare:workers':{env:t.env},
      '../../../../lib/authorization':{authorize:async()=>auth},
      '../../../../lib/security':{requireSameOrigin:()=>null}});
    assert.equal((await route.GET()).status,403);
    auth.organizationWide=true;
    const preview=await (await route.GET()).json();
    assert.equal(preview.rows.length,20,JSON.stringify(preview));
    assert.equal(preview.rows.find(r=>r.planId==='existing').additions,2);
    const apply=token=>route.POST(new Request('https://school.test/api/fees/standard-structures',{method:'POST',body:JSON.stringify({token})}));
    assert.equal((await apply('stale')).status,409);
    const response=await apply(preview.token),result=await response.json();
    assert.equal(response.status,200,JSON.stringify(result));
    assert.equal(result.created,19);assert.equal(result.completed,1);assert.equal(result.verified,true);
    assert.equal(t.sql.prepare("SELECT count(*) n FROM fee_structure_items").get().n,60);
    assert.equal(t.sql.prepare("SELECT fee_structure_id FROM fee_structure_items WHERE id='existing-monthly'").get().fee_structure_id,'existing');
    assert.equal(t.sql.prepare("SELECT count(*) n FROM fee_invoices").get().n,0);
    assert.equal((await(await apply((await(await route.GET()).json()).token)).json()).created,0);
  }finally{t.sql.close();}
});
