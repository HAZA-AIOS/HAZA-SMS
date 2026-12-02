"use client";
import {useCallback,useEffect,useRef,useState,type FormEvent} from "react";
type Contact={id:string;subject_type:string;name:string;phone:string;consent_status:string};
type Template={name:string;language:string;preview:string};
type Connection={id:string;business_account_id:string;phone_number_id:string;display_phone_number:string;verified_name?:string;status:string;webhook_configured:number};
type Data={campusId:string;campusName:string;canManage:boolean;canSend:boolean;credentialStorageReady:boolean;connection:Connection|null;contacts:Contact[];messages:{request_id:string;subject_type:string;subject_id:string;template_name:string;status:string;created_at:number}[]};
const endpoint="/api/communications/whatsapp/campus";
const contactKey=(c:Contact)=>c.subject_type+":"+c.id;
export default function CampusWhatsAppPanel(){
 const [data,setData]=useState<Data|null>(null),[templates,setTemplates]=useState<Template[]>([]),[template,setTemplate]=useState(""),[recipient,setRecipient]=useState(""),[message,setMessage]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[attempted,setAttempted]=useState(false);
 const attempt=useRef("");
 const load=useCallback(async()=>{const r=await fetch(endpoint,{cache:"no-store"}),body=await r.json();if(!r.ok)throw new Error(body.error||"Campus WhatsApp could not be loaded.");setData(body as Data);},[]);
 useEffect(()=>{load().catch((e:Error)=>setError(e.message));},[load]);
 async function act(action:string,payload:Record<string,unknown>={}){
  if(!data||busy)return false;
  setBusy(true);setError("");setMessage("");
  try{
   const r=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...payload,action,expectedCampusId:data.campusId})}),body=await r.json();
   if(!r.ok){if(action==="send_template")await load();throw new Error(body.error||"Campus WhatsApp action failed.");}
   if(action==="list_templates"){setTemplates(body.templates);setTemplate("");setMessage(body.templates.length?"Approved templates loaded.":"No approved ready-to-send utility templates were found.");}
   else {setMessage(body.message||"Saved.");await load();}
   return true;
  }catch(e){setError(e instanceof Error?e.message:"Campus WhatsApp action failed.");return false;}finally{setBusy(false);}
 }
 const values=(e:FormEvent<HTMLFormElement>)=>Object.fromEntries(new FormData(e.currentTarget));
 if(!data)return <p role="status">{error||"Loading this campus’s WhatsApp settings…"}</p>;
 const c=data.connection,saved=c?.status==="connected";
 const contact=data.contacts.find(p=>contactKey(p)===recipient),preview=templates.find(t=>t.name+":"+t.language===template);
 return <section className="whatsapp-shell">
 <header className="whatsapp-heading"><div><span>{data.campusName}</span><h2>Campus WhatsApp</h2><p>Use this campus’s own Meta sender and opted-in recipients. No other campus’s connection is used.</p></div><b>{saved?"Sender verified":c?"Verification required":"Not configured"}</b></header>
 {(message||error)&&<p className={`whatsapp-message ${error?"error":"success"}`} role={error?"alert":"status"}>{error||message}</p>}
 <div className="whatsapp-grid">
 {data.canManage&&<form className="whatsapp-card whatsapp-form" key={c?.id||"new"} onSubmit={async e=>{
  e.preventDefault();const form=e.currentTarget;const ok=await act("save_connection",values(e));if(ok){setTemplates([]);setTemplate("");}
  for(const name of ["accessToken","appSecret","verifyToken"]){const field=form.elements.namedItem(name) as HTMLInputElement|null;if(field)field.value="";}
 }}>
  <header><h3>Meta sender settings</h3><p>Use the credentials from this campus’s WhatsApp Business account. Saved secrets cannot be displayed. Re-enter secrets when replacing the sender.</p></header>
  <label>WhatsApp Business Account ID<input name="businessAccountId" defaultValue={c?.business_account_id||""} inputMode="numeric" required/></label>
  <label>Phone Number ID<input name="phoneNumberId" defaultValue={c?.phone_number_id||""} inputMode="numeric" required/></label>
  <label>Business phone with country code<input name="displayPhoneNumber" defaultValue={c?.display_phone_number||""} type="tel" required/></label>
  <label>Meta access token<input name="accessToken" type="password" autoComplete="off" required/></label>
  <details><summary>Optional: delivery status webhook</summary>
   <label>Meta app secret<input name="appSecret" type="password" autoComplete="off"/></label>
   <label>Webhook verification token<input name="verifyToken" type="password" autoComplete="off" minLength={20} pattern="[A-Za-z0-9_.~-]{20,128}"/></label>
   <p>Enter both values. In Meta, use the callback shown after saving. Save them again when rotating the access token to keep delivery status updates.</p>
  </details>
  {!data.credentialStorageReady&&<p>Secure credential storage is not available. Ask the platform administrator to enable it.</p>}
  <button disabled={busy||!data.credentialStorageReady}>Verify and save campus sender</button>
  <button type="button" disabled={busy||!c||!data.credentialStorageReady} onClick={()=>void act("check_connection")}>Verify Meta sender</button>
  {Boolean(c?.webhook_configured)&&<p>Meta callback path: <code>{endpoint}/webhook?connection={c!.id}</code><br/>Use this site’s HTTPS address before the path and subscribe to the messages field in Meta. Incoming conversations are not enabled in this campus workspace.</p>}
 </form>}
 {data.canManage&&<form className="whatsapp-card whatsapp-form" onSubmit={e=>{e.preventDefault();const {subject,...fields}=values(e),[subjectType,subjectId]=String(subject).split(":");void act("save_consent",{...fields,subjectType,subjectId});}}>
  <header><h3>Campus recipient consent</h3><p>Consent applies only to this campus and the contact’s current profile number.</p></header>
  <label>Campus staff member or guardian<select name="subject" required defaultValue=""><option value="" disabled>Select contact</option>{data.contacts.map(p=><option value={contactKey(p)} key={contactKey(p)}>{p.name} · {p.phone||"No profile number"} · {p.consent_status.replaceAll("_"," ")}</option>)}</select></label>
  <label>Consent<select name="consentStatus"><option value="opted_in">Opted in</option><option value="opted_out">Opted out</option></select></label>
  <label>Consent reference<input name="proof" required maxLength={300}/></label>
  <button disabled={busy}>Save campus consent</button>
 </form>}
 {data.canSend&&<form className="whatsapp-card whatsapp-form" onSubmit={async e=>{
  e.preventDefault();if(!contact||!preview||attempted)return;
  const id=attempt.current||crypto.randomUUID();attempt.current=id;setAttempted(true);
  await act("send_template",{subjectType:contact.subject_type,subjectId:contact.id,templateName:preview.name,language:preview.language,requestId:id});
 }}>
  <header><h3>Send approved campus template</h3><p>Only approved utility templates without variables, media, or buttons are supported here.</p></header>
  <button type="button" disabled={!saved||busy} onClick={()=>void act("list_templates")}>Load approved Meta templates</button>
  <label>Recipient<select value={recipient} onChange={e=>{setRecipient(e.target.value);attempt.current="";setAttempted(false);}} required><option value="">Select opted-in recipient</option>{data.contacts.filter(p=>p.consent_status==="opted_in").map(p=><option key={contactKey(p)} value={contactKey(p)}>{p.name} · {p.phone}</option>)}</select></label>
  <label>Template<select value={template} onChange={e=>{setTemplate(e.target.value);attempt.current="";setAttempted(false);}} required><option value="">Select approved utility template</option>{templates.map(t=><option key={t.name+":"+t.language} value={t.name+":"+t.language}>{t.name} · {t.language}</option>)}</select></label>
  {preview&&<blockquote>{preview.preview}</blockquote>}
  <button disabled={!saved||!contact||!preview||busy||attempted}>Send campus WhatsApp message</button>
  {attempted&&<button type="button" disabled={busy} onClick={()=>{attempt.current="";setAttempted(false);}}>Start a new send after reviewing the log</button>}
 </form>}
 <div className="whatsapp-card"><header><h3>Campus delivery log</h3></header>{data.messages.length?<ul>{data.messages.map(row=><li key={row.request_id}>{data.contacts.find(p=>p.id===row.subject_id&&p.subject_type===row.subject_type)?.name||"Former campus contact"} · {row.template_name} · {row.status} · {new Date(row.created_at).toLocaleString()}</li>)}</ul>:<p>No messages recorded for this campus.</p>}</div>
 </div>
 </section>;
}
