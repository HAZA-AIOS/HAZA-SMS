import type {AuthzContext} from './authorization';
export type LiveRow=Record<string,any>;
export const liveAdmin=(a:AuthzContext)=>!a.personalStudent&&!a.personalParent&&!a.linkedStudentId&&!a.linkedGuardianId&&a.permissions.has('timetable.manage');
export function validMeetingUrl(value:string){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&(u.hostname==='meet.google.com'||u.hostname==='teams.microsoft.com'||u.hostname==='teams.live.com'||u.hostname==='zoom.us'||u.hostname.endsWith('.zoom.us'));}catch{return false;}}
export function classMatches(row:LiveRow,e:LiveRow){return e.status==='active'&&e.campus_id===row.campus_id&&e.academic_year_id===row.academic_year_id&&e.class_id===row.class_id&&(!row.section_id||e.section_id===row.section_id);}
export function joinWindow(row:LiveRow,now=Date.now(),earlyMinutes=15){return row.status==='scheduled'&&now>=row.starts_at-earlyMinutes*60000&&now<=row.ends_at;}
export function dailyTokenProperties(row:LiveRow,a:AuthzContext,host:boolean){return {room_name:row.room_name,user_id:a.userId,user_name:a.displayName,is_owner:host,nbf:Math.floor(Date.now()/1000)-5,exp:Math.floor(row.ends_at/1000),eject_at_token_exp:true,start_audio_off:true,start_video_off:true,enable_screenshare:host,enable_recording_ui:false};}

export function coversLiveTeaching(scopes:LiveRow[],row:LiveRow){return scopes.some(s=>s.campus_id===row.campus_id&&s.academic_year_id===row.academic_year_id&&s.class_id===row.class_id&&(!s.section_id||s.section_id===row.section_id)&&(row.subject_scope==='all'||s.subject_id===row.subject_id));}
