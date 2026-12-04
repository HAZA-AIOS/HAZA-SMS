import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './support/assessment-fixture.mjs';
import {financialModules} from './support/financial-print-fixture.mjs';
function fixture(){
 const f=setup();f.admin();f.setAuth({userId:'teacher',activeCampusId:'campus',campuses:[{id:'campus',name:'Main'},{id:'campus2',name:'Second'}],allowedCampusIds:new Set(['campus','campus2']),permissions:new Set(['templates.view','templates.manage','templates.issue','fees.print','payroll.view'])});
 const files=new Map();f.env.BUCKET={get:async k=>files.get(k)||null,put:async(k,body,meta)=>{const bytes=new Uint8Array(await new Response(body).arrayBuffer());files.set(k,{size:bytes.length,arrayBuffer:async()=>bytes.buffer,body:new Response(bytes).body,httpMetadata:meta?.httpMetadata});},delete:async k=>files.delete(k)};
 const auth={authorize:async p=>!p||f.getAuth().permissions.has(p)?f.getAuth():null,ensureTemplatesAccess:async()=>{},requireCampusAccess:async(a,c)=>a.allowedCampusIds.has(c)?null:new Response('Denied',{status:403})};
 const load=financialModules(f.env,auth),print=load('lib/financial-document-print.ts'),catalog=load('lib/financial-document-design.ts');
 const post=body=>load('app/api/templates/financial/route.ts').POST(new Request('https://school.test/api/templates/financial',{method:'POST',headers:{origin:'https://school.test','content-type':'application/json'},body:JSON.stringify(body)}));
 return {...f,load,print,catalog,post};
}
test('two global financial starters validate and resolve for every tenant without shared school data',async()=>{
 const f=fixture();const d=f.load('lib/document-template-design.ts');assert.equal(f.catalog.financialDocumentStarters.length,2);
 for(const t of f.catalog.financialDocumentStarters){assert.doesNotThrow(()=>d.validateDesign(t.config));assert.equal(t.campus_id,null);assert.ok(t.config.fields.length<=60);}
 const a=await f.print.financialPrintTemplate(f.getAuth(),'campus','fee_voucher');
 const b=await f.print.financialPrintTemplate({...f.getAuth(),organizationId:'other',activeCampusId:'foreign',allowedCampusIds:new Set(['foreign'])},'foreign','fee_voucher');assert.equal(a.id,b.id);
 assert.equal(a.config.documentKind,'fee_voucher');assert.doesNotMatch(JSON.stringify(a.config),/The Mentor School|Sajida|PKR/);
 assert.throws(()=>d.validateDesign({...a.config,audience:'staff'}));assert.throws(()=>d.validateDesign({...a.config,bundledBackground:'https://evil.test/file'}));
});
test('fee values preserve invoice balance and identify included arrears without adding them twice',()=>{
 const f=fixture(),v=f.print.financialDocumentValues('fee_voucher',{invoice_number:'V1',total_amount:110,subtotal:100,late_fee:20,discount_amount:10,paid_amount:30,balance_amount:80},[{description:'Previous arrears',amount:40}],'USD');
 assert.equal(v.total_fee,'USD 110');assert.equal(v.arrears,'USD 40');assert.equal(v.net_payable,'USD 80');assert.equal(v.amount_words,'USD eighty only');assert.equal(v.payment_date,'');
 const legacy=f.print.financialDocumentValues('fee_voucher',{invoice_number:'LEGACY-BALANCE-X',billing_month:'LEGACY-123',total_amount:100,balance_amount:80},[],'USD');assert.equal(legacy.arrears,'USD 100');assert.equal(legacy.net_payable,'USD 80');assert.equal(legacy.billing_month,'');
 assert.equal(f.print.amountInWords(12.05,'GBP'),'GBP twelve and 05/100 only');assert.equal(f.print.amountInWords(0,'PKR'),'PKR zero only');
});
test('financial voucher prints retain every invoice item across additional sheets and escape descriptions',async()=>{
 const f=fixture();f.sql.exec("INSERT INTO organization_settings(organization_id,currency) VALUES('org','USD');");
 const items=Array.from({length:19},(_,i)=>({description:i===0?'<script>bad</script>':'Item '+i,amount:10}));
 const html=await f.print.renderFinancialDocument(f.getAuth(),'fee_voucher',{campus_id:'campus',invoice_number:'V1',student_name:'Fictional student',total_amount:190,subtotal:190,balance_amount:170,paid_amount:20,status:'partially_paid'},items);
 assert.equal((html.match(/<main class="page">/g)||[]).length,3);for(let i=1;i<19;i++)assert.ok(html.includes('Item '+i+'<'));
 assert.match(html,/USD 170/);assert.match(html,/&lt;script&gt;bad/);assert.doesNotMatch(html,/<script>bad/);assert.match(html,/Sheet 3 of 3/);assert.match(html,/fee-voucher-global-v1.png/);
});
test('payslip uses recorded totals, combined components and only recorded attendance snapshots',async()=>{
 const f=fixture();const r={id:'P1',campus_id:'campus',first_name:'Fictional',employee_number:'E1',base_salary:1000,earnings:100,deductions:50,absence_deduction:20,net_salary:1030,details_json:'{"absentDays":2}',status:'approved'};
 const v=f.print.financialDocumentValues('payslip',r,[],'EUR');assert.equal(v.gross_salary,'EUR 1,100');assert.equal(v.total_deductions,'EUR 70');assert.equal(v.net_payable,'EUR 1,030');assert.equal(v.absent_days,'2');assert.equal(v.working_days,'');assert.equal(v.present_days,'');assert.equal(v.payment_date,'');
 const html=await f.print.renderFinancialDocument(f.getAuth(),'payslip',r,[]);assert.match(html,/Allowances \/ earnings \(combined\)/);assert.match(html,/Recorded deductions \(combined\)/);assert.doesNotMatch(html,/House Allowance|Medical Allowance/);
});
test('empty background upload and positioned fields save as a scoped copy and become the print default',async()=>{
 const f=fixture(),template=structuredClone(f.catalog.financialDocumentStarters[0].config);template.title='Our fee voucher';template.fields[0].x=6;
 const form=new FormData();form.set('design',JSON.stringify(template));form.set('campusId','campus');form.set('background',new File([new Uint8Array([137,80,78,71,13,10,26,10])],'empty.png',{type:'image/png'}));
 const saved=await f.load('app/api/templates/route.ts').POST(new Request('https://school.test/api/templates',{method:'POST',headers:{origin:'https://school.test'},body:form}));assert.equal(saved.status,200,await saved.clone().text());const result=await saved.json();
 const id=result.id;assert.ok(id);const chosen=await f.post({kind:'fee_voucher',campusId:'campus',templateId:id});assert.equal(chosen.status,200,await chosen.clone().text());
 const got=await f.print.financialPrintTemplate(f.getAuth(),'campus','fee_voucher');assert.equal(got.id,id);assert.equal(got.config.fields[0].x,6);assert.ok(got.config.background);
 assert.equal((await f.print.financialPrintTemplate({...f.getAuth(),activeCampusId:'campus2'},'campus2','fee_voucher')).id,'starter:finance-fee_voucher');
 await assert.rejects(f.print.financialPrintTemplate({...f.getAuth(),organizationId:'other'},'campus','fee_voucher',id));
 assert.equal((await f.post({kind:'payslip',campusId:'campus',templateId:id})).status,403);
 assert.equal((await f.post({kind:'fee_voucher',campusId:'foreign',templateId:id})).status,403);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM fee_payments').get().n,0);
});

