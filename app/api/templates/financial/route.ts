import {env} from "cloudflare:workers";
import {authorize} from "../../../../lib/authorization";
import {requireSameOrigin} from "../../../../lib/security";
import {templateAuth,scopeCampus,templateJson,templateFailure,TemplateError,findTemplate} from "../../../../lib/document-template-access";
import {ensureFinancialDocumentDefaults,financialPrintTemplate} from "../../../../lib/financial-document-print";
import type {FinancialDocumentKind} from "../../../../lib/financial-document-design";
async function access(kind:string,campus:string){
  if(!["fee_voucher","payslip"].includes(kind))throw new TemplateError("Choose a voucher or payslip.");
  const auth=await authorize(kind==="fee_voucher"?"fees.print":"payroll.view");
  if(!auth||auth.personalParent||auth.personalStudent||auth.personalStaff)throw new TemplateError("Financial printing access is required.",403);
  scopeCampus(auth,campus,true);return auth;
}
export async function GET(request:Request){
  try{
    const p=new URL(request.url).searchParams,kind=p.get("kind")||"",campus=p.get("campusId")||"",auth=await access(kind,campus);
    if(p.get("mode")==="background"){
      const t=await financialPrintTemplate(auth,campus,kind as FinancialDocumentKind,p.get("templateId")||"");
      if(!t.config.background)throw new TemplateError("Background unavailable.",404);
      const obj=await env.BUCKET.get(t.config.background);if(!obj)throw new TemplateError("Background unavailable.",404);
      return new Response(obj.body as unknown as ReadableStream,{headers:{"content-type":obj.httpMetadata?.contentType||"image/png","cache-control":"private, no-store","x-content-type-options":"nosniff","content-security-policy":"sandbox"}});
    }
    const q=(p.get("q")||"").slice(0,120),offset=Math.max(0,Math.min(100000,Number(p.get("offset"))||0));
    const query=kind==="fee_voucher"?`SELECT i.id,i.invoice_number number,trim(s.first_name||' '||coalesce(s.last_name,'')) name,i.billing_month period FROM fee_invoices i JOIN students s ON s.id=i.student_id AND s.organization_id=i.organization_id WHERE i.organization_id=?1 AND i.campus_id=?2 AND i.status!='void' AND (?3='' OR instr(lower(i.invoice_number||' '||s.first_name||' '||coalesce(s.last_name,'')||' '||s.admission_number),lower(?3))>0) ORDER BY i.issued_on DESC,i.id LIMIT 26 OFFSET ?4`:
      `SELECT i.id,s.employee_number number,trim(s.first_name||' '||coalesce(s.last_name,'')) name,p.name period FROM payroll_items i JOIN payroll_periods p ON p.id=i.payroll_period_id AND p.organization_id=i.organization_id JOIN staff s ON s.id=i.staff_id AND s.organization_id=i.organization_id WHERE i.organization_id=?1 AND i.campus_id=?2 AND (?3='' OR instr(lower(s.employee_number||' '||s.first_name||' '||coalesce(s.last_name,'')||' '||p.name),lower(?3))>0) ORDER BY p.ends_on DESC,s.first_name,i.id LIMIT 26 OFFSET ?4`;
    const rows=await env.DB.prepare(query).bind(auth.organizationId,campus,q,offset).all();return templateJson({records:rows.results.slice(0,25),hasMore:rows.results.length>25});
  }catch(e){return templateFailure(e);}
}
export async function POST(request:Request){
  try{
    const blocked=requireSameOrigin(request);if(blocked)return blocked;
    const b=await request.json(),auth=await templateAuth("templates.manage"),campus=scopeCampus(auth,String(b.campusId||""));
    if(!["fee_voucher","payslip"].includes(b.kind))throw new TemplateError("Choose a voucher or payslip.");
    if(!auth.permissions.has(b.kind==="fee_voucher"?"fees.print":"payroll.view"))throw new TemplateError("Financial printing access is required.",403);
    const t=await findTemplate(auth,String(b.templateId||""));
    if(t.config.documentKind!==b.kind||(t.campus_id&&t.campus_id!==campus))throw new TemplateError("Choose a matching template in its campus.",403);
    await ensureFinancialDocumentDefaults();
    await env.DB.batch([env.DB.prepare(`INSERT INTO financial_document_defaults(organization_id,campus_id,document_kind,template_id,updated_by) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(organization_id,campus_id,document_kind) DO UPDATE SET template_id=excluded.template_id,updated_by=excluded.updated_by,updated_at=unixepoch()*1000`).bind(auth.organizationId,campus,b.kind,t.id,auth.userId),env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES(?1,?2,?3,?4,'financial.template.default','document_template',?5,'success')").bind(crypto.randomUUID(),auth.organizationId,campus||null,auth.userId,t.id)]);
    return templateJson({ok:true});
  }catch(e){return templateFailure(e);}
}
