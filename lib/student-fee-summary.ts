import {admissionDiscountAmount} from './student-admission';
/** Read the current monthly amount from the same assignment/concessions used by invoicing. */
export async function studentMonthlyFee(db:{prepare:(sql:string)=>any},org:string,studentId:string,date:string){
 const assignment=await db.prepare("SELECT a.* FROM student_fee_assignments a JOIN academic_years y ON y.id=a.academic_year_id WHERE a.organization_id=?1 AND a.student_id=?2 AND a.status='active' AND a.starts_on<=?3 AND (a.ends_on IS NULL OR a.ends_on>=?3) ORDER BY y.is_current DESC,a.starts_on DESC LIMIT 1").bind(org,studentId,date).first();
 if(!assignment)return null;
 const items=(await db.prepare("SELECT i.fee_category_id,i.amount FROM fee_structure_items i JOIN fee_categories c ON c.id=i.fee_category_id WHERE i.organization_id=?1 AND i.fee_structure_id=?2 AND c.frequency='monthly' AND c.status='active'").bind(org,assignment.fee_structure_id).all()).results;
 const gross=items.reduce((sum:number,row:Record<string,unknown>)=>sum+Number(row.amount),0);let remaining=gross-admissionDiscountAmount(gross,String(assignment.discount_type),Number(assignment.discount_value));
 const concessions=(await db.prepare("SELECT * FROM fee_concessions WHERE organization_id=?1 AND student_id=?2 AND academic_year_id=?3 AND campus_id=?4 AND status='approved' AND starts_on<=?5 AND (ends_on IS NULL OR ends_on>=?5) ORDER BY created_at,id").bind(org,studentId,assignment.academic_year_id,assignment.campus_id,date).all()).results;
 for(const row of concessions){const eligible=items.filter((item:Record<string,unknown>)=>!row.fee_category_id||item.fee_category_id===row.fee_category_id).reduce((sum:number,item:Record<string,unknown>)=>sum+Number(item.amount),0);remaining-=Math.min(remaining,admissionDiscountAmount(eligible,String(row.concession_type),Number(row.value)));}
 return {amount:Math.max(0,remaining),structureId:assignment.fee_structure_id};
}
