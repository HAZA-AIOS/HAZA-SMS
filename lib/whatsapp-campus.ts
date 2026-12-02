import type {D1Database} from "@cloudflare/workers-types";
export type CampusWhatsAppEnv={DB:D1Database;CAMPUS_COMMUNICATION_CREDENTIAL_KEY?:string;EMAIL_CREDENTIAL_ENCRYPTION_KEY?:string};
export type CampusWhatsAppConnection={id:string;organization_id:string;campus_id:string;business_account_id:string;phone_number_id:string;display_phone_number:string;verified_name:string|null;status:string;updated_at:number;ciphertext:string;nonce:string};
export type CampusWhatsAppCredentials={accessToken:string; appSecret?:string; verifyToken?:string};
export const campusWhatsAppKey=(env:CampusWhatsAppEnv)=>env.CAMPUS_COMMUNICATION_CREDENTIAL_KEY||env.EMAIL_CREDENTIAL_ENCRYPTION_KEY;
const schemaReady=new WeakMap<D1Database,Promise<void>>();
export function ensureCampusWhatsApp(db:D1Database){
 const existing=schemaReady.get(db);
 if(existing)return existing;
 const init=db.batch([
 db.prepare(`CREATE TABLE IF NOT EXISTS campus_whatsapp_connections (
  id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE, business_account_id TEXT NOT NULL,
  phone_number_id TEXT NOT NULL UNIQUE, display_phone_number TEXT NOT NULL, verified_name TEXT,
  status TEXT NOT NULL CHECK(status IN ('configured','connected','attention')),
  ciphertext TEXT NOT NULL, nonce TEXT NOT NULL, updated_at INTEGER NOT NULL,
  webhook_configured INTEGER NOT NULL DEFAULT 0, UNIQUE(organization_id,campus_id))`),
 ...["INSERT","UPDATE OF phone_number_id"].flatMap((op,i)=>[
  db.prepare(`CREATE TRIGGER IF NOT EXISTS campus_whatsapp_no_legacy_${i} BEFORE ${op} ON campus_whatsapp_connections
   WHEN EXISTS(SELECT 1 FROM whatsapp_connections WHERE phone_number_id=NEW.phone_number_id)
   BEGIN SELECT RAISE(ABORT,'WhatsApp sender already in use'); END`),
  db.prepare(`CREATE TRIGGER IF NOT EXISTS legacy_whatsapp_no_campus_${i} BEFORE ${op} ON whatsapp_connections
   WHEN EXISTS(SELECT 1 FROM campus_whatsapp_connections WHERE phone_number_id=NEW.phone_number_id)
   BEGIN SELECT RAISE(ABORT,'WhatsApp sender already in use'); END`),
 ]),
 db.prepare(`CREATE TABLE IF NOT EXISTS campus_whatsapp_consents (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  subject_type TEXT NOT NULL CHECK(subject_type IN ('staff','guardian')), subject_id TEXT NOT NULL,
  phone_number TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('opted_in','opted_out')),
  proof TEXT NOT NULL, recorded_by TEXT NOT NULL REFERENCES users(id), updated_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id,campus_id,subject_type,subject_id))`),
 db.prepare(`CREATE TABLE IF NOT EXISTS campus_whatsapp_delivery (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL, phone_number_id TEXT NOT NULL,
  request_id TEXT NOT NULL, subject_type TEXT NOT NULL, subject_id TEXT NOT NULL,
  template_name TEXT NOT NULL, status TEXT NOT NULL, provider_id TEXT, created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL, PRIMARY KEY(organization_id,campus_id,request_id))`),
 db.prepare(`CREATE INDEX IF NOT EXISTS campus_whatsapp_delivery_provider ON campus_whatsapp_delivery (organization_id,campus_id,provider_id)`),
 ]).then(()=>undefined).catch(error=>{schemaReady.delete(db);throw error;});
 schemaReady.set(db,init);
 return init;
}

export function campusWhatsAppPhone(value:unknown){
 const digits=String(value??"").replace(/[^0-9]/g,"").replace(/^00/,"");
 const canonical=/^03\d{9}$/.test(digits)?"92"+digits.slice(1):digits;
 return /^[1-9]\d{9,14}$/.test(canonical)?canonical:"";
}
// A guardian needs a current campus relationship, not just organization membership.
const guardianScope=`EXISTS(SELECT 1 FROM student_guardians sg JOIN enrollments e ON e.student_id=sg.student_id
 JOIN students st ON st.id=e.student_id AND st.organization_id=e.organization_id
 WHERE sg.guardian_id=g.id AND e.organization_id=g.organization_id AND e.campus_id=?2 AND e.status='active' AND st.enrollment_status='active')`;
export const campusWhatsAppContactsSql=`SELECT s.id,'staff' subject_type,trim(s.first_name||' '||coalesce(s.last_name,'')) name,s.phone phone
 FROM staff s WHERE s.organization_id=?1 AND s.campus_id=?2 AND s.status='active'
 UNION ALL SELECT g.id,'guardian',trim(g.first_name||' '||coalesce(g.last_name,'')),g.primary_phone
 FROM guardians g WHERE g.organization_id=?1 AND g.status='active' AND ${guardianScope}`;
export async function campusWhatsAppContact(db:D1Database,org:string,campus:string,type:string,id:string){
 return db.prepare(`SELECT * FROM (${campusWhatsAppContactsSql}) WHERE subject_type=?3 AND id=?4`).bind(org,campus,type,id).first<{id:string;subject_type:string;name:string;phone:string}>();
}
export async function campusWhatsAppConnection(db:D1Database,org:string,campus:string){
 return db.prepare("SELECT * FROM campus_whatsapp_connections WHERE organization_id=?1 AND campus_id=?2").bind(org,campus).first<CampusWhatsAppConnection>();
}
export type CampusTemplate={name:string;language:string;category:string;preview:string};
export async function campusApprovedTemplates(waba:string,accessToken:string,send:typeof fetch=fetch):Promise<CampusTemplate[]>{
 const result:CampusTemplate[]=[];
 let after="";
 for(let page=0;page<8;page++){
  const query=new URLSearchParams({fields:"name,language,status,category,components",limit:"100"});
  if(after)query.set("after",after);
  const r=await send(`https://graph.facebook.com/v26.0/${waba}/message_templates?${query}`,{
   headers:{authorization:`Bearer ${accessToken}`},redirect:"error",signal:AbortSignal.timeout(10000),
  });
  const d=await r.json() as {data?:{name?:string;language?:string;category?:string;status?:string;components?:{type?:string;format?:string;text?:string;buttons?:unknown[]}[]}[];paging?:{next?:string;cursors?:{after?:string}}};
  if(!r.ok||!Array.isArray(d.data))throw new Error("Meta template check failed.");
  for(const item of d.data){
   if(item.status!=="APPROVED"||item.category!=="UTILITY"||!item.language||!item.name||!/^[a-z0-9_]{1,120}$/.test(item.name)||!/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(item.language)||!Array.isArray(item.components))continue;
   // Literal utility templates only; parameters, media and interactive buttons need a separate composer.
   if(item.components.some(c=>!["HEADER","BODY","FOOTER"].includes(String(c.type))||(c.format&&c.format!=="TEXT")||c.buttons?.length||/\{\{/.test(c.text||"")))continue;
   const preview=item.components.find(c=>c.type==="BODY")?.text;
   if(preview)result.push({name:item.name,language:item.language,category:item.category,preview:preview.slice(0,1200)});
  }
  const next=d.paging?.cursors?.after;
  if(!d.paging?.next||!next||next===after)break;
  after=next;
 }
 return result;
}
