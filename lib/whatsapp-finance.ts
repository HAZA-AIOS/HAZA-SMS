import { env } from "cloudflare:workers";

export type FinancialWhatsAppEvent =
  | "fee_voucher"
  | "payment_receipt"
  | "fee_due_reminder"
  | "fee_overdue_reminder";

export async function queueFinancialWhatsApp(input: {
  organizationId: string;
  campusId: string;
  eventCode: FinancialWhatsAppEvent;
  studentId: string;
  invoiceId?: string;
  paymentId?: string;
  amount: number;
  dueOn?: string;
  referenceNumber: string;
  documentPath?: string;
  userId: string;
}) {
  // The legacy WABA and its template/consent registers belong to Main only.
  // Branch financial events never enter this queue; use explicitly configured campus messaging.
  const main=await env.DB.prepare("SELECT id FROM campuses WHERE id=?1 AND organization_id=?2 AND is_main=1 AND status='active'").bind(input.campusId,input.organizationId).first();
  if(!main)return;
  const recipient = await env.DB.prepare(
    `SELECT g.id guardian_id,wc.id consent_id,wc.phone_number
     FROM student_guardians sg
     JOIN guardians g ON g.id=sg.guardian_id AND g.organization_id=?2 AND g.status='active'
     LEFT JOIN whatsapp_consents wc ON wc.organization_id=?2 AND wc.subject_type='guardian'
       AND wc.subject_id=g.id AND wc.status='opted_in'
     WHERE sg.student_id=?1
     ORDER BY CASE WHEN wc.id IS NOT NULL THEN 0 ELSE 1 END,sg.is_primary DESC,sg.receives_financial DESC
     LIMIT 1`,
  ).bind(input.studentId, input.organizationId).first<{guardian_id:string;consent_id:string|null;phone_number:string|null}>();
  const template = await env.DB.prepare(
    "SELECT t.id FROM whatsapp_templates t WHERE t.organization_id=?1 AND t.template_key=?2 AND t.enabled=1 AND t.meta_status='approved' LIMIT 1",
  ).bind(input.organizationId, input.eventCode === "fee_due_reminder" || input.eventCode === "fee_overdue_reminder" ? "fee_voucher" : input.eventCode).first<{id:string}>();
  const rule = await env.DB.prepare(
    "SELECT enabled,auto_queue FROM whatsapp_financial_rules WHERE organization_id=?1 AND (campus_id=?2 OR campus_id IS NULL) AND event_code=?3 ORDER BY campus_id IS NOT NULL DESC LIMIT 1",
  ).bind(input.organizationId,input.campusId,input.eventCode).first<{enabled:number;auto_queue:number}>();
  const reason = !rule?.enabled ? "Automation rule is disabled." : !rule.auto_queue ? "Review required before queueing." : !recipient?.consent_id ? "Primary guardian has no active WhatsApp consent." : !template?.id ? "No enabled Meta-approved template." : null;
  await env.DB.prepare(
    `INSERT OR IGNORE INTO whatsapp_financial_queue
     (id,organization_id,campus_id,event_code,student_id,guardian_id,invoice_id,payment_id,template_id,consent_id,phone_number,amount,due_on,reference_number,document_path,status,block_reason,created_by)
     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)`,
  ).bind(crypto.randomUUID(),input.organizationId,input.campusId,input.eventCode,input.studentId,recipient?.guardian_id||null,input.invoiceId||null,input.paymentId||null,template?.id||null,recipient?.consent_id||null,recipient?.phone_number||null,Math.round(input.amount),input.dueOn||null,input.referenceNumber,input.documentPath||null,reason?"blocked":"ready",reason,input.userId).run();
}
