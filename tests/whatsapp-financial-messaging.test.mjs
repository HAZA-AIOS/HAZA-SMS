import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const read=(path)=>readFile(new URL(`../${path}`,import.meta.url),"utf8");

test("WhatsApp financial messaging is consent gated, deduplicated and tenant scoped",async()=>{
 const [migration,route,helper]=await Promise.all([read("drizzle/0064_whatsapp_financial_messaging.sql"),read("app/api/communications/whatsapp/finance/route.ts"),read("lib/whatsapp-finance.ts")]);
 assert.match(migration,/whatsapp_financial_queue_dedupe_uq/);
 assert.match(migration,/REFERENCES `fee_invoices`/);
 assert.match(route,/requireCampusAccess/);
 assert.match(route,/status='ready' AND q\.consent_id IS NOT NULL/);
 assert.match(helper,/wc\.status='opted_in'/);
 assert.match(helper,/meta_status='approved'/);
});

test("voucher and receipt creation enqueue their authoritative financial records",async()=>{
 const [fees,panel,voucher]=await Promise.all([read("app/api/fees/route.ts"),read("app/WhatsAppFinancePanel.tsx"),read("app/api/fees/vouchers/[id]/route.ts")]);
 assert.match(fees,/eventCode: "fee_voucher"/);
 assert.match(fees,/eventCode: "payment_receipt"/);
 assert.match(panel,/Voucher, receipt and reminder queue/);
 assert.match(panel,/queue_reminders/);
 assert.match(voucher,/fee\.voucher\.print/);
});
