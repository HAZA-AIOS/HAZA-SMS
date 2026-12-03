"use client";
import {useEffect,useState} from "react";
import {useAppDialogs} from "./AppDialogs";
import {StudyAssignForm,StudyDialog,StudyUploadForm,type StudyOptions} from "./StudyForms";
import StudyWorkList from "./StudyWorkList";

type Role="manager"|"teacher"|"student"|"parent";
type Options=StudyOptions & {role:Role;canAssign:boolean;children?:{id:string;name:string}[]};
type Sheet={id:string;title:string;course:string;chapter:string;skill:string;grade:string;level:string;language:string;pages:number;has_key:number;audience:string;pilot:number;campus_id:string|null;grade_id:string|null};
type Popup={type:"preview"|"assign";sheet:Sheet}|{type:"upload"};
function fileUrl(sheet:Sheet,child:string,extra:Record<string,string>={}) {
  return "/api/study/file?"+new URLSearchParams({id:sheet.id,...(child?{childId:child}:{}),...extra});
}
export default function StudyPanel(){
  const [options,setOptions]=useState<Options|null>(null), [notice,setNotice]=useState(""),[attempt,setAttempt]=useState(0);
  useEffect(()=>{const c=new AbortController();setNotice("");
    (async()=>{const r=await fetch("/api/study?mode=options",{cache:"no-store",signal:c.signal});const b=await r.json();if(!r.ok)throw Error(b.error);if(!c.signal.aborted)setOptions(b);})()
      .catch(e=>{if(!c.signal.aborted)setNotice(e.message||"Study is unavailable.");});return()=>c.abort();
  },[attempt]);
  return options?<StudyLibrary options={options}/>:<section className="study-shell"><h1>Study</h1><p role="status">{notice||"Loading Study…"}</p>{notice&&<div className="study-actions"><button onClick={()=>setAttempt(attempt+1)}>Try again</button></div>}</section>;
}
function StudyLibrary({options:o}:{options:Options}) {
  const params=new URLSearchParams(window.location.search);
  const taskId=params.get("studyTask")||"";
  const [child,setChild]=useState(o.children?.find(c=>c.id===params.get("studyChild"))?.id||o.children?.[0]?.id||"");
  const [selectedTask,setSelectedTask]=useState(taskId);
  const [tab,setTab]=useState<"catalog"|"work">(o.role==="parent"||taskId?"work":"catalog");
  const teacher=o.role==="teacher"||o.role==="manager";
  return <section className="study-shell"><header className="phase-heading"><div><h1>Study</h1><p>{teacher?"Find course worksheets and follow your students’ assigned work.":o.role==="parent"?"View worksheets, hand-ins and released marks for your child.":"Practise a course skill or open work assigned by your teacher."}</p></div></header>
    {o.role==="parent"&&<div className="study-toolbar"><label>Enrolled child<select value={child} onChange={e=>{setChild(e.target.value);setSelectedTask("");}}>{o.children?.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label></div>}
    {o.role==="parent"&&!child?<p>No enrolled child has academic access on this account.</p>:<>
    <nav className="study-tabs" aria-label="Study sections"><button aria-pressed={tab==="catalog"} onClick={()=>setTab("catalog")}>Worksheet library</button><button aria-pressed={tab==="work"} onClick={()=>{setTab("work");setSelectedTask("");}}>{teacher?"Assigned work":o.role==="parent"?"Child’s work":"Assigned to me"}</button></nav>
    {tab==="catalog"?<Catalog key={child} child={child} options={o}/>:<StudyWorkList key={child} role={o.role} canManage={o.canAssign} childId={child} assignmentId={selectedTask||undefined}/>}</>}
  </section>;
}
function Catalog({options:o,child}:{options:Options;child:string}) {
  const teacher=o.role==="teacher"||o.role==="manager";
  const [q,setQ]=useState(""),[browse,setBrowse]=useState(false),[offset,setOffset]=useState(0),[rev,setRev]=useState(0);
  const [data,setData]=useState<{worksheets:Sheet[];hasMore:boolean}|null>(null),[message,setMessage]=useState(""),[failure,setFailure]=useState("");
  const [course,setCourse]=useState(""),[chapter,setChapter]=useState(""),[level,setLevel]=useState("");
  const [filters,setFilters]=useState<{courses:string[];chapters:string[];levels:string[]}>({courses:[],chapters:[],levels:[]});
  const [popup,setPopup]=useState<Popup|null>(null),[busy,setBusy]=useState(false),[pack,setPack]=useState<string[]>([]);
  const {confirm}=useAppDialogs();
  useEffect(()=>{if(!browse)return;const c=new AbortController();
    setFailure("");setData(null);const params=new URLSearchParams({mode:"catalog",q,course,chapter,level,offset:String(offset),childId:child});
    (async()=>{const r=await fetch("/api/study?"+params,{cache:"no-store",signal:c.signal});const b=await r.json();if(!r.ok)throw Error(b.error);if(!c.signal.aborted){setData(b);setFilters(b.filters);}})()
    .catch(e=>{if(!c.signal.aborted)setFailure(e.message||"The worksheet list could not be loaded.");});return()=>c.abort();
  },[browse,q,offset,child,rev,course,chapter,level]);
  async function save(path:string,init:RequestInit) {
    setBusy(true);
    try{const r=await fetch(path,init);const text=await r.text();let b:{error?:string}={};
      try{b=JSON.parse(text);}catch{throw Error(r.status===413?"The upload is too large. Choose files of up to 25 MB each.":"The server could not accept this upload. Please try again.");}
      if(!r.ok)throw Error(b.error||"Unable to save.");
      setMessage(path.endsWith("assign")?"Worksheet assigned. Open Assigned work to track each student.":"Worksheet added to the private library.");
      setPopup(null);setBrowse(true);setOffset(0);setRev(i=>i+1);
    }finally{setBusy(false);}
  }
  async function archive(s:Sheet){
    if(!await confirm("Remove “"+s.title+"” from browsing? Existing assignments keep their issued worksheet.",{title:"Archive worksheet",confirmLabel:"Archive worksheet"}))return;
    try{await save("/api/study?id="+encodeURIComponent(s.id),{method:"DELETE"});setPack(p=>p.filter(i=>i!==s.id));setMessage("Worksheet archived.");}catch(e){setMessage(e instanceof Error?e.message:"Archive failed.");}
  }
  async function downloadPack(){
    setBusy(true);setMessage("");
    try{const r=await fetch("/api/study/pack?"+new URLSearchParams(pack.map(id=>["id",id])));if(!r.ok)throw Error((await r.json()).error);
      const url=URL.createObjectURL(await r.blob());const a=document.createElement("a");a.href=url;a.download="worksheet-pack.zip";a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
    }catch(e){setMessage(e instanceof Error?e.message:"Download failed.");}finally{setBusy(false);}
  }
  return <><div className="study-toolbar"><label>Find worksheets<input type="search" value={q} placeholder="Search title, grade, subject, chapter or skill" onFocus={()=>setBrowse(true)} onClick={()=>setBrowse(true)} onChange={e=>{setQ(e.target.value);setOffset(0);setBrowse(true);}}/></label>
    {o.role==="manager"&&<button onClick={()=>setPopup({type:"upload"})}>Add worksheet</button>}{teacher&&pack.length>0&&<button disabled={busy} onClick={()=>void downloadPack()}>Download pack ({pack.length})</button>}</div>
    {browse&&filters.courses.length>0&&<div className="study-toolbar study-filters">
      <label>Subject<select value={course} onChange={e=>{setCourse(e.target.value);setChapter("");setLevel("");setOffset(0);}}><option value="">All subjects</option>{filters.courses.map(v=><option key={v}>{v}</option>)}</select></label>
      <label>Chapter<select value={chapter} onChange={e=>{setChapter(e.target.value);setLevel("");setOffset(0);}}><option value="">All chapters</option>{filters.chapters.map(v=><option key={v}>{v}</option>)}</select></label>
      <label>Practice level<select value={level} onChange={e=>{setLevel(e.target.value);setOffset(0);}}><option value="">All levels</option>{filters.levels.map(v=><option key={v}>{v}</option>)}</select></label>
    </div>}
    {message&&<p role="status" className="study-message">{message}</p>}
    {failure?<div className="study-actions"><p role="alert">{failure}</p><button onClick={()=>setRev(i=>i+1)}>Retry</button></div>:browse&&!data?<p role="status">Loading worksheets…</p>:null}
    {data&&<><div className="study-list">{!data.worksheets.length&&<p className="study-row">No worksheets match this search.</p>}{data.worksheets.map(s=><article className="study-row" key={s.id}><div><strong dir="auto">{s.title}</strong><small>{s.grade} · {s.course} · {s.chapter}</small><small>{s.level} · {s.language==="ur"?"Urdu":s.language==="en"?"English":s.language} · {s.pages} {s.pages===1?"page":"pages"}{s.audience==="teachers"?" · Teachers only":""}</small></div><div className="study-actions">
    <button title="Preview worksheet" aria-label={"Preview "+s.title} onClick={()=>setPopup({type:"preview",sheet:s})}>◉</button>
    <a title="Download worksheet" aria-label={"Download "+s.title} href={fileUrl(s,child)}>↓</a>
    {teacher&&!!s.has_key&&<a title="Download teacher answer key" aria-label={"Answer key for "+s.title} href={fileUrl(s,child,{key:"1"})}>⚿</a>}
    {teacher&&s.audience==="students"&&<>{o.canAssign&&<button title="Assign worksheet" aria-label={"Assign "+s.title} onClick={()=>setPopup({type:"assign",sheet:s})}>↗</button>}
    <button title={pack.includes(s.id)?"Remove from class pack":"Add to class pack"} aria-label={"Include "+s.title+" in class pack"} aria-pressed={pack.includes(s.id)} onClick={()=>setPack(prev=>prev.includes(s.id)?prev.filter(id=>id!==s.id):[...prev,s.id])}>{pack.includes(s.id)?"✓":"＋"}</button></>}
    {o.role==="manager"&&!s.pilot&&(s.campus_id||o.schoolWide)&&<button title="Archive worksheet" aria-label={"Archive "+s.title} onClick={()=>void archive(s)}>⌫</button>}</div></article>)}</div>
    {(offset>0||data.hasMore)&&<div className="study-pages"><button disabled={!offset} onClick={()=>setOffset(n=>n-25)}>Previous</button><span>Page {Math.floor(offset/25)+1}</span><button disabled={!data.hasMore} onClick={()=>setOffset(n=>n+25)}>Next</button></div>}</>}
    {popup&&<StudyDialog title={popup.type==="upload"?"Add worksheet":popup.type==="assign"?"Assign worksheet":popup.sheet.title} busy={busy} onClose={()=>setPopup(null)}>
    {popup.type==="upload"?<StudyUploadForm options={o} save={save} busy={busy}/>:popup.type==="assign"?<StudyAssignForm worksheet={popup.sheet} options={o} save={save} busy={busy}/>:<>
    <p>{popup.sheet.course} · {popup.sheet.chapter} · {popup.sheet.skill}</p><object className="study-preview" data={fileUrl(popup.sheet,child,{preview:"1"})} aria-label="Worksheet file preview"><p>Download the file to open it in its application.</p></object><div className="study-actions"><a href={fileUrl(popup.sheet,child)}>Download worksheet</a>{o.canAssign&&popup.sheet.audience==="students"&&<button onClick={()=>setPopup({type:"assign",sheet:popup.sheet})}>Assign worksheet</button>}</div></>}</StudyDialog>}</>;
}
