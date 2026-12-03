"use client";

import {useEffect, useState} from "react";
type Campus = {id:string; name:string};
type Person = {id:string; name:string; number:string; status:string; campus_id:string; campus:string};

export default function StudentStatementFinder({campuses, allCampuses, campusId, onCampus,employee=false,canPrint=true}: {
  employee?:boolean;canPrint?:boolean;campuses:Campus[]; allCampuses:boolean; campusId:string; onCampus:(id:string)=>void;
}) {
  const [header,setHeader]=useState("logo"),[orientation,setOrientation]=useState("portrait");
  const [query,setQuery]=useState(""), [open,setOpen]=useState(false), [offset,setOffset]=useState(0);
  const [rows,setRows]=useState<Person[]>([]), [more,setMore]=useState(false), [busy,setBusy]=useState(false);
  const [error,setError]=useState(""), [retry,setRetry]=useState(0);
  useEffect(()=>{
    if (!open) return;
    const controller=new AbortController();
    setBusy(true);setError("");setRows([]);setMore(false);
    const params=new URLSearchParams({key:employee?"staff.profile":"fees.statement",campusId,q:query,offset:String(offset)});
    (async()=>{
      const response=await fetch("/api/reports?"+params,{cache:"no-store",signal:controller.signal});
      const body=await response.json();
      if (!response.ok) throw Error(body.error || "Search failed.");
      if (!controller.signal.aborted) {setRows(employee?body.people:body.students.map((s:{student:string;admission_number:string})=>({...s,name:s.student,number:s.admission_number})));setMore(body.hasMore);}
    })().catch(e=>{if(!controller.signal.aborted)setError(e.message || "Search failed.");})
      .finally(()=>{if(!controller.signal.aborted)setBusy(false);});
    return ()=>controller.abort();
  },[open,query,campusId,offset,retry,employee]);
  return <section className="statement-finder" aria-label={employee?"Employee report lookup":"Student statement lookup"}>
    <div className="finder-filters"><label>Campus<select value={campusId} onChange={e=>{setOffset(0);onCampus(e.target.value);}}>
      {allCampuses && <option value="">All permitted campuses</option>}
      {campuses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label>{employee?"Find an employee":"Find a student"}<input type="search" placeholder={employee?"Name or employee number":"Name or admission number"} value={query}
      onFocus={()=>setOpen(true)} onClick={()=>setOpen(true)} onChange={e=>{setOffset(0);setQuery(e.target.value);setOpen(true);}}/></label>
    <label>Print header<select value={header} onChange={e=>setHeader(e.target.value)}><option value="logo">With school logo</option><option value="plain">Without logo</option></select></label>
    {!employee&&<label>Page orientation<select value={orientation} onChange={e=>setOrientation(e.target.value)}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>}</div>
    {busy && <p role="status">Loading…</p>}
    {error && <p role="alert">{error} <button onClick={()=>setRetry(x=>x+1)}>Retry</button></p>}
    {open && !busy && !error && (!rows.length ? <p>No matches.</p> : <ul>{rows.map(s=><li key={s.campus_id+":"+s.id}>
      <div><strong dir="auto">{s.name}</strong><small>{s.number} · {s.campus} · {s.status}</small></div>
      {(!employee||canPrint)&&<a href={employee?"/api/reports?"+new URLSearchParams({key:"staff.profile",format:"print",employeeId:s.id,campusId:s.campus_id,header}):
        '/api/fees/students/'+encodeURIComponent(s.id)+'/statement?'+new URLSearchParams({campusId:s.campus_id,header,orientation})} target="_blank" rel="noreferrer"
        aria-label={'Open report for '+s.name+' at '+s.campus} title="Open printable report">🖨</a>}</li>)}</ul>)}
    {!busy && (more || offset>0) && <nav aria-label="Student search pages"><button disabled={offset===0} onClick={()=>setOffset(v=>v-25)}>Previous</button>
      <span>Page {offset/25+1}</span><button disabled={!more} onClick={()=>setOffset(v=>v+25)}>Next</button></nav>}
  </section>;
}
