"use client";
import {useEffect,useState,type FormEvent} from "react";
import type {ChildContact} from "../lib/parent-child-contact";

type Profile=ChildContact & {studentId:string; studentName:string};
export default function ParentChildContactForm({studentId}:{studentId:string}){
  const endpoint="/api/parent-workspace/child-contact?studentId="+encodeURIComponent(studentId);
  const [profile,setProfile]=useState<Profile|null>(null),[message,setMessage]=useState(""),
    [saving,setSaving]=useState(false),[error,setError]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    fetch(endpoint,{cache:"no-store",signal:controller.signal}).then(async r=>{
      const data=await r.json();
      if(!r.ok || data.contact?.studentId!==studentId)throw Error(data.error||"Child contact details could not load.");
      setProfile(data.contact);
    }).catch(e=>{if(!controller.signal.aborted){setError(true);setMessage(e.message);}});
    return ()=>controller.abort();
  },[endpoint,studentId]);
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!profile||saving)return;
    const fields=new FormData(e.currentTarget);
    const payload={phone:fields.get("phone"),email:fields.get("email"),homeAddress:fields.get("homeAddress"),revision:profile.revision};
    setSaving(true);setError(false);setMessage("");
    try{
      const r=await fetch(endpoint,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)}),body=await r.json();
      if(!r.ok || !body.contact)throw Error(body.error||"The contact details were not saved.");
      setProfile({...profile,...body.contact});setMessage("Child contact details saved.");
    }catch(e){setError(true);setMessage(e instanceof Error?e.message:"The contact details were not saved.");}
    finally{setSaving(false);}
  }
  return <article className="student-record-card">
    <h2>{profile?`${profile.studentName}’s contact details`:"Child contact details"}</h2>
    {message && <p role={error?"alert":"status"}>{message}</p>}
    {!profile && !message && <p role="status">Loading contact details…</p>}
    {profile && <form className="parent-leave-form" key={profile.revision || "initial"} onSubmit={save}>
      <p>These details are shared with the school office. They do not change school records, guardian contacts or anyone’s sign-in.</p>
      <label>Child’s mobile number<input name="phone" type="tel" autoComplete="off" defaultValue={profile.phone} maxLength={30} /></label>
      <label>Child’s email address<input name="email" type="email" autoComplete="off" defaultValue={profile.email} maxLength={254} /></label>
      <label>Child’s home address<textarea name="homeAddress" defaultValue={profile.homeAddress} rows={3} maxLength={600} /></label>
      <button type="submit" disabled={saving}>{saving?"Saving…":"Save contact details"}</button>
    </form>}
  </article>;
}
