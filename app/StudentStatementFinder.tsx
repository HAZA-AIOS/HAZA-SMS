"use client";

import {useEffect, useState} from "react";
type Campus = {id:string; name:string};
type Student = {id:string; student:string; admission_number:string; status:string; campus_id:string; campus:string};

export default function StudentStatementFinder({campuses, allCampuses, campusId, onCampus}: {
  campuses:Campus[]; allCampuses:boolean; campusId:string; onCampus:(id:string)=>void;
}) {
  const [query,setQuery]=useState(""), [open,setOpen]=useState(false), [offset,setOffset]=useState(0);
  const [rows,setRows]=useState<Student[]>([]), [more,setMore]=useState(false), [busy,setBusy]=useState(false);
  const [error,setError]=useState(""), [retry,setRetry]=useState(0);
  useEffect(()=>{
    if (!open) return;
    const controller=new AbortController();
    setBusy(true);setError("");setRows([]);setMore(false);
    const params=new URLSearchParams({key:"fees.statement",campusId,q:query,offset:String(offset)});
    (async()=>{
      const response=await fetch("/api/reports?"+params,{cache:"no-store",signal:controller.signal});
      const body=await response.json();
      if (!response.ok) throw Error(body.error || "Student search failed.");
      if (!controller.signal.aborted) {setRows(body.students);setMore(body.hasMore);}
    })().catch(e=>{if(!controller.signal.aborted)setError(e.message || "Student search failed.");})
      .finally(()=>{if(!controller.signal.aborted)setBusy(false);});
    return ()=>controller.abort();
  },[open,query,campusId,offset,retry]);
  return <section className="statement-finder" aria-label="Student statement lookup">
    <div className="finder-filters"><label>Campus<select value={campusId} onChange={e=>{setOffset(0);onCampus(e.target.value);}}>
      {allCampuses && <option value="">All permitted campuses</option>}
      {campuses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label>Find a student<input type="search" placeholder="Name or admission number" value={query}
      onFocus={()=>setOpen(true)} onClick={()=>setOpen(true)} onChange={e=>{setOffset(0);setQuery(e.target.value);setOpen(true);}}/></label></div>
    {busy && <p role="status">Loading students…</p>}
    {error && <p role="alert">{error} <button onClick={()=>setRetry(x=>x+1)}>Retry</button></p>}
    {open && !busy && !error && (!rows.length ? <p>No matching students.</p> : <ul>{rows.map(s=><li key={s.campus_id+":"+s.id}>
      <div><strong dir="auto">{s.student}</strong><small>{s.admission_number} · {s.campus} · {s.status}</small></div>
      <a href={'/api/fees/students/'+encodeURIComponent(s.id)+'/statement?'+ new URLSearchParams({campusId:s.campus_id})} target="_blank" rel="noreferrer"
        aria-label={'Open statement for '+s.student+' at '+s.campus} title="Open printable student statement">🖨</a></li>)}</ul>)}
    {!busy && (more || offset>0) && <nav aria-label="Student search pages"><button disabled={offset===0} onClick={()=>setOffset(v=>v-25)}>Previous</button>
      <span>Page {offset/25+1}</span><button disabled={!more} onClick={()=>setOffset(v=>v+25)}>Next</button></nav>}
  </section>;
}
