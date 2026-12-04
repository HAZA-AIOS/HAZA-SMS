"use client";
import {useEffect,useState} from "react";
import {StudyDialog} from "./StudyForms";
import {useAppDialogs} from "./AppDialogs";
import type {TemplateDesign} from "../lib/document-template-design";
type Template={id:string;config:TemplateDesign;campus_id:string|null};
export default function FinancialDocumentGenerator({template,campusId,campuses,canManage,onClose}:{template:Template;campusId:string;campuses:{id:string;name:string}[];canManage:boolean;onClose:()=>void}){
  const [campus,setCampus]=useState(template.campus_id||campusId||campuses[0]?.id||""),[q,setQ]=useState(""),[browse,setBrowse]=useState(false),[offset,setOffset]=useState(0);
  const [records,setRecords]=useState<{id:string;number:string;name:string;period:string}[]>([]),[more,setMore]=useState(false),[message,setMessage]=useState(""),[html,setHtml]=useState(""),[busy,setBusy]=useState(false);
  const dialogs=useAppDialogs(),kind=template.config.documentKind!;
  const link=(id:string)=>(kind==="fee_voucher"?"/api/fees/vouchers/":"/api/payroll/payslips/")+encodeURIComponent(id)+"?"+new URLSearchParams({templateId:template.id});
  useEffect(()=>{
    setRecords([]);if(!browse||!campus)return;const c=new AbortController();
    fetch("/api/templates/financial?"+new URLSearchParams({kind,campusId:campus,q,offset:String(offset)}),{signal:c.signal,cache:"no-store"}).then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error||"Unable to find financial records.");setRecords(b.records);setMore(b.hasMore);}).catch(e=>{if(!c.signal.aborted)setMessage(e.message);});return()=>c.abort();
  },[kind,campus,q,browse,offset]);
  async function preview(id:string){setBusy(true);setMessage("");setHtml("");try{const r=await fetch(link(id),{cache:"no-store"});if(!r.ok)throw Error("This financial document could not be opened.");setHtml(await r.text());}catch(e){setMessage((e as Error).message);}finally{setBusy(false);}}
  async function makeDefault(){if(!await dialogs.confirm("Use this design for future "+(kind==="fee_voucher"?"fee voucher":"payslip")+" prints in the selected campus?",{title:"Set financial print default",confirmLabel:"Use this design"}))return;
    setBusy(true);try{const r=await fetch("/api/templates/financial",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({kind,campusId:campus,templateId:template.id})});const b=await r.json();if(!r.ok)throw Error(b.error||"Unable to save default.");setMessage("Print default saved for this campus.");}catch(e){setMessage((e as Error).message);}finally{setBusy(false);}}
  return <StudyDialog title={"Print · "+template.config.title} busy={busy} onClose={onClose}><div className="template-form-grid">
    <label>Campus<select value={campus} disabled={!!template.campus_id} onChange={e=>{setCampus(e.target.value);setOffset(0);setHtml("");}}>{campuses.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></label>
    <label>Find {kind==="fee_voucher"?"fee vouchers":"payslips"}<input type="search" value={q} placeholder="Name, number or payroll period" onFocus={()=>setBrowse(true)} onChange={e=>{setQ(e.target.value);setBrowse(true);setOffset(0);}}/></label></div>
    <p>The starter is available to every school and campus. School and campus copies use their own branding, photos and recorded amounts. Printing does not post a payment or change payroll.</p>
    {canManage&&<button type="button" disabled={busy||!campus} onClick={()=>void makeDefault()}>Use as campus print default</button>}
    {message&&<p role="status">{message}</p>}{busy&&<p role="status">Preparing document…</p>}
    {browse&&<><div className="template-grid">{records.map(r=><article className="template-card" key={r.id}><h3>{r.name}</h3><p>{r.number} · {r.period}</p><div className="template-actions"><button type="button" title="Preview document" aria-label={"Preview "+r.name} disabled={busy} onClick={()=>void preview(r.id)}>👁</button><a href={link(r.id)} title="Open or print document" aria-label={"Print "+r.name} target="_blank" rel="noreferrer">▤</a></div></article>)}</div>{!records.length&&<p>No matching financial records.</p>}<nav className="template-pages"><button disabled={!offset||busy} onClick={()=>setOffset(v=>Math.max(0,v-25))}>Previous</button><button disabled={!more||busy} onClick={()=>setOffset(v=>v+25)}>Next</button></nav></>}
    {html&&<iframe title="Financial document preview" className="template-document-preview" srcDoc={html} sandbox="allow-scripts allow-same-origin allow-modals" style={{width:"100%",height:"80vh",background:"#eee",border:"1px solid #64748b",marginTop:"1rem"}}/>}
  </StudyDialog>;
}
