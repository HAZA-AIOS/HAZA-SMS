"use client";
import {useEffect,useState,type FormEvent} from "react";
import type {SelfQualification,StaffPersonalProfile,StaffSchoolQualification} from "../lib/staff-personal-profile";
const endpoint="/api/account/staff-profile";
const input="rounded-xl border border-white/10 bg-[#090c20] px-3 py-2.5 text-white focus:border-violet-400";
type Data={profile:StaffPersonalProfile;staffName:string;schoolQualifications:StaffSchoolQualification[]};

export default function StaffPersonalProfileForm({onCancel,onPhoto}:{onCancel:()=>void;onPhoto:()=>void}){
 const [data,setData]=useState<Data|null>(null),[education,setEducation]=useState<SelfQualification[]>([]);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();
  fetch(endpoint,{cache:"no-store",signal:controller.signal}).then(async r=>{
    const next=await r.json();
    if(!r.ok || !next.profile)throw Error(next.error||"Could not load your staff profile.");
    setData(next);setEducation(next.profile.qualifications);
  }).catch(e=>{if(!controller.signal.aborted){setError(true);setMessage(e.message);}});
  return ()=>controller.abort();
 },[]);
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!data||busy)return;
  const fields=new FormData(e.currentTarget);
  const payload={...Object.fromEntries(fields),qualifications:education,revision:data.profile.revision};
  setBusy(true);setError(false);setMessage("");
  try{
   const response=await fetch(endpoint,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
   const next=await response.json();
   if(!response.ok || !next.profile)throw Error(next.error||"Could not save your staff profile.");
   setData({...data,profile:next.profile});setEducation(next.profile.qualifications);setMessage("Staff profile saved.");
  }catch(e){setError(true);setMessage(e instanceof Error?e.message:"Could not save your staff profile.");}
  finally{setBusy(false);}
 }
 function update(id:string,name:"title"|"institution"|"field"|"year",value:string){
   setEducation(current=>current.map(q=>q.id===id?{...q,[name]:value}:q));
 }
 return <div className="grid gap-4">
  {message && <p role={error?"alert":"status"}>{message}</p>}
  {!data&&!message&&<p role="status">Loading your staff profile…</p>}
  {data&&<form key={data.profile.revision||"initial"} className="grid gap-4" onSubmit={save}>
    <div className="flex flex-wrap items-center justify-between gap-2"><strong>{data.staffName}</strong><button type="button" onClick={onPhoto} disabled={busy}>Change profile picture</button></div>
    <fieldset disabled={busy} className="grid gap-3">
      <legend className="font-semibold">Contact and professional profile</legend>
      <label className="grid gap-1">Personal email<input className={input} name="email" type="email" defaultValue={data.profile.email} maxLength={254} /></label>
      <label className="grid gap-1">Personal phone<input className={input} name="phone" type="tel" defaultValue={data.profile.phone} maxLength={30} /></label>
      <label className="grid gap-1">WhatsApp number<input className={input} name="whatsapp" type="tel" defaultValue={data.profile.whatsapp} maxLength={30} /></label>
      <label className="grid gap-1">Short professional bio<textarea className={input} name="bio" defaultValue={data.profile.bio} rows={3} maxLength={600} /></label>
      <label className="grid gap-1">Skills or interests<input className={input} name="interests" defaultValue={data.profile.interests} maxLength={240} /></label>
      <small>Optional. These details don’t change your sign-in, school notification contacts, or HR record.</small>
    </fieldset>
    <fieldset disabled={busy} className="grid gap-3">
      <legend className="font-semibold">Self-reported qualifications</legend>
      <small>Add degrees, training or certifications here. Adding or removing an entry does not change school-held qualifications.</small>
      {education.map((q,i)=><section key={q.id} aria-label={"Qualification "+(i+1)} className="grid gap-2 rounded-xl border border-white/10 p-3">
        <label className="grid gap-1">Degree, training or certificate<input className={input} value={q.title} onChange={e=>update(q.id,"title",e.target.value)} required minLength={2} maxLength={120} /></label>
        <label className="grid gap-1">Institution<input className={input} value={q.institution} onChange={e=>update(q.id,"institution",e.target.value)} required minLength={2} maxLength={120} /></label>
        <label className="grid gap-1">Field of study<input className={input} value={q.field} onChange={e=>update(q.id,"field",e.target.value)} maxLength={120} /></label>
        <label className="grid gap-1">Completion year<input className={input} value={q.year} onChange={e=>update(q.id,"year",e.target.value)} inputMode="numeric" pattern="[0-9]{4}" maxLength={4} /></label>
        <button type="button" onClick={()=>setEducation(list=>list.filter(v=>v.id!==q.id))}>Remove qualification</button>
      </section>)}
      <button type="button" disabled={education.length>=20} onClick={()=>setEducation(list=>[...list,{id:crypto.randomUUID(),title:"",institution:"",field:"",year:""}])}>Add qualification</button>
    </fieldset>
    <section aria-label="School-held qualifications">
      <h3 className="font-semibold">School-held qualifications (read-only)</h3>
      {data.schoolQualifications.length?<ul>{data.schoolQualifications.map(q=><li key={q.id}>{[q.degree,q.institution,q.field_of_study,q.completed_on].filter(Boolean).join(" · ")}</li>)}</ul>:<p>No qualifications are listed in the school record.</p>}
    </section>
    <div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={onCancel}>Close</button><button className="primary" type="submit" disabled={busy}>{busy?"Saving…":"Save staff profile"}</button></div>
  </form>}
 </div>;
}
