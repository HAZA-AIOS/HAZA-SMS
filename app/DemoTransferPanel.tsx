"use client";
import {useState} from "react";
import {useAppDialogs} from "./AppDialogs";
import {demoGroups,type DemoGroup} from "../lib/demo-school";
type Row={group:DemoGroup;counts:Record<string,number>;blockers:string[];needsBackup:boolean;moved?:boolean;error?:string};
const label=(group:DemoGroup)=>group==="learning"?"Learning trial":"Grade "+group.at(-1);
export default function DemoTransferPanel(){
  const [rows,setRows]=useState<Row[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const [campuses,setCampuses]=useState<{campus:string;students:number;staff:number;assessments:number;other_samples:number;other_staff:number;other_classes:number}[]>([]);
  const dialogs=useAppDialogs();
  async function run(action:"preview"|"move"){
    if(action==="move"&&!await dialogs.confirm("Move the verified fictional datasets into HAZA Demo School? Any group with linked school records will stay in place."))return;
    setBusy(true);setMessage("");setRows([]);
    try{for(const group of demoGroups){
      try { const response=await fetch("/api/demo/transfer",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({group,action})});
      const r=await response.json();if(!response.ok&&!r.counts)throw Error(r.error||"Unable to check this dataset.");
      setRows(v=>[...v,r]);
      } catch(error){setRows(v=>[...v,{group,counts:{},blockers:[],needsBackup:false,error:error instanceof Error?error.message:"Unable to check this dataset."}]);}
    }
    const summary=await fetch("/api/demo/transfer",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"reconcile"})});
    if(!summary.ok)throw Error("Campus verification is unavailable.");
    setCampuses((await summary.json()).campuses);
    }catch(e){setMessage(e instanceof Error?e.message:"Unable to complete the request.");}finally{setBusy(false);}
  }
  return <section className="lms-panel"><h3>Move existing sample records</h3><button type="button" disabled={busy} onClick={()=>run("preview")}>Check demo records</button>{" "}
    {rows.length===demoGroups.length&&rows.some(r=>r.counts.students>0&&!r.needsBackup&&!r.blockers.length)&&<button type="button" disabled={busy} onClick={()=>run("move")}>Move verified demo records</button>}
    {busy&&<p role="status">Checking the school datasets…</p>}{message&&<p role="alert">{message}</p>}
    <ul>{rows.map(r=><li key={r.group}>{label(r.group)} · {r.counts.students||0} students · {r.counts.staff||0} staff · {r.counts.lms_assessments||0} assessments{r.moved?" · Moved":""}
    {r.needsBackup?" · Current backup required":""}{r.blockers.length?" · Linked records: "+r.blockers.join(", "):""}{r.error?" · "+r.error:""}</li>)}</ul>
    {!!campuses.length&&<><h4>Campus reconciliation</h4><ul>{campuses.map(c=><li key={c.campus}>{c.campus} · {c.students} generated students · {c.staff} generated staff · {c.assessments} generated assessments · {c.other_samples+c.other_staff+c.other_classes} additional sample markers</li>)}</ul></>}
  </section>;
}
