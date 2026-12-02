import type {D1Database} from '@cloudflare/workers-types';
import type {AuthzContext} from './authorization';
import {reportQuery,type ReportFilters} from './lms-reports';
import {releasedQuestionEvidence,assessmentEvidence} from './mastery-evidence';
import {evaluateMastery,type MasteryEvidence} from './mastery-progression';
import {badgeEligibility} from './badge-achievements';
import {insightDefinitions,type InsightKind,type InsightRow,type TeachingSeed} from './assessment-insight-definitions';
export * from './assessment-insight-definitions';
type Row=Record<string,any>;
export class InsightLimit extends Error {}
const average=(values:number[])=>values.length?Math.round(values.reduce((n,v)=>n+v,0)/values.length*10)/10:null;
const percent=(n:number,d:number)=>d?Math.round(n/d*1000)/10:null;
const names=(r:Row)=>({campus:r.campus,class_name:r.class_name,subject:r.subject});
export async function assessmentInsights(db:D1Database,a:AuthzContext,f:ReportFilters,kind:InsightKind,term?:{starts_on:string;ends_on:string},threshold=70){
 const q=reportQuery(a,f,term),teacher="(?8='' OR EXISTS(SELECT 1 FROM teacher_subject_assignments ta WHERE ta.organization_id=?1 AND ta.staff_id=?8 AND ta.status='active' AND ta.campus_id=e.campus_id AND ta.academic_year_id=e.academic_year_id AND ta.class_id=e.class_id AND ta.subject_id=x.subject_id AND (ta.section_id IS NULL OR ta.section_id=e.section_id)))";
 const assessmentStatus=['mastery','certificates'].includes(kind)?"x.status IN ('published','closed','archived')":"x.status IN ('published','closed')";
 const base=q.cte+", assessment_pairs AS (SELECT DISTINCT e.*,x.id assessment_id,x.title assessment,x.subject_id,su.name subject,x.show_result,x.published_version FROM lms_assessments x JOIN eligible e ON e.campus_id=x.campus_id AND e.academic_year_id=x.academic_year_id AND e.class_id=x.class_id AND (x.section_id IS NULL OR x.section_id=e.section_id) JOIN students st ON st.id=e.student_id AND st.organization_id=?1 JOIN subjects su ON su.id=x.subject_id AND su.organization_id=x.organization_id WHERE x.organization_id=?1 AND st.enrollment_status='active' AND "+assessmentStatus+" AND (?7='' OR x.subject_id=?7) AND (x.assignment_mode!='students' OR EXISTS(SELECT 1 FROM lms_assessment_assignments ax WHERE ax.organization_id=?1 AND ax.assessment_id=x.id AND ax.student_id=e.student_id)) AND "+teacher+"), scoped_attempts AS (SELECT DISTINCT at.*,p.student,p.campus,p.class_name,p.subject,p.subject_id,p.campus_id,p.class_id,p.academic_year_id,p.assessment,p.show_result,p.published_version,fi.attempt_version finalized_version,v.attempt_id voided FROM lms_assessment_attempts at JOIN assessment_pairs p ON p.assessment_id=at.assessment_id AND p.student_id=at.student_id LEFT JOIN lms_mastery_finalizations fi ON fi.organization_id=?1 AND fi.attempt_id=at.id AND fi.attempt_version=at.state_version LEFT JOIN lms_mastery_voids v ON v.organization_id=?1 AND v.attempt_id=at.id WHERE at.organization_id=?1 AND (?10='' OR date(coalesce(at.submitted_at,at.started_at)/1000,'unixepoch') BETWEEN ?10 AND ?11))";
 const pairCount=await db.prepare(base+" SELECT count(*) n FROM assessment_pairs").bind(...q.values).first<Row>();
 const attemptCount=await db.prepare(base+" SELECT count(*) n,coalesce(sum(length(snapshot_json)),0) snapshot_bytes FROM scoped_attempts").bind(...q.values).first<Row>();
 if(Number(pairCount?.n)>5000||Number(attemptCount?.n)>2000)throw new InsightLimit('Narrow the academic filters: this evidence report supports 5,000 learner-assessment pairs and 2,000 attempts per request.');
 if(Number(attemptCount?.snapshot_bytes)>8000000)throw new InsightLimit('Narrow the academic filters: saved attempt evidence exceeds the safe report size.');
 const responseCount=await db.prepare(base+" SELECT count(*) n FROM lms_assessment_responses r JOIN (SELECT DISTINCT id FROM scoped_attempts) at ON at.id=r.attempt_id WHERE r.organization_id=?1").bind(...q.values).first<Row>();
 if(Number(responseCount?.n)>20000)throw new InsightLimit('Narrow the academic filters: this report supports 20,000 question observations per request.');
 const [pairResult,attemptResult,responseResult,objectiveResult]=await Promise.all([
 db.prepare(base+" SELECT * FROM assessment_pairs ORDER BY class_name,subject,assessment,student_id").bind(...q.values).all<Row>(),
 db.prepare(base+" SELECT * FROM scoped_attempts ORDER BY coalesce(submitted_at,started_at) DESC,id DESC").bind(...q.values).all<Row>(),
 db.prepare(base+" SELECT r.* FROM lms_assessment_responses r JOIN (SELECT DISTINCT id FROM scoped_attempts) at ON at.id=r.attempt_id WHERE r.organization_id=?1").bind(...q.values).all<Row>(),
 db.prepare("SELECT id,title,subject_id FROM learning_objectives WHERE organization_id=?1").bind(a.organizationId).all<Row>()
 ]);
 const pairs=[...new Map(pairResult.results.map(p=>[p.assessment_id+':'+p.student_id,p])).values()],attempts=attemptResult.results,responses=responseResult.results,objectives=objectiveResult.results;
 const released=attempts.filter(at=>at.status==='graded'&&at.show_result===1&&at.percentage!==null&&Number.isFinite(Number(at.percentage)));
 const frozenPass=(at:Row)=>{try{const value=JSON.parse(at.snapshot_json||'{}').assessment?.pass_mark;return Number.isFinite(Number(value))&&value!==null?Number(value):60;}catch{return 60;}};
 const latest=[...new Map([...released].reverse().map(at=>[at.assessment_id+':'+at.student_id,at])).values()];
 const best=[...new Set(released.map(at=>at.assessment_id+':'+at.student_id))].map(key=>released.filter(at=>at.assessment_id+':'+at.student_id===key).sort((x,y)=>Number(y.percentage)-Number(x.percentage))[0]);
 const questionEvidence=latest.map(at=>({at,evidence:releasedQuestionEvidence(at,{show_result:at.show_result},responses.filter(r=>r.attempt_id===at.id))})).filter(x=>x.evidence!==null);
 let rows:InsightRow[]=[];
 if(kind==='assessments'){
  const groups=new Map<string,Row[]>();
  for(const p of pairs){const key=p.assessment_id+':'+p.campus_id+':'+p.class_id;if(!groups.has(key))groups.set(key,[]);groups.get(key)!.push(p);}
  rows=[...groups.values()].map(group=>{
   const p=group[0],learnerIds=new Set(group.map(x=>x.student_id)),ats=attempts.filter(at=>at.assessment_id===p.assessment_id&&learnerIds.has(at.student_id)),results=best.filter(at=>at.assessment_id===p.assessment_id&&learnerIds.has(at.student_id));
   const submitted=new Set(ats.filter(at=>['submitted','graded'].includes(at.status)).map(at=>at.student_id)).size;
   return {...names(p),assessment:p.assessment,assigned:learnerIds.size,submitted,attempts:ats.length,released:results.length,passed:results.filter(at=>Number(at.percentage)>=frozenPass(at)).length,average:average(results.map(at=>Number(at.percentage))),completion:percent(submitted,learnerIds.size)};
  });
 }else if(kind==='topics'||kind==='objectives'){
  const groups=new Map<string,{at:Row;label:string;learners:Set<string>;attempts:Set<string>;questions:number;earned:number;maximum:number}>();
  for(const {at,evidence} of questionEvidence)for(const answer of evidence!.answers){
   const objective=answer.objectiveId?objectives.find(o=>o.id===answer.objectiveId&&o.subject_id===at.subject_id):null;
   if(kind==='objectives'&&!objective)continue;
   const label=kind==='topics'?answer.topic:String(objective!.title),key=at.campus_id+':'+at.class_id+':'+at.subject_id+':'+(kind==='topics'?label.trim().toLocaleLowerCase():answer.objectiveId);
   if(!groups.has(key))groups.set(key,{at,label,learners:new Set(),attempts:new Set(),questions:0,earned:0,maximum:0});
   const g=groups.get(key)!;g.learners.add(at.student_id);g.attempts.add(at.id);g.questions++;g.earned+=answer.earned;g.maximum+=answer.maximum;
  }
  rows=[...groups.values()].map(g=>({...names(g.at),[kind==='topics'?'topic':'objective']:g.label,learners:g.learners.size,attempts:g.attempts.size,questions:g.questions,percentage:percent(g.earned,g.maximum),signal:g.earned/g.maximum*100<threshold?'Review practice evidence':'At or above review threshold'}));
 }else if(kind==='support'){
  const groups=new Map<string,Row[]>();
  for(const at of latest){const key=at.student_id+':'+at.class_id+':'+at.subject_id;if(!groups.has(key))groups.set(key,[]);groups.get(key)!.push(at);}
  rows=[...groups.values()].filter(g=>g.some(at=>Number(at.percentage)<frozenPass(at))).map(g=>({...names(g[0]),student:g[0].student,assessments:g.length,below:g.filter(at=>Number(at.percentage)<frozenPass(at)).length,average:average(g.map(at=>Number(at.percentage))),signal:'Teacher review of recent released evidence'}));
 }else{
  const pbase=q.cte+", pathway_pairs AS (SELECT DISTINCT e.*,x.id pathway_id,x.subject_id,x.policy_json,su.name subject FROM lms_mastery_pathways x JOIN eligible e ON e.campus_id=x.campus_id AND e.academic_year_id=x.academic_year_id AND e.class_id=x.class_id JOIN students st ON st.id=e.student_id AND st.organization_id=?1 JOIN subjects su ON su.id=x.subject_id AND su.organization_id=x.organization_id WHERE x.organization_id=?1 AND st.enrollment_status='active' AND x.retired_at IS NULL AND (?7='' OR x.subject_id=?7) AND "+teacher+")";
  const count=await db.prepare(pbase+" SELECT count(*) n FROM pathway_pairs").bind(...q.values).first<Row>();
  if(Number(count?.n)>500)throw new InsightLimit('Narrow the class or subject filter: mastery reports support 500 learner-pathway pairs per request.');
  const [pathRows,mappingRows,awardRows,certificateRows]=await Promise.all([
   db.prepare(pbase+" SELECT * FROM pathway_pairs ORDER BY class_name,subject,student").bind(...q.values).all<Row>(),
   db.prepare("SELECT m.*,x.published_version current_version,x.show_result FROM lms_mastery_pathway_assessments m JOIN lms_assessments x ON x.id=m.assessment_id AND x.organization_id=m.organization_id WHERE m.organization_id=?1").bind(a.organizationId).all<Row>(),
   db.prepare("SELECT pathway_id,student_id,badge_key,status FROM lms_badge_awards WHERE organization_id=?1").bind(a.organizationId).all<Row>(),
   db.prepare("SELECT pathway_id,student_id,reference,revoked_at FROM lms_certificates WHERE organization_id=?1").bind(a.organizationId).all<Row>()
  ]);
  rows=pathRows.results.map(p=>{
   const policy=JSON.parse(p.policy_json),mappings=mappingRows.results.filter(m=>m.pathway_id===p.pathway_id).sort((x,y)=>x.level-y.level);
   const evidence:MasteryEvidence[]=[];
   if(mappings.length!==5||mappings.some((m,i)=>m.level!==i+1))throw new Error('Incomplete mastery pathway.');
   for(const at of attempts.filter(at=>at.student_id===p.student_id)){
    const m=mappings.find(m=>m.assessment_id===at.assessment_id);if(!m||m.current_version!==m.published_version||at.voided)continue;
    const item=assessmentEvidence(at,{show_result:m.show_result},at.finalized_version===null?null:{attempt_id:at.id,attempt_version:at.finalized_version},responses.filter(r=>r.attempt_id===at.id),m.level);
    if(item)evidence.push(item);
   }
   const progress=evaluateMastery(policy,evidence,Date.now()),eligibility=badgeEligibility(progress),awards=awardRows.results.filter(b=>b.pathway_id===p.pathway_id&&b.student_id===p.student_id);
   const badges=eligibility.filter(b=>b.eligible&&awards.some(r=>r.badge_key===b.key&&r.status!=='revoked')).length;
   const ready=eligibility.filter(b=>b.eligible&&!awards.some(r=>r.badge_key===b.key)).length,certificate=certificateRows.results.find(c=>c.pathway_id===p.pathway_id&&c.student_id===p.student_id);
   return {student:p.student,...names(p),version:policy.version,levels:progress.filter(l=>l.completed).length,badges,ready_badges:ready,certificate:certificate?(certificate.revoked_at?'Revoked':badges===6?'Valid':'Evidence changed'):badges===6?'Ready for staff issuance':'Requirements pending',reference:certificate?.reference||null};
  });
 }
 rows.sort((x,y)=>[x.campus,x.class_name,x.subject,x.student,x.topic,x.objective,x.assessment].join('|').localeCompare([y.campus,y.class_name,y.subject,y.student,y.topic,y.objective,y.assessment].join('|')));
 const summary:InsightRow={report_rows:rows.length,assigned_pairs:pairs.length,attempts:attempts.length,released_attempts:released.length,question_evidence_attempts:questionEvidence.length,excluded_latest_question_attempts:latest.length-questionEvidence.length};
 if(kind==='mastery'||kind==='certificates'){summary.complete_pathways=rows.filter(r=>r.levels===5).length;summary.valid_certificates=rows.filter(r=>r.certificate==='Valid').length;summary.ready_to_issue=rows.filter(r=>r.certificate==='Ready for staff issuance').length;}
 if(kind==='topics'||kind==='objectives')summary.below_review_threshold=rows.filter(r=>r.signal==='Review practice evidence').length;
 return {rows,summary,generatedAt:new Date().toISOString(),definition:insightDefinitions[kind],threshold};
}
/** Draft handoff deliberately excludes names, ids, references and row text. Teacher edits teaching context in the existing AI editor. */
export function insightTeachingSeed(kind:InsightKind,summary:InsightRow):TeachingSeed{
 const allowed=['report_rows','assigned_pairs','attempts','released_attempts','question_evidence_attempts','excluded_latest_question_attempts','below_review_threshold','complete_pathways','valid_certificates','ready_to_issue'];
 const figures=allowed.filter(k=>typeof summary[k]==='number').map(k=>k.replaceAll('_',' ')+': '+summary[k]).join('\n');
 return {task:kind==='support'?'intervention':'feedback',topic:'Assessment evidence review',grade:'',subject:'',context:'Aggregate evidence summary ('+insightDefinitions[kind].title+'):\n'+figures+'\nPrepare a constructive teaching draft. These are descriptive aggregate counts, not a diagnosis or proof of individual mastery. Ask the teacher to add the learning topic and grade. Do not invent student results.'};
}
export function insightCsv(kind:InsightKind,rows:InsightRow[]){
 const cell=(v:unknown)=>{let s=String(v??'');if(/^[\s\u0000-\u001f]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
 const cols=Object.entries(insightDefinitions[kind].columns);
 return '\uFEFF'+[cols.map(([,label])=>cell(label)).join(','),...rows.map(r=>cols.map(([key])=>cell(r[key])).join(','))].join('\r\n');
}
export function insightHtml(kind:InsightKind,rows:InsightRow[],school:string,caption:string){
 const esc=(v:unknown)=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!)),cols=Object.entries(insightDefinitions[kind].columns),mentor=/mentor|منٹور/i.test(school);
 return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(insightDefinitions[kind].title)+'</title><style>@page{size:A4 portrait;margin:12mm}body{font:11px Arial,sans-serif;color:#173f45}header{display:flex;gap:15px;align-items:center}img{width:60px}table{border-collapse:collapse;width:100%;font-size:9px;table-layout:fixed}th,td{border:1px solid #aaa;padding:5px;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid}@media print{button{display:none}}</style><header>'+(mentor?'<img src="/tms-original-logo-transparent.png" alt="Original school logo">':'')+'<h1>'+esc(mentor?'دی منٹور سکول':school)+'</h1></header><h2>'+esc(insightDefinitions[kind].title)+'</h2><p>'+esc(caption)+'</p><p>'+esc(insightDefinitions[kind].note)+'</p><button onclick="window.print()">Print / Save as PDF</button><table><thead><tr>'+cols.map(([,label])=>'<th>'+esc(label)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+cols.map(([key])=>'<td>'+esc(r[key])+'</td>').join('')+'</tr>').join('')+'</tbody></table></html>';
}
