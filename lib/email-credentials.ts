import type {D1Database} from '@cloudflare/workers-types';
export type EmailCredentialEnv={DB:D1Database;EMAIL_API_KEY?:string;EMAIL_CREDENTIAL_ENCRYPTION_KEY?:string;EMAIL_SENDER_ORGANIZATION_ID?:string};
const encode=(value:Uint8Array)=>btoa(String.fromCharCode(...value));
const decode=(value:string)=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
export function validResendKey(value:unknown):value is string{return typeof value==='string'&&/^re_[A-Za-z0-9_-]{15,200}$/.test(value);}
export function emailEncryptionReady(secret?:string){try{return Boolean(secret&&decode(secret).length===32);}catch{return false;}}
async function encryptionKey(secret:string){if(!emailEncryptionReady(secret))throw new Error('Secure email credential storage is not configured.');return crypto.subtle.importKey('raw',decode(secret),'AES-GCM',false,['encrypt','decrypt']);}
const context=(org:string)=>new TextEncoder().encode(`haza-sms:resend:organization:${org}:v1`);
export async function encryptEmailKey(apiKey:string,secret:string,organizationId:string){
 if(!validResendKey(apiKey))throw new Error('Enter a complete Resend API key starting with re_.');
 const nonce=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:context(organizationId)},await encryptionKey(secret),new TextEncoder().encode(apiKey));
 return {encryptedKey:encode(new Uint8Array(encrypted)),nonce:encode(nonce)};
}
export async function decryptEmailKey(encrypted:string,nonce:string,secret:string,organizationId:string){
 const plaintext=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(nonce),additionalData:context(organizationId)},await encryptionKey(secret),decode(encrypted));
 const apiKey=new TextDecoder().decode(plaintext);if(!validResendKey(apiKey))throw new Error('Stored email credential is invalid.');return apiKey;
}
// Credentials are never returned to the browser. A malformed encrypted record fails closed.
export async function schoolEmailApiKey(env:EmailCredentialEnv,organizationId:string):Promise<string|null>{
 if(env.EMAIL_SENDER_ORGANIZATION_ID!==organizationId)return null;
 const stored=await env.DB.prepare('SELECT encrypted_key,nonce,key_version FROM email_provider_credentials WHERE organization_id=?1').bind(organizationId).first<{encrypted_key:string;nonce:string;key_version:number}>();
 if(stored){if(stored.key_version!==1||!env.EMAIL_CREDENTIAL_ENCRYPTION_KEY)return null;try{return await decryptEmailKey(stored.encrypted_key,stored.nonce,env.EMAIL_CREDENTIAL_ENCRYPTION_KEY,organizationId);}catch{return null;}}
 return env.EMAIL_API_KEY||null;
}
