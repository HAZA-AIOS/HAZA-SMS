'use client';
import {useAppDialogs} from './AppDialogs';
import {useState,type FormEvent} from 'react';

type Row=Record<string,any>;
type Data={mastery:Row[];assessments:Row[];attempts:Row[];subjects:Row[];students:Row[];objectives:Row[];classes:Row[];years:Row[];canManage:boolean;canReview:boolean;isStudent:boolean};
const defaults=[60,70,75,80,85];

export default function MasteryPanel({data,reload}:{data:Data;reload:()=>Promise<void>}){
 const dialogs=useAppDialogs();
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[student,setStudent]=useState(''),[inspection,setInspection]=useState<Row[]|null>(null);
 const mapped=new Set(data.mastery.flatMap(p=>p.mappings.map((m:Row)=>m.assessmentId)));
 const choices=data.assessments.filter(a=>a.status==='published'&&a.assessment_type==='level_challenge'&&a.published_version&&a.show_result&&a.assignment_mode==='class'&&!a.section_id&&a.selection_mode==='manual'&&!a.masteryLinked);
 async function create(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const f=new FormData(e.currentTarget);
  const assessmentIds=defaults.map((_,i)=>String(f.get(`assessment-${i}`)||''));
  const levels=defaults.map((_,i)=>({level:i+1,label:`Level ${i+1}`,requiredTopics:String(f.get(`topics-${i}`)||'').split('\n').map(s=>s.trim()).filter(Boolean),requiredObjectiveIds:f.getAll(`objectives-${i}`).map(String),minimumTopicPercent:Number(f.get(`threshold-${i}`)),minimumQuestionsPerTopic:Number(f.get(`questions-${i}`)),cooldownHours:Number(f.get(`cooldown-${i}`))}));
  setBusy(true);try{const r=await fetch('/api/learning/assessments',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'mastery_pathway',assessmentIds,replacesPathwayId:String(f.get('replacesPathwayId')||''),policy:{version:1,levels}})});const result=await r.json();if(!r.ok)throw Error(result.error);setMessage('Mastery pathway created.');setOpen(false);await reload();}catch(error){setMessage((error as Error).message)}finally{setBusy(false)}
 }
 async function finalize(at:Row){
  setBusy(true);try{const r=await fetch('/api/learning/assessments',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({action:'mastery_finalize',id:at.id,expectedVersion:at.state_version})});const result=await r.json();if(!r.ok)throw Error(result.error);setMessage('Result finalized for mastery.');setInspection(null);await reload();}catch(error){setMessage((error as Error).message)}finally{setBusy(false)}
 }
 async function voidEvidence(at:Row){
  const reason=await dialogs.prompt('Why should this result be permanently excluded from mastery?');if(reason===null)return;
  setBusy(true);try{const r=await fetch('/api/learning/assessments',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({action:'mastery_void',id:at.id,expectedVersion:at.state_version,reason})});const result=await r.json();if(!r.ok)throw Error(result.error);setMessage('Result excluded from mastery; progress has been recalculated.');setInspection(null);await reload();}catch(error){setMessage((error as Error).message)}finally{setBusy(false)}
 }
 async function inspect(){if(!student)return;setBusy(true);try{const r=await fetch(`/api/learning/assessments?masteryStudentId=${encodeURIComponent(student)}`,{cache:'no-store'}),result=await r.json();if(!r.ok)throw Error(result.error);setInspection(result.mastery);}catch(error){setMessage((error as Error).message)}finally{setBusy(false)}}
 const attempts=data.attempts.filter(at=>mapped.has(at.assessment_id)&&at.status==='graded');
 return <section className="learning-card" aria-label="Subject mastery">
  <h3>Subject mastery and level progression</h3>
  {message&&<p className="learning-message" role="status">{message}</p>}
  {data.isStudent&&data.mastery.length===0&&<p>No mastery pathway has been assigned to your class yet.</p>}
  {data.mastery.map(path=><article key={path.id}>
   <h4>{data.subjects.find(s=>s.id===path.subjectId)?.name||'Subject'} pathway · version {path.version}</h4>
   {path.levels.map((level:Row)=><div key={level.level}>
    <strong>{level.label}</strong>{data.isStudent&&<> — {level.completed?'Completed':level.unlocked?'Unlocked':'Locked'}{level.nextAttemptAt&&<span> · Retake after {new Date(level.nextAttemptAt).toLocaleString()}</span>}<ul>{level.topics.map((topic:Row)=><li key={topic.topic}>{topic.topic}: {topic.percent===null?'Awaiting evidence':`${topic.percent.toFixed(1)}%`} {topic.complete?'✓':''}</li>)}{level.objectives.map((objective:Row)=><li key={objective.objectiveId}>{path.objectiveNames[objective.objectiveId]||'Learning objective'}: {objective.percent===null?'Awaiting evidence':`${objective.percent.toFixed(1)}%`} {objective.complete?'✓':''}</li>)}</ul>{!level.completed&&level.reasons.map((reason:string)=><p key={reason}>{reason}</p>)}</>}
   </div>)}
  </article>)}
  {data.canManage&&data.mastery.length>0&&<><h4>Student progress</h4><label>Student <select value={student} onChange={e=>{setStudent(e.target.value);setInspection(null)}}><option value="">Select student</option>{data.students.map(s=><option key={`${s.id}-${s.class_id}`} value={s.id}>{s.name}</option>)}</select></label> <button type="button" disabled={!student||busy} onClick={()=>void inspect()}>Show progress</button>{inspection&&inspection.length===0&&<p>No pathway is available for this student in your teaching scope.</p>}{inspection?.map(path=><article key={path.id}><h4>{data.subjects.find(s=>s.id===path.subjectId)?.name||'Subject'}</h4>{path.levels.map((level:Row)=><p key={level.level}>{level.label}: {level.completed?'Completed':level.unlocked?'Unlocked':'Locked'} — {level.topics.map((topic:Row)=>`${topic.topic}: ${topic.percent===null?'awaiting evidence':`${topic.percent.toFixed(1)}%`}`).join(', ')}</p>)}</article>)}</>}
  {data.canReview&&attempts.length>0&&<><h4>Finalize marked results for mastery</h4><p>Results must be released and fully marked. Corrections require a new finalization.</p>{attempts.map(at=><p key={at.id}>{at.student_name} · {at.assessment_title} · {at.masteryVoided?'Excluded from mastery':<>{at.masteryFinalized?'Finalized':<button type="button" disabled={busy} onClick={()=>void finalize(at)}>Finalize for mastery</button>} <button type="button" disabled={busy} onClick={()=>void voidEvidence(at)}>Exclude result</button></>}</p>)}</>}
  {data.canManage&&<><button type="button" onClick={()=>setOpen(v=>!v)}>{open?'Close pathway setup':'+ Create mastery pathway'}</button>{open&&<form onSubmit={create} className="question-editor">
   <p>Select five different published challenges from the same campus, year, class and subject. They must use class assignment, manual questions, visible results and no prior attempts. Every question needs a topic. A replacement creates a new version with new assessments and starts fresh progress; earlier evidence remains in history. A pathway with active attempts cannot be replaced.</p><label>Replace an existing pathway (optional)<select name="replacesPathwayId" defaultValue=""><option value="">Create a new pathway</option>{data.mastery.map(path=><option key={path.id} value={path.id}>{data.subjects.find(s=>s.id===path.subjectId)?.name||'Subject'} · {data.classes.find(c=>c.id===path.classId)?.name||'Class'} · {data.years.find(y=>y.id===path.academicYearId)?.name||'Year'} · v{path.version}</option>)}</select></label>
   {defaults.map((threshold,i)=><fieldset key={i}><legend>Level {i+1}</legend><label>Assessment<select name={`assessment-${i}`} required defaultValue=""><option value="">Select assessment</option>{choices.map(x=><option key={x.id} value={x.id}>{x.title} · {x.subject_name} · {x.class_name}</option>)}</select></label><label>Required topics, one per line<textarea name={`topics-${i}`} required rows={2}/></label><label>Required learning objectives (optional; select multiple with Ctrl)<select name={`objectives-${i}`} multiple size={Math.min(4,Math.max(2,data.objectives.length))}>{data.objectives.map(o=><option key={o.id} value={o.id}>{o.title}</option>)}</select></label><div className="question-grid"><label>Minimum per-topic score (%)<input type="number" name={`threshold-${i}`} min="0" max="100" defaultValue={threshold} required/></label><label>Questions per topic or objective<input type="number" name={`questions-${i}`} min="1" max="100" defaultValue="1" required/></label><label>Retake wait (hours)<input type="number" name={`cooldown-${i}`} min="0" max="720" defaultValue="0" required/></label></div></fieldset>)}
   <button disabled={busy}>Create pathway</button>
  </form>}</>}
 </section>;
}
