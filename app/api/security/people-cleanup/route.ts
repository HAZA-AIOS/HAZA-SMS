import {env} from "cloudflare:workers";
import {authorize} from "../../../../lib/authorization";
import {enforceRateLimit,requireSameOrigin,safeMetadata} from "../../../../lib/security";
import {peopleCleanupTables,peopleAssetReferences,planPeopleCleanup,type CleanupRow} from "../../../../lib/people-cleanup-plan";
export const dynamic="force-dynamic";
async function owner(){const auth=await authorize("security.view");if(!auth?.organizationWide)return null;const ok=await env.DB.prepare("SELECT 1 ok FROM membership_roles mr JOIN roles r ON r.id=mr.role_id WHERE mr.membership_id=?1 AND r.organization_id=?2 AND r.key='super_administrator'").bind(auth.membershipId,auth.organizationId).first();return ok?auth:null;}
async function preview(org:string){
 const rows:Record<string,CleanupRow[]>={};
 for(const table of peopleCleanupTables){
 const columns=[...new Set(['id','user_id','asset_id',...peopleAssetReferences.filter(r=>r.table===table.name).map(r=>r.column),...table.links.map(k=>k.from),...peopleCleanupTables.flatMap(t=>t.links.filter(k=>k.table===table.name).map(k=>k.to))])].filter(c=>(table.columns as readonly string[]).includes(c));
 const scope=(table.columns as readonly string[]).includes('organization_id')?'organization_id=?1':table.name==='student_guardians'?'student_id IN (SELECT id FROM students WHERE organization_id=?1)':'assignment_id IN (SELECT id FROM assignments WHERE organization_id=?1)';
 rows[table.name]=(await env.DB.prepare(`SELECT rowid __rowid,${columns.join(',')} FROM ${table.name} WHERE ${scope}`).bind(org).all<CleanupRow>()).results;
 }
 const plan=planPeopleCleanup(rows);
 const backup=await env.DB.prepare("SELECT id,created_at,status FROM backup_runs WHERE organization_id=?1 AND status='completed' ORDER BY completed_at DESC LIMIT 1").bind(org).first<{id:string;created_at:number;status:string}>();
 return {plan,backup,backupReady:!!backup&&backup.created_at>=Date.now()-86400000};
}
function counts(plan:Record<string,CleanupRow[]>){const count=(n:string)=>plan[n]?.length||0;return {students:count('students'),guardians:count('guardians'),staff:count('staff'),admissions:count('admission_applications')+count('admission_enquiries'),invoices:count('fee_invoices'),payments:count('fee_payments'),student_attendance:count('student_attendance_records'),staff_attendance:count('staff_attendance'),assignments:count('assignments'),lms_attempts:count('lms_assessment_attempts'),submissions:count('assignment_submissions'),portfolios:count('student_portfolios'),certificates:count('lms_certificates'),biometric_templates:count('biometric_face_templates'),memberships:count('managed_accounts')};}
export async function GET(){const auth=await owner();if(!auth)return Response.json({error:"Super Administrator access is required."},{status:403});const data=await preview(auth.organizationId);return Response.json({counts:counts(data.plan),backup:data.backup,backupReady:data.backupReady},{headers:{'cache-control':'private, no-store'}});}
export async function POST(request:Request){
 const origin=requireSameOrigin(request);if(origin)return origin;const auth=await owner();if(!auth)return Response.json({error:"Super Administrator access is required."},{status:403});
 const body=await request.json().catch(()=>null);if(body?.confirmation!==`DELETE PEOPLE ${auth.schoolName}`)return Response.json({error:`Type DELETE PEOPLE ${auth.schoolName} exactly to continue.`},{status:400});
 if(!await enforceRateLimit(auth,'organization.people_cleanup',5,300))return Response.json({error:'Too many attempts. Retry in five minutes.'},{status:429});
 const data=await preview(auth.organizationId);if(!data.backupReady)return Response.json({error:'A completed database snapshot within 24 hours is required.'},{status:409});
 const plan=data.plan,accounts=plan.managed_accounts||[],personUsers=accounts.map(r=>String(r.user_id)).filter(id=>id!==auth.userId);
 const assetIds=[...new Set(peopleAssetReferences.flatMap(ref=>(plan[ref.table]||[]).map(row=>row[ref.column])).filter((id):id is string=>typeof id==='string'))];
 const statements=[env.DB.prepare('PRAGMA defer_foreign_keys = ON')];
 // Capture account-linked memberships before their managed account records are removed.
 for(const userId of personUsers){for(const table of ['campus_memberships','membership_roles'])statements.push(env.DB.prepare(`DELETE FROM ${table} WHERE membership_id IN (SELECT id FROM organization_memberships WHERE organization_id=?1 AND user_id=?2 AND id<>?3)`).bind(auth.organizationId,userId,auth.membershipId));statements.push(env.DB.prepare('DELETE FROM organization_memberships WHERE organization_id=?1 AND user_id=?2 AND id<>?3').bind(auth.organizationId,userId,auth.membershipId));}
 for(const table of [...peopleCleanupTables].reverse()){
 const rows=plan[table.name]||[];
 for(let i=0;i<rows.length;i+=100){const ids=rows.slice(i,i+100).map(r=>r.__rowid);statements.push(env.DB.prepare(`DELETE FROM ${table.name} WHERE rowid IN (${ids.map((_,index)=>'?'+(index+1)).join(',')})`).bind(...ids));}
 }
 statements.push(env.DB.prepare("INSERT INTO audit_logs(id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,'organization.people_cleanup','organization',?2,'success',?4)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,safeMetadata({before:counts(plan),backupId:data.backup!.id,scope:'student-staff-linked-records-only'})));
 try{await env.DB.batch(statements);}catch(error){console.error('People cleanup rolled back',error instanceof Error?error.message:'Database error');return Response.json({error:'Cleanup failed and the database transaction was rolled back. No deletion was confirmed.'},{status:500});}
 // Remove only unreferenced documents belonging to deleted records. Shared learning/configuration assets stay.
 let fileFailures=0,filesDeleted=0;
 for(const id of assetIds){const asset=await env.DB.prepare("SELECT r2_key,asset_type FROM storage_assets WHERE id=?1 AND organization_id=?2").bind(id,auth.organizationId).first<{r2_key:string;asset_type:string}>();if(!asset||['logo_primary','logo_secondary','report_header','principal_signature','paid_stamp','student_handbook','report_background','vice_principal_signature','section_head_signature','accounts_signature','exam_controller_signature'].includes(asset.asset_type))continue;
 let referenced=false;for(const ref of peopleAssetReferences){if(await env.DB.prepare(`SELECT 1 ok FROM ${ref.table} WHERE ${ref.column}=?1 LIMIT 1`).bind(id).first()){referenced=true;break;}}if(referenced)continue;
 try{await env.BUCKET.delete(asset.r2_key);await env.DB.prepare('DELETE FROM storage_assets WHERE id=?1 AND organization_id=?2').bind(id,auth.organizationId).run();filesDeleted++;}catch{fileFailures++;}}
 const after=(await preview(auth.organizationId)).plan;
 const remaining=Object.values(after).reduce((sum,rows)=>sum+rows.length,0);
 return Response.json({ok:remaining===0,message:remaining?'Some related records remain; contact the administrator.':fileFailures?`Person records removed; ${fileFailures} document deletions require retry.`:'Student, guardian, staff, admissions and their linked records were deleted and verified. Unrelated data and configuration were preserved. Reload the dashboard.',before:counts(plan),after:counts(after),filesDeleted,fileFailures},{status:remaining?500:200});
}
