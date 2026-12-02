// Public identifiers for the owner's approved Meta configuration; never credentials.
export const META_APP_ID='1770908334199526';
export const META_CONFIG_ID='2511852929304574';
export const META_GRAPH_VERSION='v26.0';
export const SIGNUP_EXTRAS={setup:{},featureType:'whatsapp_business_app_onboarding',sessionInfoVersion:'3'};
export const digits=(value:string)=>value.replace(/\D/g,'');
export class MetaSetupError extends Error{}
export async function metaRequest(path:string,token:string,method='GET',send:typeof fetch=fetch){
 // Validate without revealing any part of the protected credential.
 if(!token||/[^\x21-\x7e]/.test(token))throw new MetaSetupError('Meta check [WA_TOKEN_FORMAT]: the protected access token is empty or contains whitespace or unsupported characters. No message was sent.');
 let response:Response;try{response=await send(`https://graph.facebook.com/${META_GRAPH_VERSION}/${path}`,{method,headers:{authorization:`Bearer ${token}`},signal:AbortSignal.timeout(15000),redirect:'manual'});}catch(error){
  // Only fixed categories leave this boundary: raw exceptions can contain secrets or URLs.
  const name=error instanceof Error?error.name:'';
  const detail=error instanceof Error?error.message.toLowerCase():'';
  const category=name==='TimeoutError'||name==='AbortError'?'WA_TIMEOUT':/redirect/.test(detail)?'WA_REDIRECT_MODE':/header|invalid character/.test(detail)?'WA_REQUEST_FORMAT':/dns|resolve|enotfound/.test(detail)?'WA_DNS':/tls|certificate|ssl/.test(detail)?'WA_TLS':'WA_TRANSPORT';
  console.warn('whatsapp_meta_check_failed',JSON.stringify({category,operation:path.includes('/subscribed_apps')?'subscription':'account'}));
  throw new MetaSetupError(`Meta check [${category}]: ${category==='WA_TIMEOUT'?'the server request timed out':category==='WA_REQUEST_FORMAT'?'the server could not construct the request':category==='WA_DNS'?'the server could not resolve Meta':category==='WA_TLS'?'the secure connection to Meta failed':category==='WA_REDIRECT_MODE'?'the runtime rejected redirect handling':'the server connection to Meta failed'}. No message was sent. Saved settings were unchanged.`);
 }
 if(response.status>=300&&response.status<400)throw new MetaSetupError('Meta check [WA_REDIRECT]: Meta returned a redirect, which was not followed to protect credentials. No message was sent.');
 const body=await response.json().catch(()=>null) as any;
 if(!response.ok||!body||body.error){const code=Number(body?.error?.code)||response.status;throw new MetaSetupError(`Meta rejected the account check (code ${code}). Confirm this is the Cloud API account and that the protected system user has access. No credentials or identifiers were changed.`);}
 return body;
}
export async function verifyApiAccount(wabaId:string,phoneId:string,expectedNumber:string,token:string,send:typeof fetch=fetch){
 if(!/^\d{5,30}$/.test(wabaId)||!/^\d{5,30}$/.test(phoneId)||digits(expectedNumber).length<7)throw new MetaSetupError('Valid API account, phone ID and expected phone number are required.');
 // Never follow paging URLs received from Meta; all requests stay on the fixed Graph host.
 const listed=await metaRequest(`${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating&limit=100`,token,'GET',send);
 const number=Array.isArray(listed.data)?listed.data.find((item:any)=>item.id===phoneId):null;
 if(!number||digits(String(number.display_phone_number||''))!==digits(expectedNumber))throw new MetaSetupError('The selected phone ID and school number do not belong to this API account. Saved identifiers were left unchanged.');
 return number as {id:string;display_phone_number:string;verified_name?:string;quality_rating?:string};
}
export function hasHazaSubscription(body:any){return Array.isArray(body?.data)&&body.data.some((item:any)=>String(item?.whatsapp_business_api_data?.id||item?.id)===META_APP_ID);}
async function stateKey(secret:string){return crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);}
export async function signupState(secret:string,user:string,org:string,origin:string){const payload=btoa(JSON.stringify({user,org,origin,until:Date.now()+600000,nonce:crypto.randomUUID()}));const sig=new Uint8Array(await crypto.subtle.sign('HMAC',await stateKey(secret),new TextEncoder().encode(payload)));return payload+'.'+Array.from(sig,x=>x.toString(16).padStart(2,'0')).join('');}
export async function validSignupState(value:string,secret:string,user:string,org:string,origin:string){try{if(value.length>2000)return false;const [payload,sig]=value.split('.');if(!/^[a-f0-9]{64}$/.test(sig))return false;const bytes=Uint8Array.from(sig.match(/../g)!,x=>parseInt(x,16));if(!await crypto.subtle.verify('HMAC',await stateKey(secret),bytes,new TextEncoder().encode(payload)))return false;const data=JSON.parse(atob(payload));return data.user===user&&data.org===org&&data.origin===origin&&data.until>Date.now()&&data.until<=Date.now()+600000;}catch{return false;}}
