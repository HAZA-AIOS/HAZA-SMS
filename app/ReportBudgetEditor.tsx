"use client";
import {useEffect,useState} from "react";
import {useAppDialogs} from "./AppDialogs";

type Head={key:string;name:string;category:string;amount:number|null};
export default function ReportBudgetEditor({campusId,month,onSaved}:{campusId:string;month:string;onSaved:()=>void}){
  const dialogs=useAppDialogs();
  const [open,setOpen]=useState(false),[heads,setHeads]=useState<Head[]>([]),[key,setKey]=useState(""),[amount,setAmount]=useState("");
  const [message,setMessage]=useState(""),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
  useEffect(()=>{
    const c=new AbortController();setHeads([]);setKey("");setAmount("");setMessage("");
    if(open&&campusId&&month)fetch("/api/reports/budgets?"+new URLSearchParams({campusId,month}),{signal:c.signal,cache:"no-store"}).then(async r=>{
      const response=await r.json();if(!r.ok)throw Error(response.error||"Unable to read budgets.");if(!c.signal.aborted)setHeads(response.heads);
    }).catch(e=>{if(!c.signal.aborted)setMessage(e.message);});
    return ()=>c.abort();
  },[open,campusId,month,refresh]);
  const entry=heads.find(h=>h.key===key);
  async function save(clear:boolean){
    if(!entry||busy)return;
    if(clear&&!await dialogs.confirm("Clear the recorded budget for "+entry.name+" in "+month+"?",{title:"Clear monthly budget",confirmLabel:"Clear budget"}))return;
    setBusy(true);setMessage("");
    try{
      const r=await fetch("/api/reports/budgets",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:clear?"clear":"save",head:key,campusId,month,amount:Number(amount)})});
      const data=await r.json();if(!r.ok)throw Error(data.error||"Unable to save budget.");onSaved();setRefresh(r=>r+1);
    }catch(e){setMessage(e instanceof Error?e.message:"Unable to save budget.");}finally{setBusy(false);}
  }
  return <details className="report-budget" onToggle={e=>setOpen(e.currentTarget.open)}><summary>Monthly budgets</summary>
    {!campusId?<p>Select one campus to manage its budget.</p>:<form onSubmit={e=>{e.preventDefault();void save(false);}}>
      <label className="report-control">Budget account head<select value={key} disabled={busy} onChange={e=>{const k=e.target.value;setKey(k);const n=heads.find(h=>h.key===k)?.amount;setAmount(n==null?"":String(n));}}>
        <option value="">Select an account head</option>{heads.map(h=><option key={h.key} value={h.key}>{h.category} · {h.name}</option>)}</select></label>
      <label className="report-control">Budget amount for {month}<input type="number" min="0" step="0.01" required disabled={!entry||busy} value={amount} onChange={e=>setAmount(e.target.value)}/></label>
      <button type="submit" className="report-budget-button" disabled={busy||!entry||!amount}>Save budget</button>
      {entry?.amount!=null&&<button type="button" disabled={busy} onClick={()=>void save(true)}>Clear budget</button>}
    </form>}{message&&<p role="status">{message}</p>}</details>;
}
