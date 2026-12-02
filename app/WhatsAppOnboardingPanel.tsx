"use client";
import {useEffect,useRef,useState} from 'react';
import {SIGNUP_EXTRAS} from '../lib/whatsapp-onboarding';
type MetaSdk={init:(options:Record<string,unknown>)=>void;login:(callback:(result:{authResponse?:{code?:string}})=>void,options:Record<string,unknown>)=>void};
type Setup={appId:string;configId:string;graphVersion:string;state:string};
type MetaWindow=Window&{FB?:MetaSdk;fbAsyncInit?:()=>void};
let sdkLoading:Promise<MetaSdk>|null=null;
function loadMetaSdk(){
 const w=window as MetaWindow;if(w.FB)return Promise.resolve(w.FB);
 if(sdkLoading)return sdkLoading;
 sdkLoading=new Promise<MetaSdk>((resolve,reject)=>{
  const timeout=window.setTimeout(()=>{sdkLoading=null;reject(new Error('Meta signup could not load. Check browser privacy settings or blockers, then prepare again.'));},20000);
  const previous=w.fbAsyncInit;w.fbAsyncInit=()=>{previous?.();if(w.FB){clearTimeout(timeout);resolve(w.FB);}};
  let script=document.getElementById('haza-meta-sdk') as HTMLScriptElement|null;
  if(!script){script=document.createElement('script');script.id='haza-meta-sdk';script.src='https://connect.facebook.net/en_US/sdk.js';script.async=true;script.crossOrigin='anonymous';script.onerror=()=>{clearTimeout(timeout);script?.remove();sdkLoading=null;reject(new Error('Meta signup was blocked or could not load.'));};document.body.appendChild(script);}
 });return sdkLoading;
}
export default function WhatsAppOnboardingPanel({onConnected}:{onConnected:()=>Promise<void>}){
 const[setup,setSetup]=useState<Setup|null>(null),[busy,setBusy]=useState(false),[ready,setReady]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[subscribed,setSubscribed]=useState<boolean|null>(null);
 const [signupPhase,setSignupPhase]=useState<'idle'|'waiting'|'verifying'>('idle');
 const active=useRef(false),submitting=useRef(false),code=useRef(''),account=useRef({wabaId:'',phoneId:''}),setupRef=useRef<Setup|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 function stop(){active.current=false;setSignupPhase('idle');code.current='';account.current={wabaId:'',phoneId:''};if(timer.current)clearTimeout(timer.current);setBusy(false);}
 async function request(payload:Record<string,unknown>){const r=await fetch('/api/communications/whatsapp/onboarding',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});const body=await r.json().catch(()=>({error:'The setup server did not return a response.'}));if(!r.ok)throw new Error(body.error||'WhatsApp setup failed.');return body;}
 async function complete(){
  if(!active.current||submitting.current||!code.current||!account.current.wabaId||!setupRef.current)return;
  submitting.current=true;setSignupPhase('verifying');setNotice('Verifying the school number and HAZA subscription with Meta…');try{const result=await request({action:'complete',state:setupRef.current.state,code:code.current,...account.current});setSubscribed(result.subscribed);setNotice(result.message);await onConnected();}catch(e){setError(e instanceof Error?e.message:'Signup verification failed.');}finally{submitting.current=false;stop();setReady(false);}
 }
 useEffect(()=>{
  const listener=(event:MessageEvent)=>{
   if(!active.current||!['https://www.facebook.com','https://web.facebook.com'].includes(event.origin))return;
   let data;try{data=typeof event.data==='string'?JSON.parse(event.data):event.data;}catch{return;}
   if(data?.type!=='WA_EMBEDDED_SIGNUP')return;
   if(data.event==='CANCEL'||data.event==='ERROR'){setError('Meta signup was cancelled or could not finish. Your saved connection is unchanged.');stop();return;}
   if(!['FINISH','FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'].includes(data.event))return;
   if(typeof data.data?.waba_id!=='string')return;
   account.current={wabaId:data.data.waba_id,phoneId:typeof data.data.phone_number_id==='string'?data.data.phone_number_id:''};void complete();
  };
  window.addEventListener('message',listener);return()=>{window.removeEventListener('message',listener);active.current=false;code.current='';if(timer.current)clearTimeout(timer.current);};
 // The listener reads the current signup through refs, without retaining OAuth codes in state.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 async function prepare(){setBusy(true);setError('');setNotice('');try{const r=await fetch('/api/communications/whatsapp/onboarding',{cache:'no-store'}),b=await r.json();if(!r.ok)throw new Error(b.error||'Could not prepare signup.');const sdk=await loadMetaSdk();sdk.init({appId:b.appId,version:b.graphVersion,cookie:false,xfbml:false});setupRef.current=b;setSetup(b);setReady(true);setNotice('Ready. Connect opens Meta’s existing WhatsApp Business app signup. Keep your school phone available.');}catch(e){setError(e instanceof Error?e.message:'Could not prepare signup.');}finally{setBusy(false);}}
 function connect(){const sdk=(window as MetaWindow).FB;if(!sdk||!setup){setError('Prepare signup first.');return;}setBusy(true);setError('');setNotice('Complete the Meta popup. If it asks you to delete or migrate the phone app, cancel and report the screen.');active.current=true;setSignupPhase('waiting');code.current='';account.current={wabaId:'',phoneId:''};timer.current=setTimeout(()=>{setError('Signup timed out or did not return account details. Your saved connection is unchanged. Prepare again to retry.');stop();setReady(false);},600000);
  try{sdk.login(result=>{if(!active.current)return;if(result.authResponse?.code){code.current=result.authResponse.code;void complete();}else{setError('Meta did not return an authorization code. Your saved connection is unchanged.');stop();}}, {config_id:setup.configId,response_type:'code',override_default_response_type:true,extras:SIGNUP_EXTRAS});}catch{setError('Meta signup could not open. Allow the popup and prepare again.');stop();}
 }
 async function check(action:'check'|'subscribe'){setBusy(true);setError('');setNotice('');try{const result=await request({action});setSubscribed(result.subscribed);setNotice(result.message);if(action==='subscribe')await onConnected();}catch(e){setError(e instanceof Error?e.message:'Account check failed.');}finally{setBusy(false);}}
 return <section className="whatsapp-card whatsapp-form wa-onboarding" aria-label="WhatsApp API account setup"><header><h3>Connect your existing WhatsApp Business number</h3><p>Link the school’s phone app through Meta, then verify the API account and incoming-message subscription. Replies remain limited to incoming enquiries.</p></header>
  <div className="whatsapp-form-actions"><button type="button" disabled={busy} onClick={()=>void prepare()}>Prepare Meta signup</button><button type="button" disabled={busy||!ready} onClick={connect}>Connect existing WhatsApp Business</button></div>
  <div className="whatsapp-form-actions"><button type="button" disabled={busy} onClick={()=>void check('check')}>Check API account & subscription</button>{subscribed===false&&<button type="button" disabled={busy} onClick={()=>void check('subscribe')}>Subscribe HAZA</button>}{busy&&signupPhase!=='idle'&&<button type="button" disabled={signupPhase==='verifying'} onClick={()=>{stop();setNotice('Signup stopped. Close the Meta popup.');}}>Cancel signup</button>}</div>
  {(error||notice)&&<p role="status" className={`whatsapp-message ${error?'error':'success'}`}>{error||notice}</p>}
  <p className="whatsapp-security-note">A successful account check does not prove live replies. Verify a fresh incoming message in Two-way inbox. This setup sends no messages and keeps access tokens on the server.</p>
  <p><a href="https://developers.facebook.com/apps/1770908334199526/business-login/settings/" target="_blank" rel="noreferrer">Meta login settings</a> · <a href="https://developers.facebook.com/apps/1770908334199526/business-login/configurations/" target="_blank" rel="noreferrer">Signup configuration</a></p>
 </section>;
}
