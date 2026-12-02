import type {D1Database} from '@cloudflare/workers-types';
import {pendingHistory,prepareHistory,type Person,type HistoryRow} from './person-history-posting';

const statement=(db:D1Database,query:string)=>{let i=0;return db.prepare(query.replace(/\?(?!\d)/g,()=>`?${++i}`));};

type Change={id:string;reference:string;beforeJson:string;afterJson:string;before:Record<string,string>;after:Record<string,string>};
export async function reviewStaffCorrection(db:D1Database,org:string,person:Person){
 const batches=await pendingHistory(db,org,'staff',person.official_number);
 if(!batches.length)throw Error('Stage the corrected staff statement using the original source references first.');
 const changes:Change[]=[],seen=new Set<string>();
 for(const batch of batches){
  const rows=(await statement(db,'SELECT id,row_number,status,data_json FROM migration_staging_rows WHERE batch_id=?1 ORDER BY row_number').bind(batch.id).all<HistoryRow>()).results;
  for(const row of prepareHistory(batch,rows,'staff',person)){
   if(seen.has(row.key))throw Error('A source reference appears in more than one correction batch.');seen.add(row.key);
   const prior=await statement(db,"SELECT id,staff_id,data_json FROM person_historical_records WHERE organization_id=?1 AND record_type='staff_ledger' AND record_key=?2").bind(org,row.key).first<{id:string;staff_id:string;data_json:string}>();
   if(!prior||prior.staff_id!==person.id)throw Error('Every correction reference must already belong to this employee. Use ordinary posting for new history.');
   const afterJson=JSON.stringify(row.data);
   if(prior.data_json!==afterJson)changes.push({id:prior.id,reference:row.key,beforeJson:prior.data_json,afterJson,before:JSON.parse(prior.data_json),after:row.data});
  }
 }
 if(!changes.length)throw Error('The corrected statement has no changes to apply.');
 if(changes.length>100)throw Error('Review at most 100 corrected entries at a time.');
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({org,person:person.id,batches,changes}))))).map(b=>b.toString(16).padStart(2,'0')).join('');
 return {person,batches,changes,fingerprint};
}

export async function applyStaffCorrection(db:D1Database,org:string,user:string,person:Person,fingerprint:string,reason:string){
 if(reason.trim().length<10||reason.length>1000)throw Error('Explain the correction in 10–1000 characters.');
 const review=await reviewStaffCorrection(db,org,person);
 if(!fingerprint||fingerprint!==review.fingerprint)throw Error('The history changed since review. Review the correction again.');
 const auditId=crypto.randomUUID();
 // One conditional audit insert gates every update in the same D1 transaction.
 // If any before-image or staged batch changed, nothing is written.
 const predicates=review.changes.map(()=>"EXISTS(SELECT 1 FROM person_historical_records WHERE id=? AND organization_id=? AND staff_id=? AND record_type='staff_ledger' AND data_json=?)");
 const predicatesArgs=review.changes.flatMap(c=>[c.id,org,person.id,c.beforeJson]);
 for(const batch of review.batches){predicates.push("EXISTS(SELECT 1 FROM migration_batches WHERE id=? AND organization_id=? AND status='validated')");predicatesArgs.push(batch.id,org);}
 const metadata=JSON.stringify({reason:reason.trim(),officialNumber:person.official_number,fingerprint,batches:review.batches.map(b=>b.id),changes:review.changes.map(c=>({id:c.id,reference:c.reference,before:c.before,after:c.after}))});
 const statements=[statement(db,`INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) SELECT ?,?,?,?,'migration.staff_ledger.correct','staff',?,'success',? WHERE ${predicates.join(' AND ')}`).bind(auditId,org,person.campus_id,user,person.id,metadata,...predicatesArgs)];
 for(const c of review.changes)statements.push(statement(db,"UPDATE person_historical_records SET data_json=? WHERE id=? AND organization_id=? AND staff_id=? AND record_type='staff_ledger' AND EXISTS(SELECT 1 FROM audit_logs WHERE id=? AND organization_id=?)").bind(c.afterJson,c.id,org,person.id,auditId,org));
 for(const batch of review.batches)statements.push(statement(db,"UPDATE migration_batches SET status='posted',posted_by=?,posted_at=unixepoch()*1000 WHERE id=? AND organization_id=? AND EXISTS(SELECT 1 FROM audit_logs WHERE id=? AND organization_id=?)").bind(user,batch.id,org,auditId,org));
 await db.batch(statements);
 if(!await statement(db,'SELECT id FROM audit_logs WHERE id=? AND organization_id=?').bind(auditId,org).first())throw Error('History changed during correction. Nothing was changed; review again.');
 return {auditId,correctedRows:review.changes.length};
}
