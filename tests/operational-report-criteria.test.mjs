import assert from 'node:assert/strict';
import test from 'node:test';
import {setup} from './support/assessment-fixture.mjs';
import {criteriaReportSource} from '../lib/report-operational-criteria.ts';

test('report criteria distinguish admission dates from application dates and keep incomplete withdrawal history', async t=>{
  const f=setup();t.after(()=>f.sql.close());
  f.sql.exec(`
    UPDATE students SET admitted_on='2025-04-04' WHERE id='student';
    UPDATE students SET enrollment_status='withdrawn' WHERE id='peer';
    INSERT INTO admission_applications(id,organization_id,campus_id,application_number,child_first_name,guardian_name,primary_phone,created_by,submitted_on,created_at)
      VALUES('draft','org','campus','A1','Draft','Guardian','0','teacher',NULL,0),
      ('filed','org','campus','A2','Filed','Guardian','0','teacher','2026-02-03',0);`);
  const rows=async(key,mode,from,to)=>{const def=criteriaReportSource(key,new URLSearchParams({mode}));
    return(await f.env.DB.prepare(def.sql).bind('org','campus',from,to).all()).results;};
  assert.equal((await rows('admissions.list','all')).length,2);
  assert.equal((await rows('admissions.list','submitted','2026-02-01','2026-02-28'))[0].student,'Filed');
  assert.equal((await rows('admissions.list','admission','2025-01-01','2025-12-31'))[0].admission,'S1');
  assert.equal((await rows('admissions.list','admission','2026-01-01','2026-12-31')).length,0);
  assert.equal((await rows('academics.withdrawn','all'))[0].withdrawn,null);
  assert.equal((await rows('academics.withdrawn','withdrawn','2025-01-01','2027-01-01')).length,0);
});

test('multi-title invoices preserve one payment and one balance per voucher and enforce campus, year and fine choices',async t=>{
  const f=setup();t.after(()=>f.sql.close());
  f.sql.exec(`
  DROP INDEX IF EXISTS enrollments_student_year_uq;
  UPDATE enrollments SET enrolled_on='2026-01-01' WHERE id='en';
  INSERT INTO enrollments(id,organization_id,campus_id,academic_year_id,class_id,student_id,enrolled_on)
    VALUES('future-placement','org','campus','year','wrong','student','2026-05-14');
  INSERT INTO fee_invoices(id,organization_id,campus_id,academic_year_id,student_id,fee_assignment_id,invoice_number,billing_month,issued_on,due_on,subtotal,late_fee,total_amount,paid_amount,balance_amount,status,created_by)
    VALUES('bill','org','campus','year','student','x','V1','2026-04','2026-04-01','2026-04-10',180,20,200,130,70,'partial','teacher'),
      ('void','org','campus','year','student','x','V2','2026-05','2026-05-01','2026-05-10',150,0,150,0,150,'void','teacher'),
      ('other-campus','org','campus2','year','peer','x','V3','2026-06','2026-06-01','2026-06-10',40,0,40,0,40,'unpaid','teacher');
  INSERT INTO fee_invoice_items(id,organization_id,invoice_id,fee_category_id,description,amount)
    VALUES('1','org','bill','a','Tuition',100),('2','org','bill','a','Tuition',20),('3','org','bill','b','Transport',60);
  INSERT INTO fee_payments(id,organization_id,campus_id,student_id,invoice_id,receipt_number,payment_date,amount,status,received_by)
    VALUES('pay','org','campus','student','bill','R1','2026-04-04',130,'posted','teacher');
  INSERT INTO whatsapp_financial_queue(id,organization_id,campus_id,event_code,student_id,invoice_id,payment_id,reference_number,status,created_by)
    VALUES('notice','org','campus','payment_receipt','student','bill','pay','receipt','sent','teacher');`);
  const get=async(key,params={},campus='campus',org='org')=>{
    const {sql}=criteriaReportSource(key,new URLSearchParams({mode:'all',...params}));
    return(await f.env.DB.prepare(sql).bind(org,campus).all()).results;
  };
  const receipts=await get('fees.receipts',{detail:'services'});assert.equal(receipts.length,1);
  assert.deepEqual(JSON.parse(receipts[0].fee_title).sort(),['Transport','Tuition']);
  assert.equal(receipts[0].class,'Grade 6');assert.equal(receipts[0].amount,130);assert.match(receipts[0].services,/Transport \(60\)/);assert.equal(receipts[0].notice,'sent');
  const [v]=await get('fees.receivables');assert.equal(v.balance,70);assert.equal(v.total,200);
  const [net]=await get('fees.receivables',{fine:'exclude'});assert.equal(net.balance,50);assert.equal(net.total,180);
  assert.equal((await get('fees.receivables',{payment:'paid'})).length,0);
  assert.equal((await get('fees.receivables',{},'')).length,2);
  assert.equal((await get('fees.receipts',{},'campus2')).length,0);
  assert.equal((await get('fees.receivables',{},'','other')).length,0);
});

test('confirmed and archive-only withdrawals remain distinguishable, including imported enrollment histories',async t=>{
  const f=setup();t.after(()=>f.sql.close());
  f.sql.exec(`UPDATE students SET enrollment_status='archived' WHERE organization_id='org';
    INSERT INTO person_historical_records(id,organization_id,campus_id,student_id,record_type,record_key,data_json,migration_batch_id,posted_by)
    VALUES('withdrawn','org','campus','student','enrollments','hist','{"status":"withdrawn","ended_on":"2026-05-01"}','batch','teacher');`);
  const run=async historyScope=>{const source=criteriaReportSource('academics.withdrawn',new URLSearchParams({historyScope}));return(await f.env.DB.prepare(source.sql).bind('org','campus').all()).results;};
  const confirmed=await run('confirmed');assert.deepEqual(confirmed.map(r=>r.admission),['S1']);assert.equal(confirmed[0].withdrawn,'2026-05-01');
  assert.equal(confirmed[0].record_basis,'Imported enrollment');assert.equal(confirmed[0].student_status,'archived');
  const archive=await run('review');assert.deepEqual(archive.map(r=>r.admission),['S2']);assert.equal(archive[0].record_basis,'Archive only');assert.equal(archive[0].withdrawn,null);
  assert.equal((await run('both')).length,2);
});
