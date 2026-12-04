import type {TemplateDesign,DesignField} from "./document-template-design";
export type FinancialDocumentKind="fee_voucher"|"payslip";
export const financialDocumentFields=[
  ["tagline","School slogan"],["voucher_number","Voucher / payslip number"],["due_date","Voucher due date"],["billing_month","Billing / payroll month"],
  ["record_id","Student / employee ID"],["total_fee","Billed amount"],["arrears","Arrears included in voucher"],["discount","Discount / concession"],
  ["net_payable","Net payable"],["amount_words","Amount in words"],["amount_paid","Amount paid / credited"],["payment_date","Latest payment date"],
  ["payment_status","Payment status"],["pay_method","Payment method"],["gross_salary","Gross earnings"],["total_deductions","Total deductions"],
  ["working_days","Working days (recorded snapshot)"],["present_days","Present days (recorded snapshot)"],["absent_days","Absent days (recorded snapshot)"],
  ["leave_days","Leave days (recorded snapshot)"],["overtime_hours","Overtime hours (recorded snapshot)"],["currency","Currency"],
  ["fee_items","Invoice fee items table"],["earnings_table","Payroll earnings table"],["deductions_table","Payroll deductions table"],
  ["bank_details","Campus bank instructions"],
] as const;
let n=0;
const field=(key:string,x:number,y:number,width:number,height:number,fontSize=9,text="",color="#10243b",bold=true):DesignField=>({id:"finance-"+(++n),key,label:(text||key).slice(0,100),text,x,y,width,height,fontSize,color,bold,align:"left"});
const txt=(text:string,x:number,y:number,w:number,h:number,size=9,color="#10243b",bold=true)=>field("text",x,y,w,h,size,text,color,bold);
const common=()=>[
  field("logo",5,1,16,11),field("school",25,1.2,71,4.1,30),field("tagline",39,5.4,29,2.2,12,"","#ffffff"),
  txt("{{campus}} · {{address}}",26,8.6,70,1.8,7.5),field("phone",27,10.4,12,1.9,7.5),field("website",45,10.4,19,1.9,7.5),field("email",71,10.4,26,1.9,7.5),
];
const base=(kind:FinancialDocumentKind,title:string):TemplateDesign=>({documentKind:kind,title,originName:kind==="fee_voucher"?"fee voucher.webp":"Pay Slip.webp",category:"Financial documents",audience:kind==="fee_voucher"?"student":"staff",orientation:"portrait",language:"en",header:"artwork",fontFamily:"Arial",bodyFontSize:10,margin:0,body:"",fields:[],signatures:["accounts_signature","principal_signature","official_stamp"],customFields:[],prefix:kind==="fee_voucher"?"FEE":"PAY",bundledBackground:"/template-artwork/"+(kind==="fee_voucher"?"fee-voucher":"payslip")+"-global-v1.png"});
const voucher=base("fee_voucher","Student fee voucher");
voucher.fields=[...common(),
  txt("STUDENT FEE VOUCHER",19,14.8,65,3.8,20,"#ffffff"),
  txt("Voucher: {{voucher_number}}",4,21.3,35,1.9,7.5),txt("Issue date: {{issue_date}}",44,21.3,26,1.9,8),txt("Due: {{due_date}}",73,21.3,23,1.9,8),
  txt("STUDENT INFORMATION",9,25.6,34,2,11,"#ffffff"),
  ...[["Student name","name"],["Father / guardian","guardian"],["Admission no.","number"],["Student ID","record_id"]].flatMap(([label,key],i)=>[txt(label,4,29.5+i*2.62,16,2.2,9.5),field(key,22.5,29.5+i*2.62,26,2.2,9.5)]),
  ...[["Class","class"],["Section","section"],["Month","billing_month"]].flatMap(([label,key],i)=>[txt(label,53,29.5+i*3.2,8,2.3,9.5),field(key,63,29.5+i*3.2,15,2.3,9.5)]),field("photo",80.3,27.5,16.2,13.1),
  txt("FEE DETAILS",8,44,34,2.3,11,"#ffffff"),txt("SUMMARY / PAYMENT DETAILS",58,44,39,2.3,10,"#ffffff"),field("fee_items",3.3,47.1,45,19.2,8.5),
  ...[["Billed amount","total_fee"],["Included arrears","arrears"],["Discount","discount"]].flatMap(([label,key],i)=>[txt(label,55,47.7+i*2.6,20,2.2,9.5),field(key,77,47.7+i*2.6,19,2.2,9.5)]),
  txt("Net payable",55,55.7,20,2.3,10,"#ffffff"),field("net_payable",77,55.7,19,2.3,10,"","#ffffff"),
  txt("Amount in words:\n{{amount_words}}",55,60.5,40,5.5,10),txt("PAYMENT INSTRUCTIONS / NOTES",7,69.6,35,2.2,10,"#ffffff"),
  txt("Please pay before the due date.\nKeep this voucher for your record.\nThis is a computer-generated voucher.\n{{bank_details}}",6,73,34,7.5,8.5),
  txt("Accounts Office",45,78.4,17,1.8,9),field("official_stamp",63,71.3,15,9),txt("Parent Signature",80,78.4,17,1.8,9),
  txt("RECEIPT (SCHOOL COPY)",39,83.2,23,1.6,8,"#ffffff"),field("logo",3,86.3,8.5,7),field("school",14,87.2,25,2.7,12),txt("Student Fee Receipt",14,90,25,2,10),
  txt("Voucher: {{voucher_number}}\nStudent: {{name}}\nPaid / credited: {{amount_paid}}\nDate: {{payment_date}}",44,86.5,34,8,8.5),
  txt("Paid status",83,87,14,1.8,9,"#ffffff"),field("payment_status",85,90,12,2.2,9),
];
const payslip=base("payslip","Employee payslip");
payslip.fields=[...common(),txt("EMPLOYEE PAYSLIP",23,13.7,57,3.4,20,"#ffffff"),
  txt("Payslip: {{voucher_number}}",4,19.1,29,1.6,7),txt("Payroll month: {{billing_month}}",35,19.1,31,1.6,8),txt("Paid date: {{payment_date}}",69,19.1,27,1.6,8),
  txt("EMPLOYEE INFORMATION",8,22.8,35,2.1,10,"#ffffff"),
  txt("Employee: {{name}}\nEmployee ID: {{number}}\nFather / husband: {{guardian}}\nDesignation: {{designation}}",5,26,43,7.6,9),
  txt("Department: {{department}}\nPay method: {{pay_method}}\nCampus: {{campus}}",53,26,27,7.4,9),field("photo",83.2,23.6,12.2,9.8),
  txt("EARNINGS",8,35.5,31,2,11,"#ffffff"),txt("DEDUCTIONS",56,35.5,35,2,11,"#ffffff"),
  field("earnings_table",3.9,38.6,43.9,15.3,9),field("deductions_table",52.4,38.6,43.9,14.8,9),
  txt("Gross earnings",5,54.3,21,2,10,"#ffffff"),field("gross_salary",27,54.3,20,2,10,"","#ffffff"),
  txt("Total deductions",54,54,23,2.1,10,"#ffffff"),field("total_deductions",77,54,19,2.1,10,"","#ffffff"),
  txt("SALARY\nSUMMARY",8.5,60.5,15,4,13,"#ffffff"),txt("Gross salary",30,60.4,14,1.6,9,"#ffffff"),txt("Total deductions",53,60.4,18,1.6,9,"#ffffff"),txt("Net payable",80,60.4,14,1.6,9),
  field("gross_salary",28,63.1,19,2,10),field("total_deductions",53,63.1,19,2,10),field("net_payable",76,63.1,21,2,10,"","#ffffff"),
  txt("Amount in words: {{amount_words}}",8,67.4,88,2.1,9),txt("ATTENDANCE / PAYROLL INFORMATION",8,71.1,44,2,10,"#ffffff"),
  ...[["Working days","working_days"],["Present days","present_days"],["Absent days","absent_days"],["Leaves","leave_days"],["Overtime hours","overtime_hours"]].map(([label,key],i)=>txt(label+"\n{{"+key+"}}",4+i*18.5,73.6,17,3.3,8.5)),
  txt("NOTES",8,78.7,18,2,10,"#ffffff"),txt("This is a computer-generated payslip.\nPlease contact the accounts office for any discrepancy.\nCurrency: {{currency}} · Status: {{payment_status}}",6,81,88,4.4,9),
  txt("Employee signature",5,91.5,22,2.2,9),field("official_stamp",32,87.2,15,7),field("accounts_signature",53,87.6,20,3.1),txt("Accounts Office",53,91.5,20,2.2,9),field("principal_signature",77,87.6,19,3.1),txt("Principal",77,91.5,19,2.2,9),
];
export const financialDocumentStarters=[voucher,payslip].map(config=>({id:"starter:finance-"+config.documentKind,revision:3,campus_id:null,archived_at:null,config}));
export const financialBackgrounds=new Set(financialDocumentStarters.map(t=>t.config.bundledBackground!));
