"use client";
import {useState} from "react";
import {useAppDialogs} from "./AppDialogs";
type Row={campus:string;className:string;planId:string|null;additions:number;rates:{name:string;amount:number;frequency:string}[]};
type Preview={year:string;token?:string;rows:Row[];error?:string;created?:number;completed?:number;verified?:boolean};
export default function StandardFeeStructures({onSaved}:{onSaved:()=>void}){
  const [data,setData]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const dialogs=useAppDialogs();
  const load=async(apply=false)=>{
    if(apply&&(!data?.token||!await dialogs.confirm("Apply PKR 2,000 monthly, PKR 5,000 annual and PKR 2,000 admission to the 2026–27 fee plans for Main and Hadi Campus? No student assignments, vouchers or payments will be changed.",{title:"Apply standard class fees",confirmLabel:"Apply to both campuses"})))return;
    setBusy(true);setMessage("");
    try{
      const r=await fetch("/api/fees/standard-structures",apply?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:data?.token})}:{cache:"no-store"});
      const j=await r.json() as Preview;
      if(!r.ok)throw new Error(j.error||"The fee structure request was unsuccessful.");
      setData(j);
      if(apply){setMessage(j.verified?`Created ${j.created} and completed ${j.completed} plans. Verified all ${j.rows.length} class plans.`:"Saved; refresh the comparison to verify the result.");onSaved();}
    }catch(error){setMessage(error instanceof Error?error.message:"Fee structure request failed.");}
    finally{setBusy(false);}
  };
  return <section className="finance-form" aria-label="Standard class fees">
    <div><h3>Standard 2026–27 fees for both campuses</h3><p>PKR 2,000 monthly · PKR 5,000 annual · PKR 2,000 admission. This updates fee structures only.</p></div>
    <button type="button" disabled={busy} onClick={()=>void load()}>Preview standard class fees</button>
    {message&&<p role="status">{message}</p>}
    {data?.rows&&<div><h4>{data.year}</h4><ol>{data.rows.map(row=><li key={row.campus+row.className}>{row.campus} · {row.className}: {!row.planId?"Create plan":row.additions?`Add ${row.additions} missing rates`:"All rates match"}</li>)}</ol>
      {data.token&&data.rows.some(row=>!row.planId||row.additions>0)&&<button type="button" disabled={busy} onClick={()=>void load(true)}>Apply standard class fees</button>}
    </div>}
  </section>;
}
