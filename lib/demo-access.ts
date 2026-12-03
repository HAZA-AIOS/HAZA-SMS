import type {D1Database} from "@cloudflare/workers-types";
import {DEMO_DAYS} from "./subscriptions";

export async function demoVisitorKey(email:string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("school-demo:"+email.toLowerCase().trim()));
  return Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,"0")).join("");
}
export async function demoWindow(db:D1Database,email:string,start=false,now=Date.now()) {
  const key=await demoVisitorKey(email);
  const registration=await db.prepare(`SELECT MIN(s.trial_ends_at) ends FROM organization_subscriptions s
    JOIN organization_memberships m ON m.organization_id=s.organization_id
    JOIN users u ON u.id=m.user_id WHERE lower(u.email)=?1 AND s.trial_ends_at IS NOT NULL`).bind(email.trim().toLowerCase()).first<{ends:number|null}>();
  if(start) {
    const ends=Math.min(now+DEMO_DAYS*86400000,registration?.ends??Infinity);
    await db.prepare("INSERT INTO school_demo_passes(visitor_key,starts_at,ends_at) VALUES(?1,?2,?3) ON CONFLICT(visitor_key) DO NOTHING").bind(key,ends-DEMO_DAYS*86400000,ends).run();
  }
  const pass=await db.prepare("SELECT ends_at FROM school_demo_passes WHERE visitor_key=?1").bind(key).first<{ends_at:number}>();
  const ends=Math.min(pass?.ends_at??Infinity,registration?.ends??Infinity);
  return {endsAt:Number.isFinite(ends)?ends:null,active:Number.isFinite(ends)&&ends>now};
}
