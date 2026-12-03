import assert from 'node:assert/strict';
import test from 'node:test';
import {load,read,setup} from './support/assessment-fixture.mjs';

test('portal preview requires a choice and restricts lookup and record access to the selected campus', async () => {
  const t=setup();
  try {
    t.admin();
    t.setAuth({membershipId:'admin-membership',allowedCampusIds:new Set(['campus','campus2'])});
    t.sql.exec(`INSERT INTO roles(id,key,name) VALUES('preview-role','principal','Principal');
      INSERT INTO membership_roles(membership_id,role_id) VALUES('admin-membership','preview-role');
      UPDATE students SET enrollment_status='active';
      UPDATE enrollments SET campus_id='campus2' WHERE student_id='peer';`);
    const route=load(read('app/api/portal/route.ts'),{'cloudflare:workers':{env:t.env},'../../../lib/authorization':{authorize:async()=>t.getAuth()}});
    const get=q=>route.GET(new Request('https://school.test/api/portal'+q));
    assert.equal((await (await get('')).json()).student,null);
    assert.deepEqual((await (await get('?lookup=1')).json()).students.map(s=>s.id),['student']);
    assert.deepEqual((await (await get('?lookup=1&q=s1')).json()).students.map(s=>s.id),['student']);
    assert.equal((await get('?studentId=peer')).status,404);
    const selected=await (await get('?studentId=student')).json();
    assert.equal(selected.student.id,'student');
    assert.deepEqual(selected.notifications,[]);
    t.setAuth({activeCampusId:null});
    assert.equal((await get('?studentId=peer')).status,200);
    t.setAuth({allowedCampusIds:new Set(['campus'])});
    assert.equal((await get('?studentId=peer')).status,404);
  } finally { t.sql.close(); }
});
