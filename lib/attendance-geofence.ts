import type { D1Database } from '@cloudflare/workers-types';
export type Geofence={mode:'off'|'test'|'enforce';latitude:number;longitude:number;radius:number;maxAccuracy:number;verified:boolean};
export const defaultGeofence:Geofence={mode:'off',latitude:0,longitude:0,radius:100,maxAccuracy:50,verified:false};
export async function readGeofence(db:D1Database,org:string,campus:string):Promise<Geofence>{
 const row=await db.prepare('SELECT cs.overrides_json FROM campus_settings cs JOIN campuses c ON c.id=cs.campus_id WHERE c.organization_id=?1 AND c.id=?2').bind(org,campus).first<{overrides_json:string}>();
 try{return {...defaultGeofence,...JSON.parse(row?.overrides_json||'{}').attendanceGeofence};}catch{return {...defaultGeofence};}
}
export function evaluateLocation(policy:Geofence,value:unknown,now=Date.now()){
 const p=value as {latitude:number;longitude:number;accuracy:number;timestamp:number}|null;
 if(!p||![p.latitude,p.longitude,p.accuracy,p.timestamp].every(v=>typeof v==='number'&&Number.isFinite(v))||Math.abs(p.latitude)>90||Math.abs(p.longitude)>180||p.accuracy<0)return{ok:false,error:'A fresh device location is required. Allow location access and retry.'};
 if(now-p.timestamp>30000||p.timestamp-now>5000)return{ok:false,error:'Location is stale. Get a fresh location and retry.'};
 if(p.accuracy>policy.maxAccuracy)return{ok:false,error:`Location accuracy is too low (±${Math.round(p.accuracy)} m). Move near an open area and retry.`};
 const rad=(v:number)=>v*Math.PI/180,a=rad(p.latitude-policy.latitude),b=rad(p.longitude-policy.longitude);
 const h=Math.sin(a/2)**2+Math.cos(rad(policy.latitude))*Math.cos(rad(p.latitude))*Math.sin(b/2)**2;
 const distance=6371000*2*Math.atan2(Math.sqrt(Math.min(1,h)),Math.sqrt(Math.max(0,1-h)));
 const ok=distance+p.accuracy<=policy.radius;
 return{ok,distance:Math.round(distance),accuracy:Math.round(p.accuracy),error:ok?'':`Outside the verified campus boundary or too close to its edge (${Math.round(distance)} m away, ±${Math.round(p.accuracy)} m accuracy). Attendance was not marked. Contact the office for an exception.`};
}
