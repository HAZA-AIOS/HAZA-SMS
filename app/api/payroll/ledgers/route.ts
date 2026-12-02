import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import { requireSameOrigin } from "../../../../lib/security";
import { ensurePayrollCashAccountSchema } from "../../../../lib/finance-cash";
export const dynamic = "force-dynamic";
const clean=(v:unknown,n=500)=>String(v??"").trim().slice(0,n), validDate=/^\d{4}-\d{2}-\d{2}$/;
export async function GET(){
 const auth=await authorize("payroll.view"); if(!auth)return Response.json({error:"Permission denied."},{status:403});
 await ensurePayrollCashAccountSchema();
 const campusId=auth.activeCampusId??(auth.organizationWide?null:auth.campuses[0]?.id??"");
 const [balances,payments,advances,recoveries,deductions,accounts]=await Promise.all([
  env.DB.prepare(`SELECT i.id payroll_item_id,i.staff_id,i.campus_id,i.payroll_period_id,i.base_salary,i.earnings,i.deductions,i.absence_deduction,i.net_salary,s.employee_number,s.first_name,s.last_name,s.designation,p.name payroll_name,p.period_month,i.details_json,coalesce(json_extract(i.details_json,'$.legacyOpeningBalance.sourcePeriod'),'') source_period,coalesce(json_extract(i.details_json,'$.legacyOpeningBalance.sourceReference'),'') source_reference,coalesce(json_extract(i.details_json,'$.legacyOpeningBalance.sourceGross'),0) source_gross_amount,coalesce(json_extract(i.details_json,'$.legacyOpeningBalance.sourcePaid'),0) source_paid_amount,coalesce(sum(x.amount),0) paid_amount,max(x.payment_date) last_payment_date,i.net_salary-coalesce(sum(x.amount),0) payable_amount FROM payroll_items i JOIN payroll_periods p ON p.id=i.payroll_period_id JOIN staff s ON s.id=i.staff_id LEFT JOIN payroll_payments x ON x.payroll_item_id=i.id AND x.organization_id=i.organization_id WHERE i.organization_id=?1 AND p.status='approved' AND (?2 IS NULL OR i.campus_id=?2) GROUP BY i.id ORDER BY p.period_month DESC,s.first_name`).bind(auth.organizationId,campusId).all(),
  env.DB.prepare(`SELECT x.*,s.employee_number,s.first_name,s.last_name,p.name payroll_name FROM payroll_payments x JOIN staff s ON s.id=x.staff_id JOIN payroll_items i ON i.id=x.payroll_item_id JOIN payroll_periods p ON p.id=i.payroll_period_id WHERE x.organization_id=?1 AND (?2 IS NULL OR x.campus_id=?2) ORDER BY x.payment_date DESC,x.created_at DESC LIMIT 100`).bind(auth.organizationId,campusId).all(),
  env.DB.prepare(`SELECT a.*,s.employee_number,s.first_name,s.last_name,s.father_name,s.department,s.designation FROM staff_advances a JOIN staff s ON s.id=a.staff_id WHERE a.organization_id=?1 AND (?2 IS NULL OR a.campus_id=?2) ORDER BY a.status,a.issued_on DESC`).bind(auth.organizationId,campusId).all(),
  env.DB.prepare(`SELECT r.*,fa.name financial_account_name,a.staff_id,s.first_name,s.last_name,s.employee_number FROM staff_advance_recoveries r JOIN staff_advances a ON a.id=r.advance_id AND a.organization_id=r.organization_id JOIN staff s ON s.id=a.staff_id LEFT JOIN financial_accounts fa ON fa.id=r.financial_account_id AND fa.organization_id=r.organization_id WHERE r.organization_id=?1 AND (?2 IS NULL OR a.campus_id=?2) ORDER BY r.recovered_on DESC,r.created_at DESC`).bind(auth.organizationId,campusId).all(),
  env.DB.prepare(`SELECT d.*,s.employee_number,s.first_name,s.last_name,s.designation FROM staff_deduction_balances d JOIN staff s ON s.id=d.staff_id WHERE d.organization_id=?1 AND (?2 IS NULL OR d.campus_id=?2) ORDER BY d.status,d.opened_on DESC`).bind(auth.organizationId,campusId).all(),
  env.DB.prepare(`SELECT id,name,account_type FROM financial_accounts WHERE organization_id=?1 AND (?2 IS NULL OR campus_id IS NULL OR campus_id=?2) AND status='active' AND account_type IN ('cash','bank') ORDER BY account_type,name`).bind(auth.organizationId,campusId).all()
 ]);
 return Response.json({balances:balances.results,payments:payments.results,advances:advances.results,recoveries:recoveries.results,deductions:deductions.results,accounts:accounts.results},{headers:{"cache-control":"private, no-store"}});
}
export async function POST(request:Request){
 const same=requireSameOrigin(request);if(same)return same;const auth=await authorize("payroll.configure");if(!auth)return Response.json({error:"Permission denied."},{status:403});
 await ensurePayrollCashAccountSchema();
 const b=await request.json().catch(()=>null) as Record<string,unknown>|null,action=clean(b?.action,30),amount=Number(b?.amount),on=clean(b?.date,10),staffId=clean(b?.staffId,80);
 if(!["import_legacy_balance","record_collective_payment"].includes(action)&&(!Number.isFinite(amount)||amount<=0||!validDate.test(on)))return Response.json({error:"Enter a valid positive amount and date."},{status:400});
 if(action==="update_payment"){
  const id=clean(b?.id,80),payment=await env.DB.prepare(`SELECT x.id,x.payroll_item_id,x.campus_id,i.net_salary FROM payroll_payments x JOIN payroll_items i ON i.id=x.payroll_item_id WHERE x.id=?1 AND x.organization_id=?2`).bind(id,auth.organizationId).first<{id:string;payroll_item_id:string;campus_id:string;net_salary:number}>();
  if(!payment)return Response.json({error:"Payment not found."},{status:404});
  const other=await env.DB.prepare("SELECT coalesce(sum(amount),0) total FROM payroll_payments WHERE payroll_item_id=?1 AND organization_id=?2 AND id<>?3").bind(payment.payroll_item_id,auth.organizationId,id).first<{total:number}>(), maximum=Number(payment.net_salary)-Number(other?.total||0);
  if(amount>maximum)return Response.json({error:"Payment exceeds the remaining payslip balance."},{status:409});
  const accountId=clean(b?.financialAccountId,100),account=await env.DB.prepare("SELECT id FROM financial_accounts WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND account_type IN ('cash','bank') AND status='active'").bind(accountId,auth.organizationId,payment.campus_id).first();if(!account)return Response.json({error:"Select an active cash or bank account for this salary payment."},{status:400});
  const total=Number(other?.total||0)+amount,status=total>=Number(payment.net_salary)?"paid":total>0?"partial":"approved";
  await env.DB.batch([env.DB.prepare("UPDATE payroll_payments SET amount=?1,payment_date=?2,payment_method=?3,financial_account_id=?4,reference_no=?5,notes=?6 WHERE id=?7 AND organization_id=?8").bind(amount,on,clean(b?.method,30)||"cash",accountId,clean(b?.reference,80)||null,clean(b?.notes)||null,id,auth.organizationId),env.DB.prepare("UPDATE payroll_items SET status=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3").bind(status,payment.payroll_item_id,auth.organizationId),env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'payroll.payment.update','payroll_payment',?5,'success')").bind(crypto.randomUUID(),auth.organizationId,payment.campus_id,auth.userId,id)]);return Response.json({ok:true});
 }
 if(action==="record_payment"){
  const itemId=clean(b?.payrollItemId,80),item=await env.DB.prepare(`SELECT i.id,i.staff_id,i.campus_id,i.net_salary-coalesce((SELECT sum(amount) FROM payroll_payments WHERE payroll_item_id=i.id AND organization_id=i.organization_id),0) payable FROM payroll_items i WHERE i.id=?1 AND i.organization_id=?2`).bind(itemId,auth.organizationId).first<{id:string;staff_id:string;campus_id:string;payable:number}>();
  if(!item||amount>Number(item.payable))return Response.json({error:"Payment exceeds the outstanding payslip balance."},{status:409});
  const accountId=clean(b?.financialAccountId,100),account=await env.DB.prepare("SELECT id FROM financial_accounts WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND account_type IN ('cash','bank') AND status='active'").bind(accountId,auth.organizationId,item.campus_id).first();if(!account)return Response.json({error:"Select an active cash or bank account for this salary payment."},{status:400});
  const id=crypto.randomUUID();await env.DB.batch([env.DB.prepare(`INSERT INTO payroll_payments (id,organization_id,campus_id,payroll_item_id,staff_id,amount,payment_date,payment_method,financial_account_id,reference_no,notes,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)`).bind(id,auth.organizationId,item.campus_id,item.id,item.staff_id,amount,on,clean(b?.method,30)||"cash",accountId,clean(b?.reference,80)||null,clean(b?.notes)||null,auth.userId),env.DB.prepare(`UPDATE payroll_items SET status=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3`).bind(amount===Number(item.payable)?"paid":"partial",item.id,auth.organizationId),env.DB.prepare(`INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'payroll.payment.record','payroll_item',?5,'success')`).bind(crypto.randomUUID(),auth.organizationId,item.campus_id,auth.userId,item.id)]);return Response.json({ok:true,id});
 }
 if(action==="record_collective_payment"){
  const raw=Array.isArray(b?.allocations)?b.allocations as Array<Record<string,unknown>>:[],on=clean(b?.date,10),method=clean(b?.method,30)||"cash",accountId=clean(b?.financialAccountId,100),reference=clean(b?.reference,80)||null,notes=clean(b?.notes,500)||null;
  if(!validDate.test(on)||!raw.length||raw.length>100||!(["cash","bank_transfer","cheque"].includes(method)))return Response.json({error:"Choose at least one payslip, a valid date and payment method."},{status:400});
  const ids=raw.map(v=>clean(v.payrollItemId,80)),amounts=raw.map(v=>Number(v.amount));
  if(ids.some(id=>!id)||new Set(ids).size!==ids.length||amounts.some(v=>!Number.isFinite(v)||v<=0))return Response.json({error:"Each selected payslip must have one unique positive payment allocation."},{status:400});
  const placeholders=ids.map((_,i)=>`?${i+2}`).join(","),selected=await env.DB.prepare(`SELECT i.id,i.staff_id,i.campus_id,i.net_salary,p.status period_status,coalesce((SELECT sum(x.amount) FROM payroll_payments x WHERE x.payroll_item_id=i.id AND x.organization_id=i.organization_id),0) paid FROM payroll_items i JOIN payroll_periods p ON p.id=i.payroll_period_id WHERE i.organization_id=?1 AND i.id IN (${placeholders})`).bind(auth.organizationId,...ids).all<{id:string;staff_id:string;campus_id:string;net_salary:number;period_status:string;paid:number}>();
  if(selected.results.length!==ids.length)return Response.json({error:"One or more selected payslips are unavailable."},{status:404});
  const rows=new Map(selected.results.map(v=>[v.id,v]));
  const campusIds=Array.from(new Set(selected.results.map(v=>v.campus_id)));
  if(campusIds.length!==1)return Response.json({error:"A collective payroll payment must use payslips from one campus at a time."},{status:409});
  const account=await env.DB.prepare("SELECT id FROM financial_accounts WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND account_type IN ('cash','bank') AND status='active'").bind(accountId,auth.organizationId,campusIds[0]).first();if(!account)return Response.json({error:"Select an active cash or bank account for this salary payment."},{status:400});
  for(let i=0;i<ids.length;i++){
   const item=rows.get(ids[i])!,due=Number(item.net_salary)-Number(item.paid);
   if(item.period_status!=="approved")return Response.json({error:"Only approved payroll payslips can be paid."},{status:409});
   if(amounts[i]>due+0.001)return Response.json({error:"A payment allocation exceeds that employee's remaining payslip balance."},{status:409});
  }
  const paymentDate=on,statements=[] as ReturnType<typeof env.DB.prepare>[];
  for(let i=0;i<ids.length;i++){
   const item=rows.get(ids[i])!,id=crypto.randomUUID(),total=Number(item.paid)+amounts[i],state=total>=Number(item.net_salary)-0.001?"paid":"partial";
   statements.push(env.DB.prepare("INSERT INTO payroll_payments (id,organization_id,campus_id,payroll_item_id,staff_id,amount,payment_date,payment_method,financial_account_id,reference_no,notes,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)").bind(id,auth.organizationId,item.campus_id,item.id,item.staff_id,amounts[i],paymentDate,method,accountId,reference,notes,auth.userId));
   statements.push(env.DB.prepare("UPDATE payroll_items SET status=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3").bind(state,item.id,auth.organizationId));
   statements.push(env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'payroll.payment.record','payroll_item',?5,'success',?6)").bind(crypto.randomUUID(),auth.organizationId,item.campus_id,auth.userId,item.id,JSON.stringify({paymentId:id,reference,amount:amounts[i],collective:true})));
  }
  await env.DB.batch(statements);return Response.json({ok:true,count:ids.length,total:Number(amounts.reduce((a,v)=>a+v,0).toFixed(2))});
 }
 if(action==="import_legacy_balance"){
  const sourceMonth=clean(b?.sourceMonth,7),sourcePeriod=clean(b?.sourcePeriod,80),sourceReference=clean(b?.sourceReference,100),sourceGross=Number(b?.sourceGross),sourcePaid=Number(b?.sourcePaid),payable=Number((sourceGross-sourcePaid).toFixed(2)),notes=clean(b?.notes,500);
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(sourceMonth)||!sourcePeriod||!sourceReference||!Number.isFinite(sourceGross)||!Number.isFinite(sourcePaid)||sourceGross<=0||sourcePaid<0||sourcePaid>sourceGross||payable<=0)return Response.json({error:"Enter a valid source period, reference, gross pay and prior paid amount. The outstanding balance must be positive."},{status:400});
  const staff=await env.DB.prepare("SELECT id,campus_id,employee_number,first_name,last_name FROM staff WHERE id=?1 AND organization_id=?2 AND status='active'").bind(staffId,auth.organizationId).first<{id:string;campus_id:string;employee_number:string;first_name:string;last_name:string}>();
  if(!staff)return Response.json({error:"Select an active staff member."},{status:400});
  const assignment=await env.DB.prepare("SELECT id FROM staff_salary_assignments WHERE organization_id=?1 AND staff_id=?2 ORDER BY CASE WHEN status='active' THEN 0 ELSE 1 END,effective_from DESC LIMIT 1").bind(auth.organizationId,staff.id).first<{id:string}>();
  if(!assignment)return Response.json({error:"This employee has no salary profile to attach the historical payable to."},{status:409});
  let period=await env.DB.prepare("SELECT id,status,name FROM payroll_periods WHERE organization_id=?1 AND period_month=?2 LIMIT 1").bind(auth.organizationId,sourceMonth).first<{id:string;status:string;name:string}>();
  if(period){
   const nonLegacy=await env.DB.prepare("SELECT count(*) count FROM payroll_items WHERE organization_id=?1 AND payroll_period_id=?2 AND details_json NOT LIKE '%\"legacyOpeningBalance\":true%'").bind(auth.organizationId,period.id).first<{count:number}>();
   const duplicate=await env.DB.prepare("SELECT id FROM payroll_items WHERE organization_id=?1 AND payroll_period_id=?2 AND staff_id=?3").bind(auth.organizationId,period.id,staff.id).first<{id:string}>();
   if(Number(nonLegacy?.count||0)>0||duplicate)return Response.json({error:"This payroll month already contains a standard or imported payslip for this employee. No balance was imported to avoid duplication."},{status:409});
  }else{
   const id=crypto.randomUUID(),starts=`${sourceMonth}-01`,end=new Date(Date.UTC(Number(sourceMonth.slice(0,4)),Number(sourceMonth.slice(5,7)),0)).toISOString().slice(0,10),monthName=new Date(`${starts}T00:00:00Z`).toLocaleString("en",{month:"long",year:"numeric",timeZone:"UTC"});
   period={id,status:"approved",name:`GloSIMS legacy salary balances · ${monthName}`};
   await env.DB.prepare("INSERT INTO payroll_periods (id,organization_id,name,period_month,starts_on,ends_on,status,created_by,approved_by,approved_at) VALUES (?1,?2,?3,?4,?5,?6,'approved',?7,?7,?8)").bind(id,auth.organizationId,period.name,sourceMonth,starts,end,auth.userId,Date.now()).run();
  }
  if(period.status!=="approved"){
   const draftItems=await env.DB.prepare("SELECT count(*) count FROM payroll_items WHERE organization_id=?1 AND payroll_period_id=?2").bind(auth.organizationId,period.id).first<{count:number}>();
   if(Number(draftItems?.count||0)>0)return Response.json({error:"The existing month is still a draft with payslips. Approve or reconcile that payroll period before importing this legacy balance."},{status:409});
   await env.DB.prepare("UPDATE payroll_periods SET status='approved',approved_by=?1,approved_at=?2,updated_at=unixepoch()*1000 WHERE id=?3 AND organization_id=?4 AND status='draft'").bind(auth.userId,Date.now(),period.id,auth.organizationId).run();
  }
  const id=crypto.randomUUID(),details={legacyOpeningBalance:true,sourceSystem:"GloSIMS",sourceReference,sourcePeriod,sourceGross,sourcePaid,payable,notes};
  await env.DB.batch([
   env.DB.prepare("INSERT INTO payroll_items (id,organization_id,payroll_period_id,campus_id,staff_id,salary_assignment_id,base_salary,earnings,deductions,absence_deduction,net_salary,status,details_json) VALUES (?1,?2,?3,?4,?5,?6,?7,0,0,0,?7,'approved',?8)").bind(id,auth.organizationId,period.id,staff.campus_id,staff.id,assignment.id,payable,JSON.stringify(details)),
   env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'payroll.legacy_balance.import','payroll_item',?5,'success',?6)").bind(crypto.randomUUID(),auth.organizationId,staff.campus_id,auth.userId,id,JSON.stringify({employeeNumber:staff.employee_number,sourceReference,sourcePeriod,sourceGross,sourcePaid,payable,sourceSystem:"GloSIMS"}))
  ]);
  return Response.json({ok:true,id,payable,periodId:period.id});
 }
 if(action==="recover_advance"){
  const advanceId=clean(b?.id,80),accountId=clean(b?.financialAccountId,100),advance=await env.DB.prepare(`SELECT id,campus_id,outstanding_amount FROM staff_advances WHERE id=?1 AND organization_id=?2`).bind(advanceId,auth.organizationId).first<{id:string;campus_id:string;outstanding_amount:number}>();
  if(!advance||amount>Number(advance.outstanding_amount))return Response.json({error:"Recovery exceeds the outstanding advance balance."},{status:409});
  const account=await env.DB.prepare("SELECT id FROM financial_accounts WHERE id=?1 AND organization_id=?2 AND (campus_id IS NULL OR campus_id=?3) AND account_type IN ('cash','bank') AND status='active'").bind(accountId,auth.organizationId,advance.campus_id).first();if(!account)return Response.json({error:"Select an active cash or bank account for the repayment."},{status:400});
  const id=crypto.randomUUID(),remaining=Number(advance.outstanding_amount)-amount;await env.DB.batch([env.DB.prepare(`INSERT INTO staff_advance_recoveries (id,organization_id,advance_id,amount,recovered_on,financial_account_id,notes,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)`).bind(id,auth.organizationId,advance.id,amount,on,accountId,clean(b?.notes)||null,auth.userId),env.DB.prepare(`UPDATE staff_advances SET outstanding_amount=?1,status=?2,updated_at=unixepoch()*1000 WHERE id=?3 AND organization_id=?4`).bind(remaining,remaining<=0?"recovered":"active",advance.id,auth.organizationId),env.DB.prepare(`INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'payroll.advance.recover','staff_advance',?5,'success',?6)`).bind(crypto.randomUUID(),auth.organizationId,advance.campus_id,auth.userId,advance.id,JSON.stringify({recoveryId:id,amount,accountId,date:on}))]);return Response.json({ok:true,id});
 }
 if(action==="update_advance"){
  const id=clean(b?.id,80),advance=await env.DB.prepare("SELECT id,campus_id,principal_amount FROM staff_advances WHERE id=?1 AND organization_id=?2").bind(id,auth.organizationId).first<{id:string;campus_id:string;principal_amount:number}>();
  if(!advance)return Response.json({error:"Loan or advance record not found."},{status:404});
  const paid=await env.DB.prepare("SELECT coalesce(sum(amount),0) total FROM staff_advance_recoveries WHERE advance_id=?1 AND organization_id=?2").bind(id,auth.organizationId).first<{total:number}>(),recovered=Number(paid?.total||0),remaining=Number((amount-recovered).toFixed(2));
  if(remaining<0)return Response.json({error:`The principal cannot be lower than the ${recovered.toFixed(2)} PKR already recovered.`},{status:409});
  const title=clean(b?.title,100),installment=Math.max(0,Number(b?.installment)||0),status=remaining<=0?"recovered":"active";
  await env.DB.batch([env.DB.prepare("UPDATE staff_advances SET title=?1,principal_amount=?2,outstanding_amount=?3,installment_amount=?4,issued_on=?5,notes=?6,status=?7,updated_at=unixepoch()*1000 WHERE id=?8 AND organization_id=?9").bind(title,amount,remaining,installment,on,clean(b?.notes)||null,status,id,auth.organizationId),env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'payroll.advance.update','staff_advance',?5,'success',?6)").bind(crypto.randomUUID(),auth.organizationId,advance.campus_id,auth.userId,id,JSON.stringify({principal:amount,recovered,outstanding:remaining}))]);
  return Response.json({ok:true,id,outstanding:remaining});
 }
 if(action==="pay_deduction"){
  const balanceId=clean(b?.id,80),balance=await env.DB.prepare(`SELECT id,campus_id,outstanding_amount FROM staff_deduction_balances WHERE id=?1 AND organization_id=?2`).bind(balanceId,auth.organizationId).first<{id:string;campus_id:string;outstanding_amount:number}>();
  if(!balance||amount>Number(balance.outstanding_amount))return Response.json({error:"Payment exceeds the outstanding deduction balance."},{status:409});
  const id=crypto.randomUUID(),remaining=Number(balance.outstanding_amount)-amount;await env.DB.batch([env.DB.prepare(`INSERT INTO staff_deduction_payments (id,organization_id,deduction_balance_id,amount,paid_on,notes,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7)`).bind(id,auth.organizationId,balance.id,amount,on,clean(b?.notes)||null,auth.userId),env.DB.prepare(`UPDATE staff_deduction_balances SET outstanding_amount=?1,status=?2,updated_at=unixepoch()*1000 WHERE id=?3 AND organization_id=?4`).bind(remaining,remaining<=0?"paid":"active",balance.id,auth.organizationId),env.DB.prepare(`INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'payroll.deduction.pay','staff_deduction',?5,'success')`).bind(crypto.randomUUID(),auth.organizationId,balance.campus_id,auth.userId,balance.id)]);return Response.json({ok:true,id});
 }
 const staff=await env.DB.prepare("SELECT id,campus_id FROM staff WHERE id=?1 AND organization_id=?2 AND status='active'").bind(staffId,auth.organizationId).first<{id:string;campus_id:string}>();if(!staff)return Response.json({error:"Select an active staff member."},{status:400});
 if(action==="create_advance"){const id=crypto.randomUUID(),instrumentType=clean(b?.instrumentType,20)==="loan"?"loan":"advance";await env.DB.prepare(`INSERT INTO staff_advances (id,organization_id,campus_id,staff_id,title,instrument_type,principal_amount,outstanding_amount,installment_amount,issued_on,notes,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?7,?8,?9,?10,?11)`).bind(id,auth.organizationId,staff.campus_id,staff.id,clean(b?.title,100)||(instrumentType==="loan"?"Staff loan":"Salary advance"),instrumentType,amount,Math.max(0,Number(b?.installment)||0),on,clean(b?.notes)||null,auth.userId).run();return Response.json({ok:true,id});}
 if(action==="create_deduction"){const id=crypto.randomUUID();await env.DB.prepare(`INSERT INTO staff_deduction_balances (id,organization_id,campus_id,staff_id,title,original_amount,outstanding_amount,opened_on,notes,created_by) VALUES (?1,?2,?3,?4,?5,?6,?6,?7,?8,?9)`).bind(id,auth.organizationId,staff.campus_id,staff.id,clean(b?.title,100)||"Opening deduction",amount,on,clean(b?.notes)||null,auth.userId).run();return Response.json({ok:true,id});}
 return Response.json({error:"Select a valid payroll ledger action."},{status:400});
}
export async function DELETE(request:Request){
 const same=requireSameOrigin(request);if(same)return same;const auth=await authorize("payroll.configure");if(!auth)return Response.json({error:"Permission denied."},{status:403});
 const params=new URL(request.url).searchParams,id=clean(params.get("id"),80);
 if(params.get("kind")==="advance"){
  await ensurePayrollCashAccountSchema();
  const advance=await env.DB.prepare("SELECT id,campus_id,title FROM staff_advances WHERE id=?1 AND organization_id=?2").bind(id,auth.organizationId).first<{id:string;campus_id:string;title:string}>();
  if(!advance)return Response.json({error:"Loan or advance record not found."},{status:404});
  const recovery=await env.DB.prepare("SELECT count(*) count FROM staff_advance_recoveries WHERE advance_id=?1 AND organization_id=?2").bind(id,auth.organizationId).first<{count:number}>();
  if(Number(recovery?.count||0)>0)return Response.json({error:"This record has repayment history and cannot be deleted. Edit its details to correct it while preserving the payment history."},{status:409});
  await env.DB.batch([env.DB.prepare("DELETE FROM staff_advances WHERE id=?1 AND organization_id=?2").bind(id,auth.organizationId),env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'payroll.advance.delete','staff_advance',?5,'success',?6)").bind(crypto.randomUUID(),auth.organizationId,advance.campus_id,auth.userId,id,JSON.stringify({title:advance.title}))]);
  return Response.json({ok:true,id});
 }
 const payment=await env.DB.prepare(`SELECT x.id,x.payroll_item_id,x.campus_id,i.net_salary FROM payroll_payments x JOIN payroll_items i ON i.id=x.payroll_item_id WHERE x.id=?1 AND x.organization_id=?2`).bind(id,auth.organizationId).first<{id:string;payroll_item_id:string;campus_id:string;net_salary:number}>();
 if(!payment)return Response.json({error:"Payment not found."},{status:404});
 const remaining=await env.DB.prepare("SELECT coalesce(sum(amount),0) total FROM payroll_payments WHERE payroll_item_id=?1 AND organization_id=?2 AND id<>?3").bind(payment.payroll_item_id,auth.organizationId,id).first<{total:number}>(),total=Number(remaining?.total||0),status=total>=Number(payment.net_salary)?"paid":total>0?"partial":"approved";
 await env.DB.batch([env.DB.prepare("DELETE FROM payroll_payments WHERE id=?1 AND organization_id=?2").bind(id,auth.organizationId),env.DB.prepare("UPDATE payroll_items SET status=?1,updated_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3").bind(status,payment.payroll_item_id,auth.organizationId),env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'payroll.payment.delete','payroll_payment',?5,'success')").bind(crypto.randomUUID(),auth.organizationId,payment.campus_id,auth.userId,id)]);return Response.json({ok:true});
}
