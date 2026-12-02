import {env} from 'cloudflare:workers';
import {authorize} from '../../../lib/authorization';
import {familyChildren} from '../../../lib/family-access';
import {requireSameOrigin,enforceRateLimit} from '../../../lib/security';
export const dynamic='force-dynamic';
const clean=(v:unknown,n=500)=>String(v??'').trim().slice(0,n);
export async function POST(request:Request){
 const same=requireSameOrigin(request);if(same)return same;
 const a=await authorize('communications.send');
 if(!a?.linkedGuardianId||a.linkedStudentId||a.linkedStaffId||a.organizationWide)return Response.json({error:'A linked parent account is required.'},{status:403});
 const b=await request.json().catch(()=>null),child=(await familyChildren(env.DB,a)).find(c=>c.id===clean(b?.studentId,80)&&c.receives_academic===1);
 if(!child)return Response.json({error:'You may apply only for an academically linked child.'},{status:403});
 const starts=clean(b?.startsOn,10),ends=clean(b?.endsOn,10),reason=clean(b?.reason),id=clean(b?.requestId,36),days=(Date.parse(ends)-Date.parse(starts))/86400000+1,today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Karachi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const validDate=(d:string)=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
 if(!validDate(starts)||!validDate(ends)||starts<today||days<1||days>365||reason.length<5||!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id))return Response.json({error:'Enter a valid current/future date range and a reason of at least five characters.'},{status:400});
 if(!await enforceRateLimit(a,'parent.leave.request',10,300))return Response.json({error:'Please wait before sending another leave application.'},{status:429});
 const profile=await env.DB.prepare("SELECT e.campus_id,c.name campus_name,cl.name class_name,se.name section_name FROM enrollments e JOIN academic_years y ON y.id=e.academic_year_id AND y.organization_id=e.organization_id JOIN campuses c ON c.id=e.campus_id AND c.organization_id=e.organization_id JOIN classes cl ON cl.id=e.class_id AND cl.organization_id=e.organization_id LEFT JOIN sections se ON se.id=e.section_id AND se.organization_id=e.organization_id WHERE e.organization_id=?1 AND e.student_id=?2 AND e.status='active' ORDER BY y.is_current DESC,y.starts_on DESC LIMIT 1").bind(a.organizationId,child.id).first<Record<string,string>>();
 if(!profile)return Response.json({error:'This child needs an active enrollment. Contact the school office.'},{status:409});
 const office=await env.DB.prepare("SELECT DISTINCT u.id FROM users u JOIN organization_memberships om ON om.user_id=u.id AND om.organization_id=?1 AND om.status='active' JOIN membership_roles mr ON mr.membership_id=om.id JOIN roles r ON r.id=mr.role_id AND (r.organization_id=?1 OR r.organization_id IS NULL) WHERE u.status='active' AND r.key IN ('principal','school_administrator','super_administrator','receptionist') AND (mr.campus_id IS NULL OR mr.campus_id=?2) ORDER BY CASE r.key WHEN 'principal' THEN 0 WHEN 'school_administrator' THEN 1 WHEN 'super_administrator' THEN 2 ELSE 3 END,u.id LIMIT 1").bind(a.organizationId,profile.campus_id).first<{id:string}>();
 if(!office)return Response.json({error:'No active school office recipient is configured. Please contact the office directly.'},{status:409});
 const subject=`[LEAVE] ${child.admission_number} · ${starts} to ${ends}`.slice(0,160),body=`Parent leave application\nChild: ${child.first_name} ${child.last_name||''} (${child.admission_number})\nCampus: ${profile.campus_name}\nClass: ${profile.class_name} ${profile.section_name||''}\nDates: ${starts} to ${ends} (${days} day(s))\nReason: ${reason}\n\nFor school office review. Attendance has not been changed.\nReference: ${id}`;
 const existing=await env.DB.prepare('SELECT sender_user_id,body FROM direct_messages WHERE id=?1 AND organization_id=?2').bind(id,a.organizationId).first<{sender_user_id:string;body:string}>();
 if(existing)return existing.sender_user_id===a.userId&&existing.body===body?Response.json({ok:true,message:'This leave application was already sent. See Communication → Sent messages.'}):Response.json({error:'This application reference is already in use. Refresh and try again.'},{status:409});
 const results=await env.DB.batch([
  env.DB.prepare('INSERT OR IGNORE INTO direct_messages(id,organization_id,campus_id,sender_user_id,recipient_user_id,subject,body) VALUES(?1,?2,?3,?4,?5,?6,?7)').bind(id,a.organizationId,profile.campus_id,a.userId,office.id,subject,body),
  env.DB.prepare("INSERT INTO user_notifications(id,organization_id,campus_id,user_id,event_code,title,body,entity_type,entity_id) SELECT ?1,?2,?3,?4,'direct_message',?5,?6,'direct_message',?7 WHERE changes()>0").bind(crypto.randomUUID(),a.organizationId,profile.campus_id,office.id,subject,'A parent leave application is waiting for office review.',id),
  env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) SELECT ?1,?2,?3,?4,'parent.leave.request','direct_message',?5,'success' WHERE changes()>0").bind(crypto.randomUUID(),a.organizationId,profile.campus_id,a.userId,id),
 ]);
 return Response.json({ok:true,message:results[0].meta.changes?'Leave application sent to the school office. View it in Communication → Sent messages. Attendance remains unchanged pending office review.':'This leave application was already sent.'});
}
