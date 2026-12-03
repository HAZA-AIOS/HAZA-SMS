import { env } from 'cloudflare:workers';
import { authorize } from '../../../../lib/authorization';
import { enforceRateLimit, requireSameOrigin } from '../../../../lib/security';
export const dynamic='force-dynamic';
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
export async function POST(request:Request){
 const origin=requireSameOrigin(request);if(origin)return origin;
 const body=await request.json().catch(()=>null);
 const auth=await authorize(body?.action==='create'?'staff_attendance.manage':'staff_attendance.view');
 if(!auth)return Response.json({error:'Sign in with your school staff account.'},{status:403});
 if(!await enforceRateLimit(auth,'biometric.device.enrollment',20,300))return Response.json({error:'Try again later.'},{status:429});
 const fail=(error:string,status=400)=>Response.json({error},{status});
 if(body?.action==='create'){
  if(auth.personalStaff)return fail('Administrator access is required.',403);
  const staff=await env.DB.prepare("SELECT s.id,s.campus_id FROM staff s JOIN campuses c ON c.id=s.campus_id AND c.organization_id=s.organization_id WHERE s.id=?1 AND s.organization_id=?2 AND s.status='active' AND c.status='active'").bind(String(body.staffId||''),auth.organizationId).first<{id:string;campus_id:string}>();
  if(!staff||(auth.activeCampusId&&staff.campus_id!==auth.activeCampusId)||!auth.attendanceDeviceAdminCampuses?.has(staff.campus_id))return fail('An administrator for this campus must approve staff device pairing.',403);
  const token=crypto.randomUUID()+crypto.randomUUID(),id=crypto.randomUUID(),expiresAt=Date.now()+600000;
  await env.DB.prepare('INSERT INTO biometric_device_invites(id,organization_id,campus_id,staff_id,token_hash,created_by,expires_at) VALUES(?1,?2,?3,?4,?5,?6,?7)').bind(id,auth.organizationId,staff.campus_id,staff.id,await hash(token),auth.userId,expiresAt).run();
  return Response.json({url:new URL('/attendance-device',request.url).toString()+'#enroll='+token,expiresAt},{headers:{'cache-control':'no-store'}});
 }
 if(body?.action!=='redeem'||!auth.personalStaff||!auth.linkedStaffId)return fail('Sign in as the staff member named on this invitation.',403);
 const identifier=String(body.deviceIdentifier||'');if(!/^[a-zA-Z0-9-]{20,100}$/.test(identifier))return fail('Invalid browser device identifier.');
 const tokenHash=await hash(String(body.token||''));
 const invite=await env.DB.prepare('SELECT id,campus_id FROM biometric_device_invites WHERE token_hash=?1 AND organization_id=?2 AND staff_id=?3 AND expires_at>?4 AND consumed_by IS NULL').bind(tokenHash,auth.organizationId,auth.linkedStaffId,Date.now()).first<{id:string;campus_id:string}>();
 if(!invite){
  const already=await env.DB.prepare("SELECT d.id FROM biometric_device_invites i JOIN biometric_devices d ON d.organization_id=i.organization_id AND d.device_identifier=i.consumed_device WHERE i.token_hash=?1 AND i.organization_id=?2 AND i.staff_id=?3 AND i.consumed_by=?4 AND i.consumed_device=?5 AND i.expires_at>?6 AND d.status='active' AND d.owner_user_id=?4 AND d.owner_staff_id=?3 AND d.campus_id=i.campus_id").bind(tokenHash,auth.organizationId,auth.linkedStaffId,auth.userId,identifier,Date.now()).first();
  if(already)return Response.json({ok:true,message:'This browser is already registered for your own attendance.'});
  return fail('This code has expired, was used, or belongs to another staff account.',409);
 }
 const staff=await env.DB.prepare("SELECT id FROM staff WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='active'").bind(auth.linkedStaffId,auth.organizationId,invite.campus_id).first();
 if(!staff||!auth.allowedCampusIds.has(invite.campus_id))return fail('Staff campus access has changed. Ask the office for a new code.',403);
 const existing=await env.DB.prepare('SELECT id FROM biometric_devices WHERE organization_id=?1 AND device_identifier=?2 AND (owner_user_id IS NULL OR owner_user_id<>?3 OR owner_staff_id<>?4)').bind(auth.organizationId,identifier,auth.userId,auth.linkedStaffId).first();
 if(existing)return fail('This browser is already registered to another user or as a shared school device.',409);
 const claim=crypto.randomUUID(),deviceId=crypto.randomUUID();
 await env.DB.batch([
 env.DB.prepare('UPDATE biometric_device_invites SET consumed_by=?1,consumed_device=?2,claim_id=?3 WHERE id=?4 AND consumed_by IS NULL AND expires_at>?5').bind(auth.userId,identifier,claim,invite.id,Date.now()),
 env.DB.prepare("INSERT INTO biometric_devices(id,organization_id,campus_id,device_identifier,name,status,authorized_by,owner_staff_id,owner_user_id) SELECT ?1,organization_id,campus_id,?2,?3,'active',created_by,staff_id,?4 FROM biometric_device_invites WHERE id=?5 AND claim_id=?6 ON CONFLICT(organization_id,device_identifier) DO UPDATE SET campus_id=excluded.campus_id,status='active',name=excluded.name,authorized_by=excluded.authorized_by,updated_at=unixepoch()*1000 WHERE biometric_devices.owner_user_id=excluded.owner_user_id AND biometric_devices.owner_staff_id=excluded.owner_staff_id").bind(deviceId,identifier,auth.displayName+' · personal device',auth.userId,invite.id,claim),
 env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) SELECT ?1,organization_id,campus_id,?2,'biometric.device.qr_enroll','biometric_device',?3,'success' FROM biometric_device_invites WHERE id=?4 AND claim_id=?5").bind(crypto.randomUUID(),auth.userId,deviceId,invite.id,claim)
 ]);
 const won=await env.DB.prepare('SELECT id FROM biometric_device_invites WHERE id=?1 AND claim_id=?2').bind(invite.id,claim).first();
 return won?Response.json({ok:true,message:'This browser is registered for your own attendance.'}):fail('This code was already used.',409);
}
