"use client";

import {useEffect, useRef, useState} from "react";
import {csvCell} from "../lib/csv";
import {useAppDialogs} from "./AppDialogs";
import SearchFirstList from "./SearchFirstList";

type Campus = {id:string; name:string; code:string};
type Preview = {classes:{id:string;name:string}[]; eligible:number; personal:number};
type Credential = {name:string; username:string; password:string};
type Run = {key:string; tickets:{id:string;revision:string}[]; next:number};
const types = [{id:"student",name:"Students"},{id:"parent",name:"Parents"},{id:"teacher",name:"Teachers"}];

async function readResult<T>(response:Response):Promise<T> {
  const data=await response.json().catch(()=>null);
  if (!response.ok || !data) throw new Error(data?.error||"The request did not complete. Please try again.");
  return data as T;
}

export default function BulkFirstPasswords({campuses,schoolCode,onIssued}:{campuses:Campus[];schoolCode:string;onIssued:(names:string[])=>void}) {
  const dialogs=useAppDialogs();
  const [campus,setCampus]=useState(""),[schoolClass,setClass]=useState(""),[kind,setKind]=useState("student");
  const [preview,setPreview]=useState<Preview|null>(null),[revision,refresh]=useState(0);
  const [rows,setRows]=useState<Credential[]>([]),[skipped,setSkipped]=useState(0),[processed,setProcessed]=useState(0);
  const [total,setTotal]=useState<number|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const run=useRef<Run|null>(null),controller=useRef<AbortController|null>(null),locked=useRef(false);
  const url="/api/access/first-passwords?"+new URLSearchParams({campus,class:schoolClass,type:kind});
  const campusName=campuses.find(c=>c.id===campus)?.name||"", className=preview?.classes.find(c=>c.id===schoolClass)?.name||"All classes";
  const accountType=types.find(t=>t.id===kind)!.name;
  useEffect(()=>{
    const abort=new AbortController();
    setPreview(null);setError("");
    if (campus) fetch(url,{cache:"no-store",signal:abort.signal}).then(r=>readResult<Preview>(r)).then(data=>{
      if (!abort.signal.aborted) setPreview(data);
    }).catch(e=>{if (!abort.signal.aborted) setError(e.message);});
    return ()=>abort.abort();
  },[url,campus,revision]);
  useEffect(()=>()=>controller.current?.abort(),[]);

  async function generate() {
    if (locked.current) return;
    locked.current=true;setBusy(true);setError("");
    const abort=new AbortController();controller.current=abort;
    async function post<T>(body:unknown) {
      const response=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},cache:"no-store",signal:abort.signal,body:JSON.stringify(body)});
      return readResult<T>(response);
    }
    try {
      if (!run.current) {
        const snapshot=await post<Omit<Run,"next">>({action:"prepare"});
        if (!snapshot.tickets.length) { refresh(n=>n+1);return; }
        const confirmed=await dialogs.confirm(`Generate new first-time passwords for ${snapshot.tickets.length} ${accountType.toLowerCase()} in ${campusName} · ${className}? This replaces their current temporary passwords. Download the password list before leaving this page.`,{title:"Generate first-time passwords",confirmLabel:"Generate passwords"});
        if (!confirmed || abort.signal.aborted) return;
        run.current={...snapshot,next:0};setTotal(snapshot.tickets.length);
      }
      const current=run.current;
      while (current.next<current.tickets.length && !abort.signal.aborted) {
        const tickets=current.tickets.slice(current.next,current.next+12);
        const batch=await post<{credentials:Credential[];skipped:number}>({action:"issue",key:current.key,tickets});
        if (abort.signal.aborted) return;
        onIssued(batch.credentials.map(c=>c.username));
        setRows(prev=>[...prev,...batch.credentials]);setSkipped(n=>n+batch.skipped);
        current.next+=tickets.length;setProcessed(current.next);
      }
      if (!abort.signal.aborted) run.current=null;
    } catch(e) {
      if (!abort.signal.aborted) setError(e instanceof Error?e.message:"Password generation paused.");
    } finally {
      locked.current=false;
      if (!abort.signal.aborted) setBusy(false);
    }
  }
  function download() {
    const lines=[["School code","Name","Username","First-time password"],...rows.map(r=>[schoolCode,r.name,r.username,r.password])];
    const blob=new Blob(["\uFEFF"+lines.map(line=>line.map(csvCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
    const href=URL.createObjectURL(blob),link=document.createElement("a");
    link.href=href;link.download=`first-time-passwords-${campuses.find(c=>c.id===campus)?.code}-${kind}.csv`;link.click();
    setTimeout(()=>URL.revokeObjectURL(href),1000);
  }
  async function clear() {
    if (!await dialogs.confirm("Clear the password list from this page and start a new selection? Download any passwords you still need.",{confirmLabel:"Clear list"})) return;
    run.current=null;setRows([]);setTotal(null);setProcessed(0);setSkipped(0);refresh(n=>n+1);
  }
  const freeze=busy||total!==null;
  return <section className="access-card wide" aria-label="Bulk first-time passwords">
    <div className="card-title"><div><h2>First-time passwords</h2><p>Issue a unique temporary password to each selected account. Each person chooses a new password at first sign-in.</p></div></div>
    <div className="access-form">
      <label>Campus<select value={campus} disabled={freeze} onChange={e=>{setCampus(e.target.value);setClass("");}}><option value="">Select campus</option>{campuses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Class<select value={schoolClass} disabled={freeze||!preview} onChange={e=>setClass(e.target.value)}><option value="">All classes</option>{preview?.classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Account type<select value={kind} disabled={freeze||!campus} onChange={e=>setKind(e.target.value)}>{types.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      {preview&&total===null&&<p role="status"><strong>{preview.eligible}</strong> eligible · {preview.personal} already using a personal password</p>}
      {total===null&&<button type="button" disabled={busy||!preview?.eligible} onClick={generate}>{busy?"Preparing…":"Generate first-time passwords"}</button>}
    </div>
    {error&&<p role="alert">{error}</p>}
    {error&&!busy&&total===null&&campus&&<button type="button" onClick={()=>refresh(n=>n+1)}>Refresh selection</button>}
    {total!==null&&<div className="access-form">
      <p role="status">{processed===total?"Complete":busy?"Generating passwords":"Generation paused"} · {processed} of {total} processed · {rows.length} issued{skipped>0?` · ${skipped} skipped because the account or enrollment changed`:""}</p>
      {processed<total&&!busy&&<button type="button" onClick={generate}>Resume generation</button>}
      {rows.length>0&&<><p>Download this private list before leaving the page. Give each person only their own password.</p><button type="button" onClick={download}>Download {rows.length} passwords (CSV)</button></>}
      {!busy&&<button type="button" onClick={clear}>Clear list and start a new selection</button>}
    </div>}
    {rows.length>0&&<SearchFirstList label="issued passwords" browseOnFocus placeholder="Search name or username…"><table><thead><tr><th>Name</th><th>Username</th><th>First-time password</th></tr></thead><tbody>{rows.map(row=><tr key={row.username}><td>{row.name}</td><td>{row.username}</td><td><code>{row.password}</code></td></tr>)}</tbody></table></SearchFirstList>}
  </section>;
}
