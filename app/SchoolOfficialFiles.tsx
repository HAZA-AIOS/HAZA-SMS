"use client";
import {useRef, useState, type FormEvent} from "react";
import "./school-official-files.css";
import {useAppDialogs} from "./AppDialogs";
import {awardDefaults, isAwardAsset, isRestrictedOfficialAsset, officialAssetLabels} from "../lib/institution-profile";
import type {OfficialFile} from "../lib/official-document-files";

const groups = [
  {title:"Signatures and stamps", types:["administrator_signature","principal_signature","director_signature","accounts_signature","official_stamp","paid_stamp","vice_principal_signature","section_head_signature","exam_controller_signature"]},
  {title:"Logos and document artwork", types:["logo_primary","logo_secondary","report_header","report_background","student_handbook"]},
  {title:"Result card awards", types:Object.keys(awardDefaults)},
];

function FileSlot({type, initialFile, initialCaption, editable}:{type:string; initialFile?:OfficialFile; initialCaption:string; editable:boolean}) {
  const [current,setCurrent]=useState(initialFile);
  const [caption,setCaption]=useState(initialCaption), [savedCaption,setSavedCaption]=useState(initialCaption);
  const [file,setFile]=useState<File|null>(null), [busy,setBusy]=useState(false), [message,setMessage]=useState("");
  const dialogs=useAppDialogs();
  const picker=useRef<HTMLInputElement>(null);
  const award=isAwardAsset(type), handbook=type==="student_handbook", label=officialAssetLabels[type];
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy || (!file && (!award || caption===savedCaption)))return;
    if(file&&current&&!await dialogs.confirm("Use this file for future school documents?",{title:"Replace "+label.toLowerCase(),confirmLabel:"Replace file"}))return;
    setBusy(true);setMessage("");
    try {
      let response:Response;
      if(file){
        const data=new FormData();data.set("assetType",type);data.set("file",file);
        if(award)data.set("caption",caption);
        response=await fetch("/api/configuration/assets",{method:"POST",body:data});
      }else{
        response=await fetch("/api/configuration/assets",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({assetType:type,caption})});
      }
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||"Could not save this file.");
      if(result.asset)setCurrent(result.asset);
      if(award){setSavedCaption(caption.trim());setCaption(caption.trim());}
      setFile(null);if(picker.current)picker.current.value="";
      setMessage(file?"File saved.":"Caption saved.");
    }catch(cause){setMessage(cause instanceof Error?cause.message:"Could not save. Please try again.");}
    finally{setBusy(false);}
  }
  return <form className="school-file-slot" onSubmit={save} aria-label={label}>
    <div className="school-file-heading"><strong>{label}</strong>{current&&(editable||!isRestrictedOfficialAsset(type))&&<a href={`/api/assets/${current.id}?preview=1`} target="_blank" rel="noreferrer" aria-label={`View ${label.toLowerCase()}`}>{handbook?"Download":"View"}</a>}</div>
    <small>{current?.original_name || (type==="logo_primary"?"Current school branding":"No file uploaded")}</small>
    {type==="logo_primary"&&!current&&<img className="school-brand-preview" src="/api/configuration/branding?type=logo_primary" alt="Current school logo"/>}
    {award&&<label>Caption<input type="text" maxLength={100} value={caption} disabled={!editable||busy} onChange={e=>{setCaption(e.target.value);setMessage("");}}/></label>}
    {editable&&<div className="school-file-controls">
      <input ref={picker} type="file" aria-label={`Choose ${label.toLowerCase()} file`} accept={handbook?"application/pdf":"image/png,image/jpeg"} disabled={busy} onChange={e=>{setFile(e.target.files?.[0]??null);setMessage("");}}/>
      <button type="submit" disabled={busy||(!file&&(!award||caption===savedCaption))}>{busy?"Saving…":file?(current?"Replace":"Upload"):award&&caption!==savedCaption?"Save caption":"Upload"}</button>
    </div>}
    {message&&<p role="status">{message}</p>}
  </form>;
}

export default function SchoolOfficialFiles({assets,captions,editable}:{assets:OfficialFile[];captions:Record<string,string>;editable:boolean}) {
  return <section className="config-card school-official-files">
    <div className="card-title"><h2>Official document files</h2><p>School-wide files for use across campuses. Upload PNG or JPEG images up to 10 MB. Use a transparent PNG for signatures and stamps.</p></div>
    {groups.map(group=><section className="school-file-group" key={group.title}><h3>{group.title}</h3>
      <div className="school-file-grid">{group.types.map(type=><FileSlot key={type} type={type} initialFile={assets.find(a=>a.asset_type===type)} initialCaption={captions[type]??awardDefaults[type]??""} editable={editable}/>)}</div>
    </section>)}
  </section>;
}
