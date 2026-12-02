"use client";
import { useState, type FormEvent } from "react";
import type { StudentPersonalProfile } from "../lib/student-personal-profile";
import { isDashboardTheme, type DashboardTheme } from "../lib/dashboard-theme";
import { studentText } from "../lib/student-ui-language";

const inputClass="rounded-xl border border-white/10 bg-[#090c20] px-3 py-2.5 text-white outline-none focus:border-violet-400";
type Saved=StudentPersonalProfile & {theme:DashboardTheme};
export default function StudentPersonalProfileForm({profile,theme,onSaved,onCancel}:{
  profile:StudentPersonalProfile|null;theme:DashboardTheme;onSaved:(profile:Saved)=>void;onCancel:()=>void;
}){
  const language=profile?.appLanguage??"en", t=(s:string)=>studentText(language,s);
  const [busy,setBusy]=useState(false), [message,setMessage]=useState(""), [error,setError]=useState(false);
  if(!profile)return <p role="status">Student profile settings are not available for this account. Contact the school office.</p>;
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setBusy(true);setMessage("");setError(false);
    try{
      const response=await fetch("/api/account/student-profile",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.fromEntries(new FormData(event.currentTarget)))});
      const body=await response.json();
      if(!response.ok || !body.profile || !isDashboardTheme(body.profile.theme))throw Error(body.error||"Your changes were not saved.");
      onSaved(body.profile);setMessage("Profile settings saved.");
    }catch(e){setError(true);setMessage(e instanceof Error?e.message:"Your changes were not saved.");}
    finally{setBusy(false);}
  }
  return <form className="grid gap-4" onSubmit={save} lang={language} dir={language==="ur"?"rtl":"ltr"}>
    <label className="grid gap-1.5 text-sm font-medium">{t("Display name")}<input className={inputClass} dir="auto" name="displayName" defaultValue={profile.displayName} required minLength={2} maxLength={80} /></label>
    <label className="grid gap-1.5 text-sm font-medium">{t("App language")}<select className={inputClass} name="appLanguage" defaultValue={profile.appLanguage}><option value="en">English</option><option value="ur" lang="ur">اردو</option></select></label>
    <label className="grid gap-1.5 text-sm font-medium">{t("Dashboard theme")}<select className={inputClass} name="theme" defaultValue={theme}><option value="dark">{t("Dark")}</option><option value="original-mint">{t("Original Mint Light")}</option><option value="system">{t("Follow device")}</option></select></label>
    <label className="grid gap-1.5 text-sm font-medium">{t("Personal email")}<input className={inputClass} name="personalEmail" type="email" dir="ltr" autoComplete="email" maxLength={254} defaultValue={profile.personalEmail} /></label>
    <label className="grid gap-1.5 text-sm font-medium">{t("Personal phone")}<input className={inputClass} name="personalPhone" type="tel" dir="ltr" autoComplete="tel" maxLength={30} defaultValue={profile.personalPhone} /></label>
    <small>{t("Optional. These do not change your login or guardian contacts.")}</small>
    {message && <p role={error?"alert":"status"}>{t(message)}</p>}
    <div className="flex justify-end gap-2">
      <button type="button" disabled={busy} onClick={onCancel}>{t("Cancel")}</button>
      <button className="primary" type="submit" disabled={busy}>{t(busy?"Saving…":"Save settings")}</button>
    </div>
  </form>;
}
