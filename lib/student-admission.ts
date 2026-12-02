export const admissionText=(v:unknown,max=300)=>typeof v==='string'?v.trim().slice(0,max):'';
export const isoAdmissionDate=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export type AdmissionDiscount={categoryId:string;type:'fixed'|'percentage';value:number;reason:string;startsOn:string;endsOn:string};
export function admissionDiscountAmount(amount:number,type:string,value:number){return Math.min(amount,Math.max(0,type==='percentage'?Math.round(amount*value/100):type==='fixed'?value:0));}
export function validateAdmissionDiscount(raw:Record<string,unknown>,amount:number,date:string):AdmissionDiscount {
 const type=admissionText(raw.type),value=Number(raw.value),startsOn=admissionText(raw.startsOn)||date,endsOn=admissionText(raw.endsOn),reason=admissionText(raw.reason,500);
 if(!['fixed','percentage'].includes(type)||!Number.isInteger(value)||value<=0||value>(type==='percentage'?100:amount)||!reason||!isoAdmissionDate(startsOn)||endsOn&&(!isoAdmissionDate(endsOn)||endsOn<startsOn))throw Error('Enter a valid discount, reason and effective date range.');
 return {categoryId:admissionText(raw.categoryId),type:type as AdmissionDiscount['type'],value,reason,startsOn,endsOn};
}
export const studentAdmissionColumns:Record<string,string>={firstName:'first_name',lastName:'last_name',gender:'gender',dateOfBirth:'date_of_birth',nationalId:'national_id',bloodGroup:'blood_group',religion:'religion',nationality:'nationality',placeOfBirth:'place_of_birth',motherTongue:'mother_tongue',email:'email',phone:'phone',admissionCategory:'admission_category',admissionSource:'admission_source',previousSchool:'previous_school',previousClass:'previous_class',profileNotes:'profile_notes',addressLine1:'address_line1',addressLine2:'address_line2',city:'city',province:'province',postalCode:'postal_code',emergencyContactName:'emergency_contact_name',emergencyContactPhone:'emergency_contact_phone',emergencyContactRelation:'emergency_contact_relation'};
export const admissionExtraFields=['urduName','educationEmail','otherPhone','extraField1','admittedCourse','currentCourse','admissionNote','description','referredBy','paymentCycle'] as const;
export const guardianExtraFields=['nationality','landline','whatsappPhone','building','street','province','maritalStatus','institutionStudied','emergencyContact'] as const;