test('actual payslip printing and bounded record pickers enforce scope and use the configured design',async()=>{
 const f=fixture();f.sql.exec(`INSERT INTO organization_settings(organization_id,address,phone,email) VALUES('org','Inherited school road','School phone','school@example.test'); INSERT INTO campus_settings(campus_id,address,use_school_address,institution_details_json) VALUES('campus','Hidden local road',1,'{"useSchoolContact":true}'); INSERT INTO staff(id,organization_id,campus_id,employee_number,first_name,phone,designation,joined_on,created_by) VALUES('staff','org','campus','E1','Example employee','0','Teacher','2025-01-01','teacher');
 INSERT INTO payroll_periods(id,organization_id,name,period_month,starts_on,ends_on,created_by) VALUES('period','org','November 2026','2026-11','2026-11-01','2026-11-30','teacher');
 INSERT INTO payroll_items(id,organization_id,payroll_period_id,campus_id,staff_id,salary_assignment_id,base_salary,earnings,deductions,absence_deduction,net_salary) VALUES('pay','org','period','campus','staff','assign',1000,200,10,20,1170);`);
 const response=await f.load('app/api/payroll/payslips/[id]/route.ts').GET(new Request('https://school.test/api/payroll/payslips/pay'),{params:Promise.resolve({id:'pay'})});assert.equal(response.status,200);const html=await response.text();assert.match(html,/Example employee/);assert.match(html,/1,170/);assert.match(html,/payslip-global-v1.png/);assert.match(html,/Inherited school road/);assert.match(html,/School phone/);assert.doesNotMatch(html,/Hidden local road/);
 const route=f.load('app/api/templates/financial/route.ts');
 const list=await route.GET(new Request('https://school.test/api/templates/financial?kind=payslip&campusId=campus&q=Example'));assert.equal(list.status,200);assert.equal((await list.json()).records.length,1);
 assert.equal((await route.GET(new Request('https://school.test/api/templates/financial?kind=payslip&campusId=campus2'))).status,403);
 f.setAuth({personalStaff:true,linkedStaffId:'someone-else'});
 assert.equal((await f.load('app/api/payroll/payslips/[id]/route.ts').GET(new Request('https://school.test/api/payroll/payslips/pay'),{params:Promise.resolve({id:'pay'})})).status,404);
});
