import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const read=(file)=>readFile(new URL(`../${file}`,import.meta.url),"utf8");

test("WhatsApp foundation is consent based, secret safe and auditable",async()=>{
 const [migration,route,webhook,env]=await Promise.all([read("drizzle/0063_whatsapp_communication_foundation.sql"),read("app/api/communications/whatsapp/route.ts"),read("app/api/communications/whatsapp/webhook/route.ts"),read("cloudflare-env.d.ts")]);
 for(const table of ["whatsapp_connections","whatsapp_templates","whatsapp_consents","whatsapp_message_logs"])assert.match(migration,new RegExp(`CREATE TABLE .${table}.`));
 assert.match(route,/authorize\(required\)/);
 assert.match(route,/status='opted_in'/);
 assert.match(route,/meta_status='approved'/);
 assert.match(route,/WHATSAPP_ACCESS_TOKEN/);
 assert.doesNotMatch(migration,/access_token/i);
 assert.match(route,/whatsapp\.test\.send/);
 assert.match(webhook,/x-hub-signature-256/);
 assert.match(webhook,/WHATSAPP_APP_SECRET/);
 assert.match(env,/WHATSAPP_WEBHOOK_VERIFY_TOKEN/);
});

test("Communication centre exposes WhatsApp setup, templates, consent and controlled testing",async()=>{
 const [communications,panel]=await Promise.all([read("app/CommunicationsPanel.tsx"),read("app/WhatsAppPanel.tsx")]);
 assert.match(communications,/WhatsAppPanel/);
 assert.match(communications,/🟢 Campus WhatsApp/);
 for(const label of ["Meta connection","Templates","Consent","Test messaging","Send controlled test"])assert.match(panel,new RegExp(label));
 assert.match(panel,/disabled=\{busy\|\|!data\.canSend\|\|data\.connection\?\.status!=="connected"\}/);
 assert.match(panel,/Opted out \/ withdrawn/);
});
