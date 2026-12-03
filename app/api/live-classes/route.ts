import {env} from 'cloudflare:workers';
import {authorize,canAccessCampus,type AuthzContext} from '../../../lib/authorization';
import {familyChildren} from '../../../lib/family-access';
import {teachingScopes} from '../../../lib/teaching-scope';
import {liveAdmin,classMatches,joinWindow,validMeetingUrl,coversLiveTeaching,dailyTokenProperties,type LiveRow} from '../../../lib/live-classes';
import {schoolLiveSettings,canConfigureLive,meetingProvider} from '../../../lib/live-class-settings';
import {dailyRequest,dailyMetadata,schoolDailyKey,expireDailyRoom} from '../../../lib/live-daily';
export const dynamic='force-dynamic';
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}});
async function staffActive(a:AuthzContext,id:string,campus:string){return env.DB.prepare("SELECT id FROM staff WHERE organization_id=? AND id=? AND campus_id=? AND status='active'").bind(a.organizationId,id,campus).first();}
async function eligible(a:AuthzContext,r:LiveRow){
 if((a.activeCampusId && a.activeCampusId!==r.campus_id) || !canAccessCampus(a,r.campus_id))return false;
 if(liveAdmin(a))return true;
 if(a.linkedStudentId||a.linkedGuardianId){if(r.kind!=='class')return false;const ids=a.linkedStudentId?[a.linkedStudentId]:(await familyChildren(env.DB,a)).filter(c=>c.receives_academic===1).map(c=>c.id);for(const id of ids){if(r.audience_type==='student'&&r.student_id!==id)continue;const es=await env.DB.prepare("SELECT e.* FROM enrollments e JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id WHERE e.organization_id=? AND e.student_id=? AND e.status='active' AND s.enrollment_status='active'").bind(a.organizationId,id).all<LiveRow>();if(es.results.some(e=>classMatches(r,e)))return true;}return false;}
 if(!a.linkedStaffId||!await staffActive(a,a.linkedStaffId,r.campus_id))return false;
 if(r.host_staff_id===a.linkedStaffId)return true;
 if(r.kind==='staff')return !!await env.DB.prepare('SELECT 1 FROM live_session_invitees WHERE session_id=? AND staff_id=?').bind(r.id,a.linkedStaffId).first();
 if(r.audience_type==='student')return false;
 return coversLiveTeaching(await teachingScopes(env.DB,a),r);
}
const daily=(a:AuthzContext,path:string,body?:unknown)=>dailyRequest(env,a.organizationId,path,body);
const editable=(a:AuthzContext,r:LiveRow,settings:{enabled:boolean;teacherScheduling:boolean},scopes:LiveRow[]=[])=>settings.enabled&&r.status==='scheduled'&&(liveAdmin(a)||(a.linkedStaffId===r.host_staff_id&&(r.kind==='staff'||settings.teacherScheduling&&coversLiveTeaching(scopes,r))));
export async function GET(request:Request){
 const a=await authorize();if(!a)return json({error:'Sign in to view live classes.'},403);
 const u=new URL(request.url),q=(u.searchParams.get('q')||'').trim().slice(0,100),browse=u.searchParams.get('browse')==='1';
 const settings=await schoolLiveSettings(env.DB,a.organizationId);
 const admin=liveAdmin(a),scopes=a.linkedStaffId?(await teachingScopes(env.DB,a)).filter(s=>!a.activeCampusId||s.campus_id===a.activeCampusId):[],canCreate=settings.enabled&&(admin||(settings.teacherScheduling&&!a.linkedStudentId&&!a.linkedGuardianId&&scopes.length>0));
 if(u.searchParams.get('action')==='students'){
 const campus=u.searchParams.get('campus')||'',year=u.searchParams.get('year')||'',cls=u.searchParams.get('class')||'',section=u.searchParams.get('section')||null;
 if(!canCreate||(a.activeCampusId&&a.activeCampusId!==campus)||!canAccessCampus(a,campus)||(!admin&&!scopes.some(s=>s.campus_id===campus&&s.academic_year_id===year&&s.class_id===cls&&(!s.section_id||s.section_id===section))))return json({error:'Student selection is restricted to your assigned classes.'},403);
 const page=Math.max(0,Math.min(100,Number(u.searchParams.get('page'))||0)),search=(u.searchParams.get('studentSearch')||'').trim().slice(0,100);
 const rows=await env.DB.prepare("SELECT s.id,s.admission_number,trim(s.first_name||' '||coalesce(s.last_name,'')) name FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id WHERE s.organization_id=? AND s.enrollment_status='active' AND e.status='active' AND e.campus_id=? AND e.academic_year_id=? AND e.class_id=? AND (? IS NULL OR e.section_id=?) AND (?='' OR instr(lower(s.first_name||' '||coalesce(s.last_name,'')||' '||s.admission_number),lower(?))>0) ORDER BY s.first_name,s.last_name,s.id LIMIT 26 OFFSET ?").bind(a.organizationId,campus,year,cls,section,section,search,search,page*25).all<LiveRow>();return json({students:rows.results.slice(0,25),hasMore:rows.results.length>25});
 }
 if(u.searchParams.get('action')==='edit'){
 const row=await env.DB.prepare("SELECT l.*,s.admission_number,trim(s.first_name||' '||coalesce(s.last_name,'')) student_name FROM live_sessions l LEFT JOIN students s ON s.id=l.student_id AND s.organization_id=l.organization_id WHERE l.organization_id=? AND l.id=?").bind(a.organizationId,u.searchParams.get('id')||'').first<LiveRow>();
 if(!row||!await eligible(a,row)||!(admin||a.linkedStaffId===row.host_staff_id))return json({error:'You cannot edit this session.'},403);
 if(!editable(a,row,settings,scopes))return json({error:'Only scheduled sessions can be edited, subject to school scheduling policy.'},409);
 const invited=await env.DB.prepare('SELECT staff_id FROM live_session_invitees WHERE session_id=?').bind(row.id).all<{staff_id:string}>();
 return json({session:{...row,invitees:invited.results.map(r=>r.staff_id)}});
 }
 const rows=(await env.DB.prepare(`SELECT l.*,trim(stu.first_name||' '||coalesce(stu.last_name,'')) student_name,c.name class_name,se.name section_name,sub.name subject_name,trim(st.first_name||\' \'||coalesce(st.last_name,\'\')) host_name FROM live_sessions l LEFT JOIN students stu ON stu.id=l.student_id AND stu.organization_id=l.organization_id LEFT JOIN classes c ON c.id=l.class_id AND c.organization_id=l.organization_id LEFT JOIN sections se ON se.id=l.section_id AND se.organization_id=l.organization_id LEFT JOIN subjects sub ON sub.id=l.subject_id AND sub.organization_id=l.organization_id JOIN staff st ON st.id=l.host_staff_id AND st.organization_id=l.organization_id WHERE l.organization_id=? AND (? IS NULL OR l.campus_id=?) ORDER BY l.starts_at DESC LIMIT 500`).bind(a.organizationId,a.activeCampusId??null,a.activeCampusId??null).all<LiveRow>()).results;
 const allowed:LiveRow[]=[];for(const row of rows)if(await eligible(a,row))allowed.push(row);
 const results=allowed.filter(r=>!q||[r.title,r.host_name,r.class_name,r.subject_scope==='all'?'All subjects':r.subject_name,r.student_name,r.status].join(' ').toLowerCase().includes(q.toLowerCase()));
 const page=Math.max(0,Math.min(19,Number(u.searchParams.get('page'))||0));
 const sessions=(browse||q)?results.slice(page*25,page*25+25).map(({external_url,room_name,revision_token,...r})=>({...r,canEdit:editable(a,r,settings,scopes),canManage:admin||r.host_staff_id===a.linkedStaffId,canJoin:settings.enabled&&!a.linkedGuardianId&&joinWindow(r,Date.now(),settings.joinEarlyMinutes),meetingService:meetingProvider(String(external_url||''))})):[];
 const columns:Record<string,string>={classes:'id,name,campus_id',sections:'id,name,campus_id,class_id',subjects:'id,name',academic_years:'id,name',staff:'id,first_name,last_name,employee_number,campus_id'};
 const lookup=async(table:string)=>{
   const campus=a.activeCampusId??null;
   if(table==='classes')return (await env.DB.prepare("SELECT c.id,c.name,c.campus_id,c.academic_year_id,g.name grade_name FROM classes c LEFT JOIN grade_levels g ON g.id=c.grade_level_id AND g.organization_id=c.organization_id WHERE c.organization_id=?1 AND c.status='active' AND (?2 IS NULL OR c.campus_id IS NULL OR c.campus_id=?2) LIMIT 500").bind(a.organizationId,campus).all<LiveRow>()).results;
   const scope=table==='academic_years'?"":table==='subjects'?" AND (?2 IS NULL OR campus_id IS NULL OR campus_id=?2)":" AND (?2 IS NULL OR campus_id=?2)";
   const statement=env.DB.prepare(`SELECT ${columns[table]} FROM ${table} WHERE organization_id=?1 AND status='active'${scope} LIMIT 500`);
   return (await statement.bind(...(scope?[a.organizationId,campus]:[a.organizationId])).all<LiveRow>()).results;
 };
 let options:Record<string,unknown>={};if(canCreate||allowed.some(r=>r.host_staff_id===a.linkedStaffId&&editable(a,r,settings,scopes))){const [classes,sections,subjects,years,staff]=await Promise.all(['classes','sections','subjects','academic_years','staff'].map(lookup));options={campuses:a.campuses.filter(c=>(!a.activeCampusId||c.id===a.activeCampusId)&&canAccessCampus(a,c.id)),classes:classes.filter(c=>admin?(!c.campus_id||canAccessCampus(a,c.campus_id)):scopes.some(s=>s.class_id===c.id)),sections:sections.filter(c=>admin?canAccessCampus(a,c.campus_id):scopes.some(s=>s.class_id===c.class_id&&(!s.section_id||s.section_id===c.id))),subjects:subjects.filter(c=>admin||scopes.some(s=>s.subject_id===c.id)),years,staff:staff.filter(s=>canAccessCampus(a,s.campus_id)&&(admin||s.id===a.linkedStaffId||allowed.some(r=>r.kind==='staff'&&r.host_staff_id===a.linkedStaffId&&r.campus_id===s.campus_id))),scopes};}
 return json({sessions,total:results.length,canCreate,admin,canConfigure:canConfigureLive(a),settings:{enabled:settings.enabled,defaultProvider:settings.defaultProvider,allowedProviders:settings.allowedProviders,joinEarlyMinutes:settings.joinEarlyMinutes,maxDurationMinutes:settings.maxDurationMinutes,instructions:settings.instructions},parent:!!a.linkedGuardianId,providerReady:(await dailyMetadata(env,a.organizationId)).configured,stats:{upcoming:allowed.filter(r=>r.status==='scheduled'&&r.ends_at>Date.now()).length,classes:allowed.filter(r=>r.kind==='class').length,meetings:allowed.filter(r=>r.kind==='staff').length},options});
}
export async function POST(request:Request){
 const a=await authorize();if(!a)return json({error:'Sign in required.'},403);
 if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Invalid request origin.'},403);
 try{
 const b=await request.json() as LiveRow,admin=liveAdmin(a),settings=await schoolLiveSettings(env.DB,a.organizationId);
 let existing:LiveRow|null=null;
 if(b.action==='edit'){
 existing=await env.DB.prepare('SELECT * FROM live_sessions WHERE organization_id=? AND id=?').bind(a.organizationId,String(b.id||'')).first<LiveRow>();
 if(!existing||!await eligible(a,existing)||!(admin||a.linkedStaffId===existing.host_staff_id))return json({error:'You cannot edit this session.'},403);
 if(!editable(a,existing,settings,a.linkedStaffId?await teachingScopes(env.DB,a):[]))return json({error:'Only scheduled sessions can be edited, subject to school policy.'},409);
 if(typeof b.revision_token!=='string'||b.revision_token!==existing.revision_token)return json({error:'This session changed. Reopen Edit to load the latest version.'},409);
 }
 if(b.action==='create'||b.action==='edit'){
 if(!settings.enabled||(!admin&&!settings.teacherScheduling&&existing?.kind!=='staff'))return json({error:'Scheduling is disabled in your school’s live-class settings.'},403);
 if(a.linkedStudentId||a.linkedGuardianId)return json({error:'Scheduling is restricted to authorized staff.'},403);
 if(!['external','daily'].includes(b.provider))return json({error:'Choose an enabled video provider in your school settings.'},400);

 const title=String(b.title||'').trim(),description=String(b.description||'').trim(),campus=String(b.campus_id||''),kind=b.kind,host=String(b.host_staff_id||''),starts=Number(b.starts_at),ends=Number(b.ends_at);
 if(!title||title.length>160||description.length>2000||!['class','staff'].includes(kind)||!['daily','external'].includes(b.provider)||!Number.isFinite(starts)||!Number.isFinite(ends)||starts<Date.now()-60000||ends<=starts||ends-starts>settings.maxDurationMinutes*60000)return json({error:`Enter a title and a future session within your school’s ${settings.maxDurationMinutes}-minute duration limit.`},400);
 if(!canAccessCampus(a,campus)||!await staffActive(a,host,campus))return json({error:'Select an active host in an authorized campus.'},403);
 if(b.subject_scope&&!['single','all'].includes(b.subject_scope))return json({error:'Choose a subject or all subjects.'},400);
 const row={campus_id:campus,academic_year_id:b.academic_year_id,class_id:b.class_id,section_id:b.section_id||null,subject_id:b.subject_scope==='all'?null:b.subject_id,subject_scope:b.subject_scope==='all'?'all':'single'};
 if(!admin&&(host!==a.linkedStaffId||(existing?.kind==='staff'?kind!=='staff':kind!=='class'||!coversLiveTeaching(await teachingScopes(env.DB,a),row))))return json({error:'Teachers may schedule only their own assigned classes.'},403);
 if(kind==='class'){
 const cl=await env.DB.prepare("SELECT id FROM classes WHERE organization_id=? AND id=? AND status='active' AND (campus_id IS NULL OR campus_id=?) AND (academic_year_id IS NULL OR academic_year_id=?)").bind(a.organizationId,b.class_id||'',campus,b.academic_year_id||'').first();
 const year=await env.DB.prepare("SELECT id FROM academic_years WHERE organization_id=? AND id=? AND status='active'").bind(a.organizationId,b.academic_year_id||'').first();
 const subject=row.subject_scope==='all'?true:await env.DB.prepare("SELECT id FROM subjects WHERE organization_id=? AND id=? AND status='active'").bind(a.organizationId,b.subject_id||'').first();
 const section=!b.section_id||await env.DB.prepare("SELECT id FROM sections WHERE organization_id=? AND id=? AND campus_id=? AND class_id=? AND status='active'").bind(a.organizationId,b.section_id,campus,b.class_id).first();
 const assigned=await env.DB.prepare("SELECT 1 FROM teacher_subject_assignments WHERE organization_id=? AND staff_id=? AND campus_id=? AND academic_year_id=? AND class_id=? AND (? IS NULL OR subject_id=?) AND status='active' AND (section_id IS NULL OR section_id=?)").bind(a.organizationId,host,campus,b.academic_year_id||'',b.class_id||'',row.subject_scope==='all'?null:b.subject_id||'',row.subject_scope==='all'?null:b.subject_id||'',b.section_id||null).first();
 if(!cl||!year||!subject||!section||(!admin&&!assigned))return json({error:'Match an active class, section, year and subject to the host’s teaching assignment.'},400);
 }
 const audience=kind==='class'?(b.audience_type||'class'):'class',studentId=kind==='class'&&audience==='student'?String(b.student_id||''):null;
 if(!['class','student'].includes(audience))return json({error:'Choose whole class or one student.'},400);
 if(studentId!==null){const enrolled=await env.DB.prepare("SELECT s.id FROM students s JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id WHERE s.organization_id=? AND s.id=? AND s.enrollment_status='active' AND e.status='active' AND e.campus_id=? AND e.academic_year_id=? AND e.class_id=? AND (? IS NULL OR e.section_id=?)").bind(a.organizationId,studentId,campus,b.academic_year_id||'',b.class_id||'',b.section_id||null,b.section_id||null).first();if(!enrolled)return json({error:'Select an active student enrolled in this class, section and year.'},400);}
 if(row.subject_scope==='all'&&(kind!=='class'||new Date(starts+18000000).toISOString().slice(0,10)!==new Date(ends-1+18000000).toISOString().slice(0,10)))return json({error:'All-subject sessions must start and end on the same Pakistan school day.'},400);
 const service=b.provider==='daily'?'daily':meetingProvider(String(b.external_url||'')),oldService=existing?.provider==='daily'?'daily':meetingProvider(String(existing?.external_url||''));
 if(!service||(!settings.allowedProviders.includes(service)&&(!existing||oldService!==service))||(b.meeting_service&&b.meeting_service!==service))return json({error:'The meeting link must match a provider enabled by your school.'},400);
 if(b.provider==='external'&&!validMeetingUrl(String(b.external_url||'')))return json({error:'Use an HTTPS Google Meet, Zoom or Microsoft Teams meeting link.'},400);
 if(b.provider==='daily'&&!await schoolDailyKey(env,a.organizationId))return json({error:'Connect your school’s Daily API key in Settings first.'},409);
 const invitees=kind==='staff'?[...new Set<string>(Array.isArray(b.invitees)?b.invitees:[])]:[];
 if(kind==='staff'&&!invitees.length)return json({error:'Choose staff to invite.'},400);
 if(invitees.length>100)return json({error:'Select up to 100 staff.'},400);
 for(const id of invitees)if(!await staffActive(a,id,campus))return json({error:'Every invitee must be active in the selected campus.'},400);
 const conflict=await env.DB.prepare("SELECT id FROM live_sessions WHERE organization_id=? AND id!=? AND status='scheduled' AND starts_at<? AND ends_at>? AND (host_staff_id=? OR (?='class' AND kind='class' AND campus_id=? AND academic_year_id=? AND class_id=? AND (section_id IS NULL OR ? IS NULL OR section_id=?) AND (audience_type='class' OR ?='class' OR student_id=?))) LIMIT 1").bind(a.organizationId,existing?.id||'',ends,starts,host,kind,campus,b.academic_year_id||null,b.class_id||null,b.section_id||null,b.section_id||null,audience,studentId).first();
 if(conflict)return json({error:'This host or class already has an overlapping live session.'},409);
 const id=existing?.id||crypto.randomUUID(),room='haza-'+crypto.randomUUID(),token=crypto.randomUUID(),updated=Date.now();
 const fields=['campus_id','title','description','kind','host_staff_id','academic_year_id','class_id','section_id','subject_id','starts_at','ends_at','provider','external_url','room_name','audience_type','student_id','subject_scope','revision_token','updated_at'];
 const values=[campus,title,description,kind,host,kind==='class'?b.academic_year_id:null,kind==='class'?b.class_id:null,kind==='class'?(b.section_id||null):null,kind==='class'?row.subject_id:null,starts,ends,b.provider,b.provider==='external'?b.external_url:null,room,audience,studentId,kind==='class'?row.subject_scope:'single',token,updated];
 // A new private-room name prevents old access tokens from authorizing a revised audience.
 if(existing?.provider==='daily'&&await env.DB.prepare('SELECT 1 FROM live_session_access WHERE organization_id=? AND session_id=? LIMIT 1').bind(a.organizationId,existing.id).first())await expireDailyRoom(env,a.organizationId,existing.room_name);
 const mutation=existing?env.DB.prepare(`UPDATE live_sessions SET ${fields.map(f=>f+'=?').join(',')} WHERE id=? AND organization_id=? AND status='scheduled' AND revision_token=?`).bind(...values,id,a.organizationId,b.revision_token):env.DB.prepare(`INSERT INTO live_sessions(id,organization_id,created_by,${fields.join(',')}) VALUES(${Array(3+fields.length).fill('?').join(',')})`).bind(id,a.organizationId,a.userId,...values);
 const guard="EXISTS(SELECT 1 FROM live_sessions WHERE id=? AND organization_id=? AND revision_token=?)";
 const previousInvites=existing?(await env.DB.prepare('SELECT staff_id FROM live_session_invitees WHERE session_id=?').bind(id).all<{staff_id:string}>()).results.map(r=>r.staff_id):[];
 const statements=[mutation];
 if(existing)statements.push(env.DB.prepare('INSERT INTO live_session_revisions(id,organization_id,session_id,before_json,after_json,changed_by) SELECT ?,?,?,?,?,? WHERE '+guard).bind(crypto.randomUUID(),a.organizationId,id,JSON.stringify({...existing,invitees:previousInvites}),JSON.stringify({...Object.fromEntries(fields.map((f,i)=>[f,values[i]])),invitees}),a.userId,id,a.organizationId,token));
 if(existing)statements.push(env.DB.prepare('DELETE FROM live_session_invitees WHERE session_id=? AND '+guard).bind(id,id,a.organizationId,token));
 for(const invitee of invitees)statements.push(env.DB.prepare('INSERT INTO live_session_invitees(session_id,staff_id) SELECT ?,? WHERE '+guard).bind(id,invitee,id,a.organizationId,token));
 statements.push(env.DB.prepare("INSERT INTO audit_logs(id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) SELECT ?,?,?,?,'live_session',?,'success',? WHERE "+guard).bind(crypto.randomUUID(),a.organizationId,a.userId,existing?'live_session.edit':'live_session.create',id,JSON.stringify({kind,audience,subjectScope:row.subject_scope,provider:b.provider}),id,a.organizationId,token));
 const result=await env.DB.batch(statements);
 if(existing&&Number(result[0]?.meta?.changes??0)!==1)return json({error:'Another person changed this session. Reopen Edit before saving.'},409);
 return json({ok:true,id});
 }
 const row=await env.DB.prepare('SELECT * FROM live_sessions WHERE organization_id=? AND id=?').bind(a.organizationId,String(b.id||'')).first<LiveRow>();
 if(!row||!await eligible(a,row))return json({error:'Session not available to this account.'},403);
 const host=admin||a.linkedStaffId===row.host_staff_id;
 if(b.action==='cancel'||b.action==='complete'){
 if(!host)return json({error:'Host permission required.'},403);
 if(row.status!=='scheduled')return json({error:'This session is already closed.'},409);
 if(row.provider==='daily'&&await env.DB.prepare('SELECT 1 FROM live_session_access WHERE organization_id=? AND session_id=? LIMIT 1').bind(a.organizationId,row.id).first())await expireDailyRoom(env,a.organizationId,row.room_name);
 const closed=await env.DB.prepare("UPDATE live_sessions SET status=?,updated_at=? WHERE id=? AND organization_id=? AND status='scheduled' AND revision_token=?").bind(b.action==='cancel'?'cancelled':'completed',Date.now(),row.id,a.organizationId,row.revision_token).run();if(closed.meta.changes!==1)return json({error:'Session changed. Refresh before closing it.'},409);return json({ok:true});
 }
 if(b.action==='access'){
 if(!host)return json({error:'Host permission required.'},403);const logs=await env.DB.prepare('SELECT u.display_name,a.accessed_at FROM live_session_access a JOIN users u ON u.id=a.user_id WHERE a.organization_id=? AND a.session_id=? ORDER BY a.accessed_at DESC LIMIT 200').bind(a.organizationId,row.id).all();return json({logs:logs.results});
 }
 if(b.action!=='join')return json({error:'Unknown action.'},400);
 if(a.linkedGuardianId)return json({error:'Parents can view class schedules; students join using their own accounts.'},403);
 if(!settings.enabled)return json({error:'Live classes are disabled by your school administrator.'},403);
 if(!joinWindow(row,Date.now(),settings.joinEarlyMinutes))return json({error:`Joining opens ${settings.joinEarlyMinutes} minutes before the session and closes at its scheduled end.`},409);
 let url=row.external_url;
 if(row.provider==='daily'){
 let room:LiveRow;
 // Idempotent room name; a concurrent host/learner may have created it already.
 room=await daily(a,'rooms/'+row.room_name);if(room.missing){try{room=await daily(a,'rooms',{name:row.room_name,privacy:'private',properties:{nbf:Math.floor((row.starts_at-settings.joinEarlyMinutes*60000)/1000),exp:Math.floor(row.ends_at/1000),eject_at_room_exp:true,enable_knocking:false,enable_prejoin_ui:true,enable_chat:true,enable_hand_raising:true,start_audio_off:true,start_video_off:true}});}catch{room=await daily(a,'rooms/'+row.room_name);}}
 const token=await daily(a,'meeting-tokens',{properties:dailyTokenProperties(row,a,host)});
 if(typeof token.token!=='string'||!token.token)throw Error('Daily returned an invalid access token.');
 const parsed=new URL(String(room.url));if(parsed.protocol!=='https:'||!parsed.hostname.endsWith('.daily.co'))throw new Error('Invalid provider room.');parsed.searchParams.set('t',String(token.token));url=parsed.toString();
 }
 if(row.provider==='external'&&!validMeetingUrl(String(url)))return json({error:'Meeting link is unavailable.'},409);
 const current=await env.DB.prepare('SELECT status,revision_token FROM live_sessions WHERE organization_id=? AND id=?').bind(a.organizationId,row.id).first<{status:string;revision_token:string}>();
 if(!current||current.status!=='scheduled'||current.revision_token!==row.revision_token){if(row.provider==='daily'){try{await expireDailyRoom(env,a.organizationId,row.room_name);}catch{/* No token or link is released when a session changes. */}}return json({error:'Session changed while joining. Refresh and try again.'},409);}
 await env.DB.prepare('INSERT INTO live_session_access(id,organization_id,session_id,user_id) VALUES(?,?,?,?)').bind(crypto.randomUUID(),a.organizationId,row.id,a.userId).run();
 return json({url,provider:row.provider});
 }catch(error){return json({error:error instanceof Error&&/Daily|video provider|Invalid provider/.test(error.message)?error.message:'Unable to save this live session. Check your entries and try again.'},400);}
}
