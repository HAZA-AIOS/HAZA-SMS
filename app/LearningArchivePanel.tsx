'use client';
import SearchFirstList from "./SearchFirstList";
import {useEffect,useState} from 'react';
import {LEARNING_ARCHIVE_AREAS,archivedLearningRows,type ArchiveRow} from '../lib/learning-archive';
import './styles/learning-archive.css';
const text=(value:unknown)=>String(value??'');
export default function LearningArchivePanel(){
 const [area,setArea]=useState('objectives'),[rows,setRows]=useState<ArchiveRow[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 useEffect(()=>{let alive=true;const source=LEARNING_ARCHIVE_AREAS.find(x=>x.key===area)!;setLoading(true);setError('');setRows([]);
  void fetch(source.url,{cache:'no-store'}).then(async response=>{const body=await response.json();if(!response.ok)throw new Error(body.error||'Unable to load archived items.');if(alive)setRows(archivedLearningRows(body,source.groups));}).catch(e=>{if(alive)setError(e instanceof Error?e.message:'Unable to load archived items.');}).finally(()=>{if(alive)setLoading(false);});
  return()=>{alive=false;};
 },[area,revision]);
 const visible=rows;
 return <section className="lms-panel learning-archive-panel"><header><div><h2>Archived items</h2><p>Retained learning records appear here, separately from active work. History and existing results are preserved.</p></div><button type="button" disabled={loading} onClick={()=>setRevision(x=>x+1)}>Refresh</button></header><div className="learning-archive-body"><div className="learning-archive-filters"><label>Learning section<select value={area} onChange={e=>setArea(e.target.value)}>{LEARNING_ARCHIVE_AREAS.map(x=><option key={x.key} value={x.key}>{x.label}</option>)}</select></label></div><p>Permanently removed records are not recoverable here. Removed alignments remain in audit history.</p>{error?<p role="alert">{error}</p>:loading?<p role="status">Loading archived items…</p>:<><p role="status">{visible.length} archived item(s)</p><SearchFirstList browseOnFocus label="records"><div className="learning-archive-table"><table><thead><tr><th>Record</th><th>Type</th><th>Academic scope</th><th>Status</th></tr></thead><tbody>{visible.map(row=><tr key={text(row.archiveKey)}><td><strong>{text(row.title||row.name||row.skill_name||row.prompt)||'Untitled record'}</strong>{row.code?<small>{text(row.code)}</small>:null}</td><td>{text(row.archiveKind)}</td><td>{[row.student_name,row.campus_name,row.academic_year_name,row.grade_name,row.class_name,row.subject_name].filter(Boolean).map(text).join(' · ')||'School learning record'}</td><td>{text(row.status)}</td></tr>)}</tbody></table>{!visible.length&&<p className="learning-empty">No archived items match this view.</p>}</div></SearchFirstList></>}</div></section>;
}
