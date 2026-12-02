import {env} from 'cloudflare:workers';
import {authorize} from '../../../../lib/authorization';
import {canConfigureLive,schoolLiveSettings,validateLiveSettings} from '../../../../lib/live-class-settings';
import {dailyMetadata,dailyEncryptionReady,encryptDailyKey,dailyRequest} from '../../../../lib/live-daily';
export const dynamic='force-dynamic';
const json=(b:unknown,status=200)=>Response.json(b,{status,headers:{'Cache-Control':'private, no-store'}});
export async function GET(){const a=await authorize();if(!a||!canConfigureLive(a))return json({error:'School-wide settings permission is required.'},403);return json({settings:await schoolLiveSettings(env.DB,a.organizationId),schoolName:a.schoolName,daily:await dailyMetadata(env,a.organizationId)});}
export async function PUT(request:Request){
 const a=await authorize();if(!a||!canConfigureLive(a))return json({error:'School-wide settings permission is required.'},403);
 if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Invalid request origin.'},403);
 try{const settings=validateLiveSettings(await request.json());await env.DB.batch([
 env.DB.prepare('INSERT INTO live_class_settings(organization_id,settings_json,updated_by,updated_at) VALUES(?,?,?,?) ON CONFLICT(organization_id) DO UPDATE SET settings_json=excluded.settings_json,updated_by=excluded.updated_by,updated_at=excluded.updated_at').bind(a.organizationId,JSON.stringify(settings),a.userId,Date.now()),
 env.DB.prepare("INSERT INTO audit_logs(id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?,?,?,'settings.live_classes','organization',?,'success',?)").bind(crypto.randomUUID(),a.organizationId,a.userId,a.organizationId,JSON.stringify({defaultProvider:settings.defaultProvider,enabled:settings.enabled,allowedProviders:settings.allowedProviders}))]);return json({ok:true,settings});
 }catch(e){return json({error:e instanceof Error?e.message:'Unable to save settings.'},400);}
}

export async function POST(request:Request){
 const a=await authorize();if(!a||!canConfigureLive(a))return json({error:'School-wide settings permission is required.'},403);
 if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Invalid request origin.'},403);
 try{const b=await request.json() as Record<string,unknown>,action=String(b.action||'');
 if(!['save_daily_key','test_daily_connection','disconnect_daily'].includes(action))return json({error:'Unknown connection action.'},400);
 if(action!=='test_daily_connection'){
 const active=await env.DB.prepare("SELECT count(*) n FROM live_sessions WHERE organization_id=? AND provider='daily' AND status='scheduled' AND ends_at>?").bind(a.organizationId,Date.now()).first<{n:number}>();
 if(active?.n)return json({error:'Cancel or change upcoming Daily sessions before replacing or disconnecting the account.'},409);
 }
 if(action==='save_daily_key'){
 if(!dailyEncryptionReady(env.LIVE_CLASSES_ENCRYPTION_KEY))return json({error:'Daily secure storage is not configured. Contact the platform administrator.'},409);
 const key=String(b.apiKey||'').trim(),sealed=await encryptDailyKey(key,env.LIVE_CLASSES_ENCRYPTION_KEY!,a.organizationId);
 await env.DB.prepare('INSERT INTO live_daily_credentials(organization_id,encrypted_key,nonce,updated_by,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(organization_id) DO UPDATE SET encrypted_key=excluded.encrypted_key,nonce=excluded.nonce,key_version=1,updated_by=excluded.updated_by,updated_at=excluded.updated_at,last_test_at=NULL,last_test_ok=NULL').bind(a.organizationId,sealed.encryptedKey,sealed.nonce,a.userId,Date.now()).run();
 }else if(action==='disconnect_daily'){
 await env.DB.prepare('DELETE FROM live_daily_credentials WHERE organization_id=?').bind(a.organizationId).run();
 }else{
 try{const result=await dailyRequest(env,a.organizationId,'rooms?limit=1');if(result.missing)throw Error('Daily API connection could not be verified.');await env.DB.prepare('UPDATE live_daily_credentials SET last_test_at=?,last_test_ok=1 WHERE organization_id=?').bind(Date.now(),a.organizationId).run();}
 catch(e){await env.DB.prepare('UPDATE live_daily_credentials SET last_test_at=?,last_test_ok=0 WHERE organization_id=?').bind(Date.now(),a.organizationId).run();return json({error:e instanceof Error&&e.message.startsWith('Daily')?e.message:'Daily connection test failed. Check the account and try again.',daily:await dailyMetadata(env,a.organizationId)},400);}
 }
 await env.DB.prepare("INSERT INTO audit_logs(id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES(?,?,?,?,'live_daily_connection',?,'success')").bind(crypto.randomUUID(),a.organizationId,a.userId,'settings.live_classes.'+action,a.organizationId).run();
 return json({ok:true,daily:await dailyMetadata(env,a.organizationId),message:action==='save_daily_key'?'Daily API key saved securely. Test the connection before using it.':action==='disconnect_daily'?'Daily disconnected for this school.':'Daily API accepted the connection. A device call test is still required.'});
 }catch(e){return json({error:e instanceof Error&&e.message.startsWith('Daily')?e.message:'Unable to update the Daily connection.'},400);}
}
