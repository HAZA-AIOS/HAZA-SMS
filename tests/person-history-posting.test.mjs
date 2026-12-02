import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {prepareHistory,postPersonHistory,pendingHistory,personFor} from '../lib/person-history-posting.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
function adapter(sql){return {prepare(query){let args=[];function bound(){const values=[];const q=query.replace(/\?(\d+)/g,(_,n)=>{values.push(args[Number(n)-1]);return '?'});return {q,values};}return {bind(...a){args=a;return this},async first(){const b=bound();return sql.prepare(b.q).get(...b.values)||null},async all(){const b=bound();return {results:sql.prepare(b.q).all(...b.values)}},async run(){const b=bound();return sql.prepare(b.q).run(...b.values)}}},async batch(statements){sql.exec('BEGIN');try{const results=[];for(const s of statements){const r=await s.run();results.push({meta:{changes:r.changes}})}sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e;}}};}
function fixture(){const sql=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../drizzle',import.meta.url)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort())sql.exec(read('drizzle/'+f));sql.exec('PRAGMA foreign_keys=ON');sql.exec(`INSERT INTO organizations(id,name,slug) VALUES('org','Fictional School','fictional'),('other','Other','other');INSERT INTO users(id,email,display_name) VALUES('admin','admin@test.invalid','Admin');INSERT INTO campuses(id,organization_id,name,code) VALUES('campus','org','Main','MAIN');INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name,enrollment_status) VALUES('student','org','campus','TMS-MAIN-000006','Fictional','active');INSERT INTO staff(id,organization_id,campus_id,employee_number,first_name,phone,designation,joined_on,created_by) VALUES('staff','org','campus','EMP-0007','Fictional Staff','000','Support','2021-01-01','admin');`);return {sql,db:adapter(sql)};}
function stage(t,id,type,data){const batch={id,import_type:type,total_rows:data.length,invalid_rows:0,warning_rows:0,status:'validated'};t.sql.prepare('INSERT INTO migration_batches(id,organization_id,campus_id,import_type,source_file_name,total_rows,valid_rows,created_by) VALUES(?,?,?,?,?,?,?,?)').run(id,'org','campus',type,id+'.csv',data.length,data.length,'admin');for(let i=0;i<data.length;i++)t.sql.prepare('INSERT INTO migration_staging_rows(id,batch_id,row_number,status,data_json) VALUES(?,?,?,?,?)').run(id+'-'+i,id,i+2,'valid',JSON.stringify(data[i]));return batch;}
const person={id:'student',campus_id:'campus',official_number:'TMS-MAIN-000006',name:'Fictional'};
const ledger=[{admission_number:person.official_number,transaction_reference:'SRC-1',transaction_date:'2026-01-01',transaction_type:'charge',description:'Fee',debit:'2000',credit:'0',running_balance:'2000'},{admission_number:person.official_number,transaction_reference:'SRC-2',transaction_date:'2026-01-02',transaction_type:'payment',description:'Payment',debit:'0',credit:'500',running_balance:'1500'}];
const mark={admission_number:person.official_number,year_code:'2022-2023',class_code:'Grade 1 — Flyers',subject_code:'SCI',assessment_name:'Final',maximum_marks:'100',obtained_marks:'84',grade:'A'};
test('posts complete student ledger and academic history atomically, preserving identity and duplicate safety',async()=>{const t=fixture(),b=[stage(t,'ledger','student_ledger',ledger),stage(t,'exam','academic_history',[mark])];assert.equal((await pendingHistory(t.db,'other','student',person.official_number)).length,0);assert.equal((await personFor(t.db,'org','student',person.official_number)).id,'student');await postPersonHistory(t.db,'org','admin','student',person,b);await postPersonHistory(t.db,'org','admin','student',person,b);assert.equal(t.sql.prepare('SELECT count(*) n FROM student_historical_ledger_entries').get().n,2);assert.equal(t.sql.prepare('SELECT count(*) n FROM person_historical_records').get().n,1);assert.equal(t.sql.prepare("SELECT count(*) n FROM migration_batches WHERE status='posted'").get().n,2);assert.equal(t.sql.prepare('SELECT enrollment_status FROM students').get().enrollment_status,'active');assert.equal((await pendingHistory(t.db,'org','student',person.official_number)).length,0);t.sql.close();});
test('rejects mixed people, broken balances and invalid assessment values',()=>{const b={id:'x',import_type:'student_ledger',total_rows:2,invalid_rows:0,warning_rows:0,status:'validated'},rows=ledger.map((d,i)=>({id:String(i),row_number:i+2,status:'valid',data_json:JSON.stringify(d)}));rows[1].data_json=JSON.stringify({...ledger[1],admission_number:'OTHER'});assert.throws(()=>prepareHistory(b,rows,'student',person),/different person/);rows[1].data_json=JSON.stringify({...ledger[1],running_balance:'1700'});assert.throws(()=>prepareHistory(b,rows,'student',person),/reconcile/);assert.throws(()=>prepareHistory({...b,import_type:'academic_history',total_rows:1},[{id:'x',row_number:2,status:'valid',data_json:JSON.stringify({...mark,obtained_marks:'101'})}],'student',person),/assessment/);});
test('database failure rolls back ledger inserts and posted status together',async()=>{const t=fixture(),b=[stage(t,'ledger','student_ledger',ledger),stage(t,'exam','academic_history',[mark])];t.sql.exec("CREATE TRIGGER fail_history BEFORE INSERT ON person_historical_records BEGIN SELECT RAISE(ABORT,'test failure'); END;");await assert.rejects(postPersonHistory(t.db,'org','admin','student',person,b));assert.equal(t.sql.prepare('SELECT count(*) n FROM student_historical_ledger_entries').get().n,0);assert.equal(t.sql.prepare("SELECT count(*) n FROM migration_batches WHERE status='posted'").get().n,0);t.sql.close();});
test('staff salary and loans remain separately classified and do not create new payroll runs or payments',async()=>{const t=fixture(),p={...person,id:'staff',official_number:'EMP-0007'},records=[['S1','salary_charge',0,24000],['S2','salary_payment',20000,0],['L1','loan_advance',10000,0],['L2','loan_repayment',0,2000]].map(([ref,type,debit,credit])=>({employee_number:p.official_number,transaction_reference:ref,transaction_date:'2026-01-01',transaction_type:type,description:type,debit:String(debit),credit:String(credit),running_balance:''}));const b=stage(t,'staffbatch','staff_ledger',records);await postPersonHistory(t.db,'org','admin','staff',p,[b]);assert.equal(t.sql.prepare('SELECT count(*) n FROM person_historical_records WHERE staff_id=?').get('staff').n,4);assert.equal(t.sql.prepare('SELECT count(*) n FROM payroll_payments').get().n,0);assert.equal(t.sql.prepare('SELECT count(*) n FROM payroll_periods').get().n,0);t.sql.close();});

test('preserves paisa in staff history and leaves invalid batches staged',async()=>{const t=fixture(),p={...person,id:'staff',official_number:'EMP-0007'},d={employee_number:p.official_number,transaction_reference:'PAISA',transaction_date:'2022-03-10',transaction_type:'salary_charge',description:'Legacy salary',debit:'0.00',credit:'7766.67',running_balance:'6766.67'};const b=stage(t,'paisa','staff_ledger',[d]);stage(t,'invalid','staff_ledger',[{...d,transaction_reference:'BAD'}]);t.sql.exec("UPDATE migration_batches SET invalid_rows=1 WHERE id='invalid'");const ready=await pendingHistory(t.db,'org','staff',p.official_number);assert.deepEqual(ready.map(b=>b.id),['paisa']);await postPersonHistory(t.db,'org','admin','staff',p,ready);assert.equal(JSON.parse(t.sql.prepare('SELECT data_json FROM person_historical_records').get().data_json).credit,'7766.67');assert.equal(t.sql.prepare("SELECT status FROM migration_batches WHERE id='invalid'").get().status,'validated');assert.throws(()=>prepareHistory(b,[{id:'x',row_number:2,status:'valid',data_json:JSON.stringify({...d,credit:'1.001'})}],'staff',p),/decimal/);t.sql.close();});

import ts from 'typescript';
import * as historyDeps from '../lib/person-history-posting.ts';
const correctionExports={};new Function('require','exports',ts.transpile(read('lib/history-corrections.ts'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(()=>historyDeps,correctionExports);
const {reviewStaffCorrection,applyStaffCorrection}=correctionExports;
test('audited staff correction preserves row IDs/references, before images, zero duplicate rows and current payroll',async()=>{
 const t=fixture(),p={...person,id:'staff',official_number:'EMP-0007'};
 const wrong=[{employee_number:p.official_number,transaction_reference:'S1',transaction_date:'2026-01-01',transaction_type:'salary_payable',description:'Salary',debit:'8000',credit:'0',running_balance:'8000'},{employee_number:p.official_number,transaction_reference:'S2',transaction_date:'2026-01-02',transaction_type:'salary_payment',description:'Paid',debit:'0',credit:'8000',running_balance:'0'}];
 stage(t,'original','staff_ledger',wrong);t.sql.exec("UPDATE migration_batches SET status='posted' WHERE id='original'");
 // Reproduce an older erroneous import directly in the isolated fictional fixture.
 for(const [i,d]of wrong.entries())t.sql.prepare("INSERT INTO person_historical_records(id,organization_id,campus_id,staff_id,record_type,record_key,data_json,migration_batch_id,posted_by) VALUES(?,'org','campus','staff','staff_ledger',?,?,'original','admin')").run('h'+i,d.transaction_reference,JSON.stringify(d));
 const corrected=wrong.map(d=>({...d,debit:d.credit,credit:d.debit}));stage(t,'fix','staff_ledger',corrected);
 const preview=await reviewStaffCorrection(t.db,'org',p);assert.equal(preview.changes.length,2);
 await assert.rejects(applyStaffCorrection(t.db,'org','admin',p,'stale','Correct source debit and credit'),/changed since review/);
 await assert.rejects(applyStaffCorrection(t.db,'org','admin',p,preview.fingerprint,'short'),/10–1000/);
 const result=await applyStaffCorrection(t.db,'org','admin',p,preview.fingerprint,'Correct source debit and credit');assert.equal(result.correctedRows,2);
 const saved=t.sql.prepare('SELECT id,record_key,data_json FROM person_historical_records ORDER BY id').all();assert.equal(saved.length,2);assert.equal(saved[0].id,'h0');assert.equal(JSON.parse(saved[0].data_json).credit,'8000');
 const audit=JSON.parse(t.sql.prepare("SELECT metadata_json FROM audit_logs WHERE action='migration.staff_ledger.correct'").get().metadata_json);assert.equal(audit.changes[0].before.debit,'8000');assert.equal(audit.changes[0].after.debit,'0');assert.match(audit.reason,/source/);
 assert.equal((await pendingHistory(t.db,'org','staff',p.official_number)).length,0);await assert.rejects(applyStaffCorrection(t.db,'org','admin',p,preview.fingerprint,'Repeat correction attempt'),/Stage/);
 assert.equal(t.sql.prepare('SELECT count(*) n FROM payroll_periods').get().n,0);assert.equal(t.sql.prepare('SELECT count(*) n FROM payroll_payments').get().n,0);t.sql.close();
});
test('correction rejects new/foreign references and staff running-balance reversal',async()=>{
 const t=fixture(),p={...person,id:'staff',official_number:'EMP-0007'};
 const rows=[{employee_number:p.official_number,transaction_reference:'NEW',transaction_date:'2026-01-01',transaction_type:'salary_payable',description:'Salary',debit:'0',credit:'8000',running_balance:'8000'}];stage(t,'new','staff_ledger',rows);
 await assert.rejects(reviewStaffCorrection(t.db,'org',p),/already belong/);await assert.rejects(reviewStaffCorrection(t.db,'other',p),/Stage/);
 const b={id:'b',import_type:'staff_ledger',status:'validated',invalid_rows:0,warning_rows:0,total_rows:2};const reversed=[{...rows[0],debit:'8000',credit:'0'},{...rows[0],transaction_reference:'NEXT',debit:'0',credit:'8000',running_balance:'0'}].map((d,i)=>({id:String(i),row_number:i+2,status:'valid',data_json:JSON.stringify(d)}));assert.throws(()=>prepareHistory(b,reversed,'staff',p),/credit minus debit/);t.sql.close();
});
test('correction failure rolls back audit, before images and batch status together',async()=>{
 const t=fixture(),p={...person,id:'staff',official_number:'EMP-0007'},before={employee_number:p.official_number,transaction_reference:'S1',transaction_date:'2026-01-01',transaction_type:'salary_payable',description:'Salary',debit:'8000',credit:'0',running_balance:'8000'};
 stage(t,'original','staff_ledger',[before]);t.sql.exec("UPDATE migration_batches SET status='posted' WHERE id='original'");
 t.sql.prepare("INSERT INTO person_historical_records(id,organization_id,campus_id,staff_id,record_type,record_key,data_json,migration_batch_id,posted_by) VALUES('h','org','campus','staff','staff_ledger','S1',?,'original','admin')").run(JSON.stringify(before));stage(t,'fix','staff_ledger',[{...before,debit:'0',credit:'8000'}]);const preview=await reviewStaffCorrection(t.db,'org',p);
 t.sql.exec("CREATE TRIGGER fail_fix BEFORE UPDATE ON person_historical_records BEGIN SELECT RAISE(ABORT,'test failure'); END;");await assert.rejects(applyStaffCorrection(t.db,'org','admin',p,preview.fingerprint,'Repair source direction mapping'));
 assert.equal(t.sql.prepare('SELECT data_json FROM person_historical_records').get().data_json,JSON.stringify(before));assert.equal(t.sql.prepare('SELECT count(*) n FROM audit_logs').get().n,0);assert.equal(t.sql.prepare("SELECT status FROM migration_batches WHERE id='fix'").get().status,'validated');t.sql.close();
});

import {prepareAttendanceHistory,postAttendanceHistory} from '../lib/attendance-history-import.ts';
const attendance={admission_number:person.official_number,year_code:'2026-27',term_code:'',class_code:'R1',working_days:'64',present_days:'58',absent_days:'3',late_days:''};
test('posts scoped historical attendance once, preserves blanks and daily records, and audits the batch',async()=>{
 const t=fixture();t.sql.exec("UPDATE students SET enrollment_status='archived' WHERE id='student'");
 stage(t,'attendance','attendance_history',[attendance]);
 assert.equal(await postAttendanceHistory(t.db,'org','campus','admin','attendance',1),1);
 const posted=t.sql.prepare("SELECT student_id,campus_id,record_type,data_json FROM person_historical_records").get();
 assert.equal(posted.campus_id,'campus');assert.equal(posted.student_id,'student');assert.equal(posted.record_type,'attendance_history');
 assert.deepEqual(JSON.parse(posted.data_json),attendance);
 assert.equal(t.sql.prepare('SELECT count(*) n FROM student_attendance_records').get().n,0);
 assert.equal(t.sql.prepare('SELECT enrollment_status FROM students').get().enrollment_status,'archived');
 assert.equal(t.sql.prepare("SELECT count(*) n FROM audit_logs WHERE action='migration.attendance_history.post'").get().n,1);
 await assert.rejects(postAttendanceHistory(t.db,'org','campus','admin','attendance',1),/no longer pending/);
 stage(t,'duplicate','attendance_history',[attendance]);
 await assert.rejects(postAttendanceHistory(t.db,'org','campus','admin','duplicate',1),/already exists/);
 assert.equal(t.sql.prepare("SELECT status FROM migration_batches WHERE id='duplicate'").get().status,'validated');
 assert.equal(t.sql.prepare('SELECT count(*) n FROM person_historical_records').get().n,1);t.sql.close();
});
test('rejects attendance with an unknown campus student, conflicting totals, a fraction or repeated identity',()=>{
 const rows=(...data)=>data.map((d,i)=>({row_number:i+2,status:'valid',data_json:JSON.stringify(d)}));
 const people=new Map([[attendance.admission_number,'student']]);
 assert.throws(()=>prepareAttendanceHistory(rows(attendance),new Map()),/does not belong to this campus/);
 assert.throws(()=>prepareAttendanceHistory(rows({...attendance,present_days:'63'}),people),/exceed working days/);
 assert.throws(()=>prepareAttendanceHistory(rows({...attendance,present_days:'5.2'}),people),/whole number/);
 assert.throws(()=>prepareAttendanceHistory(rows(attendance,{...attendance,class_code:'r1'}),people),/Repeated attendance/);
});
test('archived fee statement SQL includes home-campus students with no enrollment, not other campuses or tenants',()=>{
 const t=fixture();
 t.sql.exec("INSERT INTO campuses(id,organization_id,name,code) VALUES('alternate','org','Alternate','ALT'); UPDATE students SET enrollment_status='archived' WHERE id='student';");
 const route=read('app/api/fees/students/[id]/statement/route.ts');
 const stmt=[...route.matchAll(/`([\s\S]*?)`/g)].map(m=>m[1]).find(s=>s.startsWith("SELECT s.id,s.admission_number"));
 const get=(organization,campus)=>t.sql.prepare(stmt).get({'1':'student','2':organization,'3':campus});
 assert.equal(get('org','campus').student_name,'Fictional');
 assert.equal(get('org','alternate'),undefined);
 assert.equal(get('other','campus'),undefined);
 t.sql.exec("UPDATE students SET enrollment_status='applicant' WHERE id='student'");
 assert.equal(get('org','campus'),undefined);
 t.sql.close();
});
