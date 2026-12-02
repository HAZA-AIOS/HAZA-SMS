import type {D1Database} from '@cloudflare/workers-types';
import {campusCommunicationCredentialsReady,openCampusCommunicationCredential,sealCampusCommunicationCredential} from './campus-communications';

export type CampusEmailEnvironment={DB:D1Database;EMAIL_CREDENTIAL_ENCRYPTION_KEY?:string;CAMPUS_COMMUNICATION_CREDENTIAL_KEY?:string};
export const campusEmailSecret=(env:CampusEmailEnvironment)=>env.CAMPUS_COMMUNICATION_CREDENTIAL_KEY||env.EMAIL_CREDENTIAL_ENCRYPTION_KEY;
export const campusEmailStorageReady=(env:CampusEmailEnvironment)=>campusCommunicationCredentialsReady(campusEmailSecret(env));
export type CampusEmailConnection={id:string;organization_id:string;campus_id:string;sender_name:string|null;sender_email:string|null;reply_to_email:string|null;daily_limit:number;monthly_limit:number;status:string;verified_at:number|null;last_checked_at:number|null;revision:number;encrypted_key:string|null;key_nonce:string|null;encrypted_webhook:string|null;webhook_nonce:string|null};
const schema=[
 `CREATE TABLE IF NOT EXISTS email_campus_connections (
 id TEXT NOT NULL UNIQUE,organization_id TEXT NOT NULL,campus_id TEXT NOT NULL,
 sender_name TEXT,sender_email TEXT,reply_to_email TEXT,status TEXT NOT NULL DEFAULT 'configured',
 daily_limit INTEGER NOT NULL DEFAULT 500,monthly_limit INTEGER NOT NULL DEFAULT 3000,
 verified_at INTEGER,last_checked_at INTEGER,revision INTEGER NOT NULL DEFAULT 0,encrypted_key TEXT,key_nonce TEXT,
 encrypted_webhook TEXT,webhook_nonce TEXT,
 PRIMARY KEY(organization_id,campus_id),FOREIGN KEY(organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
 FOREIGN KEY(campus_id) REFERENCES campuses(id) ON DELETE CASCADE)`,
 `CREATE TABLE IF NOT EXISTS email_campus_templates (
 id TEXT PRIMARY KEY,organization_id TEXT NOT NULL,campus_id TEXT NOT NULL,template_key TEXT NOT NULL,purpose TEXT NOT NULL,
 category TEXT NOT NULL,subject_template TEXT NOT NULL,html_template TEXT NOT NULL,text_template TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1,updated_at INTEGER,UNIQUE(organization_id,campus_id,template_key),
 FOREIGN KEY(campus_id) REFERENCES campuses(id) ON DELETE CASCADE)`,
 `CREATE TABLE IF NOT EXISTS email_campus_preferences (
 id TEXT PRIMARY KEY,organization_id TEXT NOT NULL,campus_id TEXT NOT NULL,subject_type TEXT NOT NULL,subject_id TEXT NOT NULL,
 email TEXT NOT NULL,status TEXT NOT NULL,source TEXT NOT NULL,notes TEXT,test_allowed INTEGER NOT NULL DEFAULT 0,recorded_by TEXT NOT NULL,updated_at INTEGER,
 UNIQUE(organization_id,campus_id,subject_type,subject_id),FOREIGN KEY(campus_id) REFERENCES campuses(id) ON DELETE CASCADE)`,
 `CREATE TABLE IF NOT EXISTS email_campus_rules (
 organization_id TEXT NOT NULL,campus_id TEXT NOT NULL,event_code TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 0,enabled_since INTEGER,
 timing TEXT NOT NULL DEFAULT 'event',updated_at INTEGER,updated_by TEXT,PRIMARY KEY (organization_id,campus_id,event_code),
 FOREIGN KEY(campus_id) REFERENCES campuses(id) ON DELETE CASCADE)`,
 `CREATE TABLE IF NOT EXISTS email_campus_events (
 organization_id TEXT NOT NULL,campus_id TEXT NOT NULL,event_code TEXT NOT NULL,source_id TEXT NOT NULL,
 PRIMARY KEY(organization_id,campus_id,event_code,source_id),FOREIGN KEY(campus_id) REFERENCES campuses(id) ON DELETE CASCADE)`,
 `CREATE TABLE IF NOT EXISTS email_campus_locks (
 organization_id TEXT NOT NULL,campus_id TEXT NOT NULL,token TEXT NOT NULL,expires_at INTEGER NOT NULL,
 PRIMARY KEY(organization_id,campus_id),FOREIGN KEY(campus_id) REFERENCES campuses(id) ON DELETE CASCADE)`,
 `CREATE INDEX IF NOT EXISTS email_outbox_org_campus_idx ON email_outbox(organization_id,campus_id,status,due_at)`,
 `CREATE INDEX IF NOT EXISTS email_messages_org_campus_idx ON email_message_logs(organization_id,campus_id,status,created_at)`,
];
const initialized=new WeakMap<object,Promise<unknown>>();
export async function ensureCampusEmailSchema(env:CampusEmailEnvironment){
 let pending=initialized.get(env.DB);
 if(!pending){pending=env.DB.batch(schema.map(statement=>env.DB.prepare(statement))).catch(error=>{initialized.delete(env.DB);throw error;});initialized.set(env.DB,pending);}
 await pending;
}
export async function campusEmailConnection(env:CampusEmailEnvironment,org:string,campus:string){
 await ensureCampusEmailSchema(env);
 return env.DB.prepare("SELECT c.* FROM email_campus_connections c JOIN campuses x ON x.id=c.campus_id AND x.organization_id=c.organization_id AND x.status='active' WHERE c.organization_id=?1 AND c.campus_id=?2").bind(org,campus).first<CampusEmailConnection>();
}
// Different channel-kind labels in the encrypted plaintext prevent cross-field swapping.
export async function sealCampusEmailSecret(env:CampusEmailEnvironment,org:string,campus:string,kind:'resend'|'webhook',value:string){
 return sealCampusCommunicationCredential(campusEmailSecret(env)!,{organizationId:org,campusId:campus,channel:'email'},kind+':'+value);
}
export async function openCampusEmailSecret(env:CampusEmailEnvironment,org:string,campus:string,kind:'resend'|'webhook',ciphertext:string|null,nonce:string|null){
 const secret=campusEmailSecret(env);
 if(!secret||!ciphertext||!nonce)return null;
 try{const value=await openCampusCommunicationCredential(secret,{organizationId:org,campusId:campus,channel:'email'},{ciphertext,nonce});
 return value?.startsWith(kind+':')?value.slice(kind.length+1):null;}catch{return null;}
}
export const scopedEmailJobId=()=>`campus-email:${crypto.randomUUID()}`;
