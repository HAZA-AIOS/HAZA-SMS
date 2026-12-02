import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

const route = readFileSync(new URL('../app/api/learning/planning/route.ts', import.meta.url), 'utf8');
const panel = readFileSync(new URL('../app/AcademicPlanningPanel.tsx', import.meta.url), 'utf8');
const scopeSql = route.match(/prepare\("(SELECT cl.id FROM classes cl JOIN subjects[^"\n]+)"\)/)[1];
const listSql = route.match(/prepare\("(SELECT cl.id,cl.name,cl.grade_level_id[^"\n]+)"\)/)[1];
const assignmentSql = route.match(/prepare\("(SELECT id FROM teacher_subject_assignments[^"\n]+)"\)/)[1];

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE classes(id TEXT, organization_id TEXT, campus_id TEXT, academic_year_id TEXT, grade_level_id TEXT, status TEXT, name TEXT, sort_order INTEGER);
    CREATE TABLE subjects(id TEXT, organization_id TEXT);
    CREATE TABLE teacher_subject_assignments(id TEXT,organization_id TEXT,academic_year_id TEXT,campus_id TEXT,staff_id TEXT,subject_id TEXT,class_id TEXT,section_id TEXT,status TEXT);
    INSERT INTO subjects VALUES ('english','school-a'),('foreign','school-b');
    INSERT INTO classes VALUES
    ('shared','school-a',NULL,NULL,'g3','active','Intermediates',1),
    ('campus-a','school-a','a','2026','g3','active','A',2),
    ('campus-b','school-a','b','2026','g3','active','B',3),
    ('old-year','school-a','a','2025','g3','active','Old',4),
    ('foreign','school-b',NULL,NULL,'g3','active','Foreign',5),
    ('archived','school-a',NULL,NULL,'g3','archived','Archived',6);
    INSERT INTO teacher_subject_assignments VALUES ('assigned','school-a','2026','a','teacher','english','shared',NULL,'active');`);
  return db;
}

test('shared classes are eligible in a concrete planning campus/year without changing class records', () => {
  const db = fixture();
  assert.equal(db.prepare(scopeSql).get('shared','school-a','a','2026','english').id, 'shared');
  assert.equal(db.prepare(scopeSql).get('shared','school-a','b','2027','english').id, 'shared');
  assert.equal(db.prepare(scopeSql).get('campus-a','school-a','a','2026','english').id, 'campus-a');
  assert.equal(db.prepare('SELECT campus_id FROM classes WHERE id=?').get('shared').campus_id, null);
  db.close();
});

test('planning still rejects foreign schools, different fixed scopes, archived classes and foreign subjects', () => {
  const db = fixture();
  for (const id of ['campus-b','old-year','foreign','archived']) {
    assert.equal(db.prepare(scopeSql).get(id,'school-a','a','2026','english'), undefined);
  }
  assert.equal(db.prepare(scopeSql).get('shared','school-a','a','2026','foreign'), undefined);
  db.close();
});

test('active-campus class picker includes school-wide entries but excludes another campus and organization', () => {
  const db = fixture();
  assert.deepEqual(db.prepare(listSql).all('school-a','a').map(x=>x.id), ['shared','campus-a','old-year']);
  db.close();
});

test('client grade/year/campus filters include shared classes while keeping explicit scope restrictions', () => {
  const db = fixture();
  const expression = panel.match(/data\?\.classes\.filter\(x=>(.*?)\)\?\?\[\]/)[1];
  const matches = new Function('x','filters',`return ${expression};`);
  const filters = { year:'2026', campus:'a', grade:'g3' };
  assert.deepEqual(db.prepare("SELECT * FROM classes WHERE organization_id='school-a' AND status='active'").all().filter(x=>matches(x,filters)).map(x=>x.id), ['shared','campus-a']);
  assert.equal(matches({campus_id:null,academic_year_id:null,grade_level_id:'g2'},filters), false);
  db.close();
});

test('a shared class does not grant a teacher access outside their exact teaching assignment', () => {
  const db = fixture();
  assert.ok(db.prepare(assignmentSql).get('school-a','2026','a','teacher','english','shared',null));
  assert.equal(db.prepare(assignmentSql).get('school-a','2026','b','teacher','english','shared',null), undefined);
  assert.equal(db.prepare(assignmentSql).get('school-a','2027','a','teacher','english','shared',null), undefined);
  assert.equal(db.prepare(assignmentSql).get('school-a','2026','a','unassigned','english','shared',null), undefined);
  db.close();
});
