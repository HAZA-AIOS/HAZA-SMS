import type {D1Database} from '@cloudflare/workers-types';
import type {AuthzContext} from './authorization';
export const meetingProviders=['google_meet','zoom','teams','daily'] as const;
export type MeetingProvider=typeof meetingProviders[number];
export const providerLabels:Record<MeetingProvider,string>={google_meet:'Google Meet',zoom:'Zoom',teams:'Microsoft Teams',daily:'Daily · embedded video'};
export type LiveClassSettings={enabled:boolean;defaultProvider:MeetingProvider;allowedProviders:MeetingProvider[];teacherScheduling:boolean;joinEarlyMinutes:number;maxDurationMinutes:number;organizerEmail:string;instructions:string};
export const defaultLiveSettings:LiveClassSettings={enabled:true,defaultProvider:'google_meet',allowedProviders:['google_meet'],teacherScheduling:true,joinEarlyMinutes:15,maxDurationMinutes:60,organizerEmail:'',instructions:''};
export const canConfigureLive=(a:AuthzContext)=>a.organizationWide&&a.permissions.has('settings.edit')&&!a.linkedStudentId&&!a.linkedGuardianId&&!a.personalStudent&&!a.personalParent;
export function meetingProvider(url:string):MeetingProvider|null{try{const h=new URL(url).hostname;return h==='meet.google.com'?'google_meet':h==='zoom.us'||h.endsWith('.zoom.us')?'zoom':h==='teams.microsoft.com'||h==='teams.live.com'?'teams':null;}catch{return null;}}
export function validateLiveSettings(b:Record<string,unknown>):LiveClassSettings{
 const providers=Array.isArray(b.allowedProviders)?[...new Set(b.allowedProviders)]:[];
 if(!providers.length||providers.some(p=>!meetingProviders.includes(p as MeetingProvider))||!providers.includes(b.defaultProvider))throw new Error('Choose at least one provider and an enabled default provider.');
 if(typeof b.enabled!=='boolean'||typeof b.teacherScheduling!=='boolean')throw new Error('Choose valid access settings.');
 const early=Number(b.joinEarlyMinutes),duration=Number(b.maxDurationMinutes);
 if(!Number.isInteger(early)||early<0||early>60||!Number.isInteger(duration)||duration<5||duration>480)throw new Error('Joining must open 0–60 minutes early; session duration must be 5–480 minutes.');
 const email=String(b.organizerEmail||'').trim(),instructions=String(b.instructions||'').trim();
 if(email.length>254||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||instructions.length>2000)throw new Error('Enter a valid organizer email and instructions up to 2,000 characters.');
 return {enabled:b.enabled,defaultProvider:b.defaultProvider as MeetingProvider,allowedProviders:providers as MeetingProvider[],teacherScheduling:b.teacherScheduling,joinEarlyMinutes:early,maxDurationMinutes:duration,organizerEmail:email,instructions};
}
export async function schoolLiveSettings(db:D1Database,organizationId:string):Promise<LiveClassSettings>{const r=await db.prepare('SELECT settings_json FROM live_class_settings WHERE organization_id=?').bind(organizationId).first<{settings_json:string}>();if(!r)return {...defaultLiveSettings,allowedProviders:[...defaultLiveSettings.allowedProviders]};try{return validateLiveSettings(JSON.parse(r.settings_json));}catch{return {...defaultLiveSettings,enabled:false,allowedProviders:['google_meet']};}}
