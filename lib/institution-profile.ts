export type InstitutionDetails={whatsapp?:string;awardCaptions?:Record<string,string>;country?:string;registrationNumber?:string;taxNumber?:string;bankName?:string;accountTitle?:string;accountNumber?:string;iban?:string;email?:string;phone?:string;website?:string;useSchoolBank?:boolean;useSchoolContact?:boolean};
export const campusAssetLabels:Record<string,string> = {
  logo_primary: "Primary logo", logo_secondary: "Secondary logo", report_header: "Report header",
  report_background: "Report card background", principal_signature: "Principal signature",
  vice_principal_signature: "Vice principal signature", section_head_signature: "Section head signature",
  accounts_signature: "Accountant signature", exam_controller_signature: "Examination controller signature",
  paid_stamp: "Paid stamp", student_handbook: "Student handbook (PDF)",
};

export const awardDefaults:Record<string,string> = {
  award_first: "First position", award_second: "Second position", award_third: "Third position",
};
export const officialAssetLabels:Record<string,string> = {
  ...campusAssetLabels, logo_primary: "School logo", administrator_signature: "Administrator signature", director_signature: "Director signature",
  official_stamp: "Official school stamp", ...awardDefaults,
};
export const officialAssetTypes = Object.keys(officialAssetLabels);
export const isAwardAsset = (type:unknown):type is string => typeof type==="string" && Object.hasOwn(awardDefaults,type);
export const isRestrictedOfficialAsset = (type:string) =>
  Object.hasOwn(officialAssetLabels,type) && (type.endsWith("_signature") || type === "official_stamp" || type === "paid_stamp");

export function readInstitutionDetails(raw:unknown):InstitutionDetails{try{const value=JSON.parse(String(raw||'{}'));return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}}
export function validateInstitutionDetails(body:Record<string,unknown>,campus=false):InstitutionDetails{const result:Record<string,string|boolean>={};for(const [key,max] of Object.entries({country:80,registrationNumber:100,taxNumber:100,bankName:120,accountTitle:160,accountNumber:80,iban:40,email:160,phone:40,website:180})){const value=String(body[key]??'').trim();if(value.length>max)throw Error(`${key} is too long.`);result[key]=value;}if(result.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(result.email)))throw Error('Enter a valid email address.');if(result.website){let u:URL;try{u=new URL(String(result.website));}catch{throw Error('Website must start with https:// or http://.');}if(!['https:','http:'].includes(u.protocol))throw Error('Website must start with https:// or http://.');}result.iban=String(result.iban).replace(/\s/g,'').toUpperCase();if(result.iban&&!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(String(result.iban)))throw Error('Enter a valid IBAN format or leave it blank.');if(campus){result.useSchoolBank=body.useSchoolBank==='on'||body.useSchoolBank===true;result.useSchoolContact=body.useSchoolContact==='on'||body.useSchoolContact===true;}return result;}
export function effectiveInstitutionDetails(school:InstitutionDetails,campus:InstitutionDetails):InstitutionDetails{const out={...school,...campus};if(campus.useSchoolBank!==false)for(const key of ['bankName','accountTitle','accountNumber','iban'] as const)out[key]=school[key]||'';if(campus.useSchoolContact!==false)for(const key of ['email','phone','website'] as const)out[key]=school[key]||'';return out;}
