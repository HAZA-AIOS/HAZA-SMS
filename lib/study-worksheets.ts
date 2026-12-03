import {env} from "cloudflare:workers";
import {studyPilot} from "./study-pilot";
import {campusIds, learnerCourses, PAGE, staff,type StudyActor} from "./study-access";

type Course=Awaited<ReturnType<typeof learnerCourses>>[number];
export type Sheet={id:string;title:string;course:string;chapter:string;skill:string;level:string;language:string;grade:string;grade_id:string|null;campus_id:string|null;audience:string;pages:number;has_key:number;pilot:number};
export type StoredSheet=Sheet & {file_key:string;answer_key:string|null;archived_at:number|null};
export const pilotMetadata:Sheet[]=studyPilot.map(p=>({id:p.id,title:p.title,course:p.subject,chapter:p.chapter,skill:p.skill,level:p.level,language:p.language,grade:p.grade,grade_id:null,campus_id:null,audience:"students",pages:1,has_key:1,pilot:1}));
function pilotGrade(grade:string) {
  const s=grade.toLowerCase().replace(/[-_]/g," ");
  if (/\b(3|iii|three|third)\b/.test(s)) return "Grade 3";
  if (/\b(4|iv|four|fourth)\b/.test(s)) return "Grade 4";
  if (/\b(1|2|i|ii|one|two|first|second|nursery|prep|kg|kindergarten|reception|playgroup|early|montessori)\b/.test(s)) return "Early Primary";
  return "";
}
const columns="w.id,w.title,w.course,w.chapter,w.skill,w.level,w.language,w.grade_id,w.campus_id,w.audience,w.pages,(w.answer_key IS NOT NULL) has_key,0 pilot,coalesce(g.name,'All grades') grade";
const from=" FROM study_worksheets w LEFT JOIN grade_levels g ON g.organization_id=w.organization_id AND g.id=w.grade_id ";
export async function findSheet(org:string,id:string) {
  const preset=pilotMetadata.find(p=>p.id===id);
  if (preset) return {...preset,file_key:"",answer_key:null,archived_at:null} as StoredSheet;
  return env.DB.prepare("SELECT "+columns+",w.file_key,w.answer_key,w.archived_at"+from+"WHERE w.organization_id=? AND w.id=?").bind(org,id).first<StoredSheet>();
}
export function visibleSheet(who:StudyActor,s:Sheet,courses:Course[]) {
  if (staff(who.role)) return !s.campus_id || campusIds(who.auth).includes(s.campus_id);
  if (s.audience!=="students") return false;
  return courses.some(c=>(!s.campus_id || s.campus_id===c.campus_id) && (!s.grade_id || c.grade_level_id===s.grade_id) && (!s.pilot || pilotGrade(c.grade)===s.grade));
}
export async function catalog(who:StudyActor,student:string|null,q:string,offset:number,course="",chapter="",level="") {
  const courses=student?await learnerCourses(who.auth.organizationId,student):[];
  const terms=q.toLowerCase();
  const allowedPilots=pilotMetadata.filter(p=>visibleSheet(who,p,courses));
  const presets=allowedPilots.filter(p=>(!course||p.course===course)&&(!chapter||p.chapter===chapter)&&(!level||p.level===level) && [p.title,p.grade,p.course,p.chapter,p.skill,p.level,p.language].join(" ").toLowerCase().includes(terms));
  // Keep school uploads first. Both sources contribute to one consistently paginated list.
  const staffScope="(w.campus_id IS NULL OR w.campus_id IN (SELECT value FROM json_each(?2)))";
  const childScope=`w.audience='students' AND EXISTS(SELECT 1 FROM json_each(?2) ec
    WHERE (w.campus_id IS NULL OR w.campus_id=json_extract(ec.value,'$.campus_id'))
    AND (w.grade_id IS NULL OR w.grade_id=json_extract(ec.value,'$.grade_level_id')))`;
  const scope="WHERE w.organization_id=?1 AND w.archived_at IS NULL AND "+(staff(who.role)?staffScope:childScope);
  const where=scope+
    " AND (?4='' OR w.course=?4) AND (?5='' OR w.chapter=?5) AND (?6='' OR w.level=?6)"+
    " AND instr(lower(w.title||' '||w.course||' '||w.chapter||' '||w.skill||' '||w.level||' '||w.language||' '||coalesce(g.name,'')),?3)>0";
  const args=[who.auth.organizationId,JSON.stringify(staff(who.role)?campusIds(who.auth):courses),terms];
  const facets=(await env.DB.prepare("SELECT DISTINCT w.course,w.chapter,w.level"+from+scope+" ORDER BY w.course,w.chapter,w.level LIMIT 600").bind(args[0],args[1]).all<{course:string;chapter:string;level:string}>()).results;
  const choices=[...allowedPilots,...facets];
  const unique=(values:string[])=>[...new Set(values)].sort((a,b)=>a.localeCompare(b));
  const filters={courses:unique(choices.map(v=>v.course)),chapters:unique(choices.filter(v=>!course||v.course===course).map(v=>v.chapter)),levels:unique(choices.filter(v=>(!course||v.course===course)&&(!chapter||v.chapter===chapter)).map(v=>v.level))};
  args.push(course,chapter,level);
  const records=(await env.DB.prepare("SELECT "+columns+from+where+" ORDER BY w.created_at DESC,w.id LIMIT ?7 OFFSET ?8").bind(...args,PAGE+1,offset).all<Sheet>()).results;
  if(records.length>=PAGE+1)return {rows:records,filters};
  const count=(await env.DB.prepare("SELECT count(*) n"+from+where).bind(...args).first<{n:number}>())?.n??0;
  return {rows:[...records,...presets.slice(Math.max(0,offset-count),Math.max(0,offset-count)+PAGE+1-records.length)],filters};
}
