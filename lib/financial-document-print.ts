import {effectiveInstitutionDetails,readInstitutionDetails} from "./institution-profile";
import {env} from "cloudflare:workers";
import type {AuthzContext} from "./authorization";
import {findTemplate,TemplateError} from "./document-template-access";
import {ensureDocumentTemplates} from "./document-template-schema";
import {officialTemplateImages} from "./document-template-values";
import {financialDocumentStarters,type FinancialDocumentKind} from "./financial-document-design";
import {renderTemplate} from "./document-template-render";
import {documentText as esc,type TemplateDesign} from "./document-template-design";
import {loadReportIdentity,reportMoney} from "./report-identity";

export async function ensureFinancialDocumentDefaults(){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS financial_document_defaults(
    organization_id TEXT NOT NULL,campus_id TEXT NOT NULL DEFAULT '',document_kind TEXT NOT NULL,
    template_id TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at INTEGER NOT NULL DEFAULT (unixepoch()*1000),
    PRIMARY KEY(organization_id,campus_id,document_kind))`).run();
}
export async function financialPrintTemplate(auth:AuthzContext,campus:string,kind:FinancialDocumentKind,explicit=""){
  await ensureDocumentTemplates(env.DB);await ensureFinancialDocumentDefaults();
  let id=explicit;
  if(!id){const row=await env.DB.prepare("SELECT template_id FROM financial_document_defaults WHERE organization_id=?1 AND document_kind=?2 AND campus_id IN ('',?3) ORDER BY campus_id=?3 DESC LIMIT 1").bind(auth.organizationId,kind,campus).first<{template_id:string}>();id=row?.template_id||"";}
  let t;
  if(id){try{t=await findTemplate(auth,id);}catch(e){if(explicit)throw e;}}
  t=t||financialDocumentStarters.find(t=>t.config.documentKind===kind)!;
  if(t.config.documentKind!==kind||(t.campus_id&&t.campus_id!==campus))throw new TemplateError("Choose a matching financial design in this campus.",403);
  return t;
}
export function amountInWords(value:number,currency:string){
  if(!Number.isFinite(value)||Math.abs(value)>999999999999)return "";
  const small=["zero","one","two","three","four","five","six","seven","eight","nine","ten","eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen"],tens=["","","twenty","thirty","forty","fifty","sixty","seventy","eighty","ninety"];
  const words=(n:number):string=>{if(n<20)return small[n];if(n<100)return tens[Math.floor(n/10)]+(n%10?" "+small[n%10]:"");if(n<1000)return small[Math.floor(n/100)]+" hundred"+(n%100?" "+words(n%100):"");for(const [v,label] of [[1e9,"billion"],[1e6,"million"],[1e3,"thousand"]] as const)if(n>=v)return words(Math.floor(n/v))+" "+label+(n%v?" "+words(n%v):"");return "";};
  const cents=Math.round(Math.abs(value)*100),whole=Math.floor(cents/100),part=cents%100;
  return [currency,value<0?"minus":"",words(whole),part?"and "+String(part).padStart(2,"0")+"/100":"","only"].filter(Boolean).join(" ");
}
type Line={description:string;amount:number};
export function financialDocumentValues(kind:FinancialDocumentKind,r:Record<string,unknown>,items:Line[],currency:string){
  const money=(v:unknown)=>reportMoney(v,currency),number=(key:string)=>Number(r[key]||0);
  const common:Record<string,string>={name:String(r.student_name||[r.first_name,r.last_name].filter(Boolean).join(" ")),number:String(r.admission_number||r.employee_number||""),guardian:String(r.guardian||r.father_name||""),record_id:String(r.admission_number||r.employee_number||""),class:String(r.class_name||""),section:String(r.section_name||""),designation:String(r.designation||""),department:String(r.department||""),currency};
  if(kind==="fee_voucher"){
    const legacy=String(r.invoice_number||"").startsWith("LEGACY-BALANCE-");
    const arrears=items.filter(i=>/arrear|previous balance|carry.?forward|opening balance/i.test(i.description)).reduce((n,i)=>n+i.amount,0);
    return {...common,voucher_number:String(r.invoice_number||""),serial:String(r.invoice_number||""),issue_date:String(r.issued_on||""),due_date:String(r.due_on||""),billing_month:/^LEGACY-/i.test(String(r.billing_month||""))?"":String(r.billing_month||""),total_fee:money(r.total_amount),arrears:legacy?money(r.total_amount):items.length?money(arrears):"",discount:money(r.discount_amount),net_payable:money(r.balance_amount),amount_words:amountInWords(number("balance_amount"),currency),amount_paid:money(r.paid_amount),payment_status:String(r.status||""),payment_date:String(r.latest_payment_date||""),bank_details:[r.print_bank,r.print_account_title,r.print_account,r.print_iban].filter(Boolean).join(" · ")};
  }
  let details:Record<string,unknown>={};try{details=JSON.parse(String(r.details_json||"{}"));}catch{}
  const snapshot=(...keys:string[])=>{for(const key of keys)if(details[key]!==null&&details[key]!==undefined)return String(details[key]);return "";};
  return {...common,voucher_number:String(r.payslip_number||r.id||""),serial:String(r.payslip_number||r.id||""),billing_month:String(r.period_name||""),payment_date:String(r.latest_payment_date||""),pay_method:String(r.payment_method||""),gross_salary:money(number("base_salary")+number("earnings")),total_deductions:money(number("deductions")+number("absence_deduction")),net_payable:money(r.net_salary),amount_words:amountInWords(number("net_salary"),currency),payment_status:String(r.status||""),working_days:snapshot("workingDays","working_days"),present_days:snapshot("presentDays","attendedDays"),absent_days:snapshot("absentDays"),leave_days:snapshot("leaveDays"),overtime_hours:snapshot("overtimeHours"),amount_paid:money(r.amount_paid)};
}
const padded=(rows:Line[],count:number)=>[...rows,...Array.from({length:Math.max(0,count-rows.length)},()=>({description:"",amount:NaN}))];
const table=(head:string,rows:Line[],currency:string)=>'<table class="financial-lines"><thead><tr><th>'+esc(head)+'</th><th>Amount</th></tr></thead><tbody>'+rows.map(r=>'<tr style="height:'+100/(rows.length+1)+'%"><td>'+esc(r.description)+'</td><td>'+esc(reportMoney(r.amount,currency))+'</td></tr>').join("")+'</tbody></table>';
export async function renderFinancialDocument(auth:AuthzContext,kind:FinancialDocumentKind,r:Record<string,unknown>,items:Line[],templateId=""){
  const campus=String(r.campus_id),t=await financialPrintTemplate(auth,campus,kind,templateId),identity=await loadReportIdentity(env.DB,auth.organizationId,campus);
  // Preserve the voucher's configured contact and bank inheritance.
  if(kind==="fee_voucher"){identity.address=String(r.campus_address||r.school_address||identity.address);identity.phone=String(r.school_phone??identity.phone);}
  const settings=await env.DB.prepare(`SELECT os.tagline,os.address school_address,os.phone,os.email,os.website,cs.address campus_address,cs.use_school_address,cs.institution_details_json campus_details
    FROM organization_settings os LEFT JOIN campus_settings cs ON cs.campus_id=?2 WHERE os.organization_id=?1`).bind(auth.organizationId,campus).first<Record<string,unknown>>();
  if(settings){
    const contact=effectiveInstitutionDetails({phone:String(settings.phone||""),email:String(settings.email||""),website:String(settings.website||"")},readInstitutionDetails(settings.campus_details));
    identity.address=String((settings.use_school_address===0?settings.campus_address:settings.school_address)||"");
    identity.phone=contact.phone||"";identity.email=contact.email||"";identity.website=contact.website||"";
  }
  const values={...identity,tagline:String(settings?.tagline||""),...financialDocumentValues(kind,r,items,identity.currency)};
  const originals=await officialTemplateImages(auth,campus,t.config,String(r.photo_asset_id||"")),images:Record<string,string>={};
  for(const [slot,asset] of Object.entries(originals)){const obj=await env.BUCKET.get(asset.key);if(!obj)continue;if(obj.size>10*1024*1024)throw new TemplateError("An official image exceeds 10 MB.");let bin="";for(const b of new Uint8Array(await obj.arrayBuffer()))bin+=String.fromCharCode(b);images[slot]="data:"+asset.type+";base64,"+btoa(bin);}
  images.logo ||= identity.logo || "/api/configuration/branding?campusId="+encodeURIComponent(campus);
  if(t.config.background)images.background="/api/templates/financial?"+new URLSearchParams({mode:"background",kind,campusId:campus,templateId:t.id});
  let lines=items;
  if(kind==="fee_voucher")lines=items.length?[...items,...(Number(r.late_fee)?[{description:"Late fee",amount:Number(r.late_fee)}]:[]),...(Number(r.discount_amount)?[{description:"Discount / concession",amount:-Number(r.discount_amount)}]:[])]:[{description:"Recorded invoice total (item detail unavailable)",amount:Number(r.total_amount||0)}];
  const earnings=[{description:"Basic salary",amount:Number(r.base_salary||0)},{description:"Allowances / earnings (combined)",amount:Number(r.earnings||0)}];
  const deductions=[{description:"Recorded deductions (combined)",amount:Number(r.deductions||0)},{description:"Absence deduction",amount:Number(r.absence_deduction||0)}];
  // Continue onto additional complete sheets instead of dropping long item lists.
  const chunks=kind==="fee_voucher"?Math.max(1,Math.ceil(lines.length/8)):1,pages=[];
  for(let page=0;page<chunks;page++){
    const pageValues={...values,fee_items_html:table("Fee head",padded(lines.slice(page*8,(page+1)*8),8),identity.currency),earnings_table_html:table("Earning head",padded(earnings,6),identity.currency),deductions_table_html:table("Deduction head",padded(deductions,6),identity.currency)};
    const html=renderTemplate(t.config,pageValues,images,false);pages.push(html.slice(html.indexOf('<main class="page">'),html.indexOf('</main>')+7).replace('</main>',`<div class="financial-page-count">Sheet ${page+1} of ${chunks}</div></main>`));
  }
  const shell=renderTemplate(t.config,values,images,false),start=shell.indexOf('<main class="page">'),end=shell.indexOf('</main>')+7;
  return shell.slice(0,start)+pages.join("")+shell.slice(end).replace('</body>','<style>.page{height:'+(t.config.orientation==="portrait"?"297mm":"210mm")+';break-after:page}.page:last-of-type{break-after:auto}.financial-page-count{position:absolute;bottom:1%;right:3%;font-size:7pt}.financial-lines{height:100%;background:#fffdf4}.financial-lines td,.financial-lines th{background:#fffdf4;color:#10243b}.financial-lines th:first-child{width:65%}.financial-lines th{background:#073955!important;color:white!important}.placed:has(.financial-lines){overflow:visible}.placed .financial-lines{font-size:inherit!important}@media print{.financial-lines th{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></body>');
}
