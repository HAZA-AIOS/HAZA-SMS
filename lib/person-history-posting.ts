import type {D1Database} from '@cloudflare/workers-types';
export type Person={id:string;campus_id:string;official_number:string;name:string};
export type HistoryBatch={id:string;import_type:string;total_rows:number;invalid_rows:number;warning_rows:number;status:string};
export type HistoryRow={id:string;row_number:number;status:string;data_json:string};
const text=(v:unknown)=>String(v??'').trim();
const number=(v:unknown)=>{const n=Number(text(v).replaceAll(',',''));if(!Number.isSafeInteger(n))throw Error('Financial amounts must be whole PKR amounts.');return n;};
const staffMoney=(v:unknown)=>{const s=text(v).replaceAll(',','');if(!/^\d+(?:\.\d{1,2})?$/.test(s)||!Number.isSafeInteger(Math.round(Number(s)*100)))throw Error('Staff historical amounts require nonnegative PKR with up to two decimal places.');return Number(s);};
const date=(v:unknown)=>{const s=text(v);if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||Number.isNaN(Date.parse(s+'T00:00:00Z'))||new Date(s+'T00:00:00Z').toISOString().slice(0,10)!==s)throw Error('Invalid historical date.');return s;};
export const supportedHistory=['student_ledger','staff_ledger','academic_history','enrollments'];
export function prepareHistory(batch:HistoryBatch,rows:HistoryRow[],kind:'student'|'staff',person:Person){
 if(batch.status!=='validated'||batch.invalid_rows||batch.warning_rows||rows.length!==batch.total_rows||!rows.length)throw Error('The complete batch must have no invalid rows or warnings.');
 if(!supportedHistory.includes(batch.import_type)||(kind==='staff')!==(batch.import_type==='staff_ledger'))throw Error('This history type does not match the selected person.');
 let balance=0,previousStaffBalance:number|undefined;const seen=new Set<string>();
 return rows.map(row=>{
  if(row.status!=='valid')throw Error('Every row must be valid.');
  const d=JSON.parse(row.data_json) as Record<string,string>;
  if(text(d[kind==='student'?'admission_number':'employee_number']).toUpperCase()!==person.official_number.toUpperCase())throw Error('A batch contains records for a different person.');
  let key='';
  if(batch.import_type==='student_ledger'||batch.import_type==='staff_ledger'){
   date(d.transaction_date);const money=batch.import_type==='staff_ledger'?staffMoney:number;const debit=money(d.debit),credit=money(d.credit);
   if(debit<0||credit<0||debit>0&&credit>0||!text(d.transaction_reference)||!text(d.description))throw Error('Invalid financial entry.');
   key=text(d.transaction_reference);
   if(batch.import_type==='student_ledger'){balance+=debit-credit;if(number(d.running_balance)!==balance)throw Error(`Student ledger row ${row.row_number} does not reconcile: expected ${balance}.`);}
   if(batch.import_type==='staff_ledger'&&text(d.running_balance)){const current=Number(text(d.running_balance).replaceAll(',',''));if(!Number.isFinite(current)||Math.abs(current*100-Math.round(current*100))>0.00001)throw Error('Invalid staff running balance.');if(previousStaffBalance!==undefined&&Math.abs(current-(previousStaffBalance+credit-debit))>0.005)throw Error(`Staff ledger row ${row.row_number} does not reconcile using source credit minus debit.`);previousStaffBalance=current;}else if(batch.import_type==='staff_ledger')previousStaffBalance=undefined;
  }else if(batch.import_type==='academic_history'){
   const max=Number(d.maximum_marks),got=Number(d.obtained_marks);
   if(!Number.isFinite(max)||max<=0||!Number.isFinite(got)||got<0||got>max||!text(d.year_code)||!text(d.subject_code)||!text(d.assessment_name))throw Error('Invalid historical assessment.');
   key=JSON.stringify([person.id,d.year_code,d.term_code||'',d.class_code||'',d.subject_code,d.assessment_name]);
  }else{
   date(d.enrolled_on);if(d.ended_on)date(d.ended_on);
   if(!text(d.year_code)||!text(d.class_code)||!text(d.status))throw Error('Incomplete historical enrollment.');
   key=JSON.stringify([person.id,d.year_code,d.class_code,d.section_code||'',d.enrolled_on,d.ended_on||'',d.status]);
  }
  if(seen.has(key))throw Error('Repeated source reference within a batch.');seen.add(key);
  return {key,data:d,sourceRow:row.row_number};
 });
}
export async function personFor(db:D1Database,org:string,kind:'student'|'staff',official:string){
 const query=kind==='student'?"SELECT id,home_campus_id campus_id,admission_number official_number,trim(first_name||' '||coalesce(last_name,'')) name FROM students WHERE organization_id=?1 AND upper(admission_number)=?2":"SELECT id,campus_id,employee_number official_number,trim(first_name||' '||coalesce(last_name,'')) name FROM staff WHERE organization_id=?1 AND upper(employee_number)=?2";
 return db.prepare(query).bind(org,official.toUpperCase()).first<Person>();
}
export async function pendingHistory(db:D1Database,org:string,kind:'student'|'staff',official:string){
 const field=kind==='student'?'admission_number':'employee_number';
 return (await db.prepare(`SELECT DISTINCT b.id,b.import_type,b.total_rows,b.invalid_rows,b.warning_rows,b.status FROM migration_batches b JOIN migration_staging_rows r ON r.batch_id=b.id WHERE b.organization_id=?1 AND b.status='validated' AND b.invalid_rows=0 AND b.warning_rows=0 AND b.import_type IN ('student_ledger','staff_ledger','academic_history','enrollments') AND upper(json_extract(r.data_json,'$.${field}'))=?2 ORDER BY b.created_at,b.id`).bind(org,official.toUpperCase()).all<HistoryBatch>()).results;
}
export async function postPersonHistory(db:D1Database,org:string,user:string,kind:'student'|'staff',person:Person,batches:HistoryBatch[]){
 const statements:ReturnType<D1Database['prepare']>[]=[],counts:Record<string,number>={};
 for(const batch of batches){
  const rows=(await db.prepare('SELECT id,row_number,status,data_json FROM migration_staging_rows WHERE batch_id=?1 ORDER BY row_number').bind(batch.id).all<HistoryRow>()).results;
  const records=prepareHistory(batch,rows,kind,person);
  for(const record of records){const d=record.data;
   if(batch.import_type==='student_ledger'){
    const prior=await db.prepare("SELECT student_id,transaction_date,description,debit,credit,running_balance FROM student_historical_ledger_entries WHERE organization_id=?1 AND source_system='legacy_sms' AND source_reference=?2").bind(org,record.key).first<Record<string,unknown>>();
    if(prior&&(prior.student_id!==person.id||prior.transaction_date!==d.transaction_date||prior.description!==d.description||Number(prior.debit)!==number(d.debit)||Number(prior.credit)!==number(d.credit)||Number(prior.running_balance)!==number(d.running_balance)))throw Error('An existing ledger reference conflicts with this history. Nothing was posted.');
    statements.push(db.prepare("INSERT INTO student_historical_ledger_entries(id,organization_id,campus_id,student_id,migration_batch_id,source_system,source_reference,transaction_date,transaction_type,description,debit,credit,running_balance,created_by) VALUES(?1,?2,?3,?4,?5,'legacy_sms',?6,?7,?8,?9,?10,?11,?12,?13) ON CONFLICT(organization_id,source_system,source_reference) DO NOTHING").bind(crypto.randomUUID(),org,person.campus_id,person.id,batch.id,record.key,d.transaction_date,d.transaction_type,d.description,number(d.debit),number(d.credit),number(d.running_balance),user));
   }else{
    const prior=await db.prepare('SELECT student_id,staff_id,data_json FROM person_historical_records WHERE organization_id=?1 AND record_type=?2 AND record_key=?3').bind(org,batch.import_type,record.key).first<{student_id:string|null;staff_id:string|null;data_json:string}>();
    if(prior&&(prior[kind==='student'?'student_id':'staff_id']!==person.id||prior.data_json!==JSON.stringify(d)))throw Error('An existing historical reference conflicts with this batch. Nothing was posted.');
    statements.push(db.prepare('INSERT INTO person_historical_records(id,organization_id,campus_id,student_id,staff_id,record_type,record_key,data_json,migration_batch_id,posted_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10) ON CONFLICT(organization_id,record_type,record_key) DO NOTHING').bind(crypto.randomUUID(),org,person.campus_id,kind==='student'?person.id:null,kind==='staff'?person.id:null,batch.import_type,record.key,JSON.stringify(d),batch.id,user));
   }
  }
  counts[batch.import_type]=(counts[batch.import_type]||0)+records.length;
  statements.push(db.prepare("UPDATE migration_batches SET status='posted',posted_by=?1,posted_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3 AND status='validated'").bind(user,batch.id,org));
 }
 if(statements.length)statements.push(db.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,'migration.person_history.post',?5,?6,'success',?7)").bind(crypto.randomUUID(),org,person.campus_id,user,kind,person.id,JSON.stringify({officialNumber:person.official_number,batches:batches.map(b=>b.id),counts})));
 if(statements.length)await db.batch(statements);
 return counts;
}
