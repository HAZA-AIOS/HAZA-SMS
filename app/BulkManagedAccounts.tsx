"use client";
import {useState} from "react";
import {useAppDialogs} from "./AppDialogs";
type Row={campus:string;kind:"student"|"parent"|"staff";eligible:number;existing:number;pending:number;held:number;created:number};
type Starter = {username:string;password:string};
type Plan={familyStarters?:Starter[];year:string;token:string;remaining:number;runId:string;rows:Row[];sharedParents:number;exceptions:{campus:string;kind:string;reference?:string;reason:string}[];error?:string};
const labels={student:"Students",parent:"Parents / guardians",staff:"Staff"};
export default function BulkManagedAccounts(){
 const dialogs=useAppDialogs(),[plan,setPlan]=useState<Plan|null>(null),[runId,setRunId]=useState(""),[exclude,setExclude]=useState(""),[reportOnly,setReportOnly]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [starters,setStarters] = useState<Starter[]>([]);
 const exclusionList=exclude.split(/[\n,\s]+/).filter(Boolean);
 async function getReviewed(id=runId){
  const search=new URLSearchParams();
  for(const entry of exclusionList)search.append("exclude",entry);
  if(id)search.set("runId",id);
  const r=await fetch("/api/access/bulk-managed?"+search,{cache:"no-store"}),j=await r.json() as Plan;
  if(!r.ok)throw new Error(j.error||"Could not review the active roster.");
  return j;
 }
 async function preview(){
  setBusy(true);setError("");
  try{setPlan(await getReviewed(reportOnly.trim()||runId));}
  catch(e){setError(e instanceof Error?e.message:"Preview failed.");}
  finally{setBusy(false);}
 }
 async function apply(){
  if(!plan?.remaining||!await dialogs.confirm(`Create ${plan.remaining} missing accounts from the reviewed current roster? Existing logins stay unchanged. No invitations will be sent. Administrators can issue individual temporary passwords through the account reset action.`,{title:"Create active accounts",confirmLabel:"Create missing accounts"}))return;
  const id=runId||plan.runId||crypto.randomUUID();
  setRunId(id);setBusy(true);setError("");
  let current=plan;
  try{
   for(let n=0;n<65&&current.remaining;n++){
    const r=await fetch("/api/access/bulk-managed",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:current.token,runId:id,exclude:exclusionList})}),j=await r.json() as Plan;
    if(!r.ok)throw new Error(j.error||"Account creation paused.");
    if(j.remaining>=current.remaining)throw new Error("No progress was confirmed. Refresh the roster before resuming.");
    if (j.familyStarters?.length) setStarters(previous=>[...previous,...(j.familyStarters||[])]);
    current=j;setPlan(current);
   }
   setPlan(await getReviewed(id));
  }catch(e){setError(e instanceof Error?e.message:"Account creation paused.");try{setPlan(await getReviewed(id));}catch{}}
  finally{setBusy(false);}
 }
 return <section className="access-card wide" aria-label="Bulk active account setup">
  <div className="card-title"><div><h2>Bulk active accounts</h2><p>Preview missing student, guardian and staff logins for the selected campus scope. Only active current-year students, eligible linked guardians and active staff are considered.</p></div></div>
  <div className="access-form">
   <label>Staff roster exceptions (optional)<input aria-label="Staff roster exceptions" value={exclude} disabled={busy} onChange={e=>{setExclude(e.target.value);setPlan(null);}} placeholder="Employee references, separated by commas"/></label>
   <label>Run reference (optional)<input aria-label="Run reference" value={reportOnly} disabled={busy} onChange={e=>{setReportOnly(e.target.value);setPlan(null);}} placeholder="Use a previous run reference to recover verified counts"/></label>
   <button type="button" disabled={busy} onClick={()=>void preview()}>Preview active roster</button>
  </div>
  {busy&&<p role="status">Checking or saving the roster. Keep this page open.</p>}
  {error&&<p role="alert">{error}</p>}
  {starters.length>0&&<section aria-label="New family credentials"><h3>New family logins</h3>
    <p>Share each first-time password with its family. These passwords are shown only during this setup.</p>
    <table><thead><tr><th>Family username</th><th>First-time password</th></tr></thead>
    <tbody>{starters.map(item=><tr key={item.username}><td>{item.username}</td><td><code>{item.password}</code></td></tr>)}</tbody></table>
    <button type="button" onClick={()=>setStarters([])}>Dismiss passwords</button></section>}
  {runId&&<p>Run reference: <code>{runId}</code></p>}
  {plan&&<>
    <h3>{plan.year} account report</h3>
    <table><thead><tr><th>Campus</th><th>Account type</th><th>Eligible</th><th>Already existed</th><th>New accounts verified</th><th>Remaining</th><th>Held</th></tr></thead>
    <tbody>{plan.rows.map(r=><tr key={r.campus+r.kind}><td>{r.campus}</td><td>{labels[r.kind]}</td><td>{r.eligible}</td><td>{r.existing}</td><td>{r.created}</td><td>{r.pending}</td><td>{r.held}</td></tr>)}</tbody></table>
    {!!plan.sharedParents&&<p>{plan.sharedParents} shared guardian login(s) counted once while linked to both campuses.</p>}
    {!!plan.exceptions.length&&<details><summary>{plan.exceptions.length} held record(s)</summary><ul>{plan.exceptions.map((x,i)=><li key={i}>{x.campus} · {labels[x.kind as keyof typeof labels]}{x.reference?` · ${x.reference}`:""} · {x.reason}</li>)}</ul></details>}
    {plan.remaining>0?<button type="button" disabled={busy} onClick={()=>void apply()}>{runId?"Resume creating accounts":"Create missing accounts"}</button>:<p role="status">No eligible missing accounts remain in this roster.</p>}
  </>}
 </section>;
}
