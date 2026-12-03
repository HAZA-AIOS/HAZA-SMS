import type {D1Database} from "@cloudflare/workers-types";
import {readInstitutionDetails} from "./institution-profile";
import type {ReportIdentity} from "./report-layout";

const text=(value:unknown)=>typeof value==="string"?value.trim():"";

export async function loadReportIdentity(db:D1Database,organizationId:string,campusId:string|null,now=new Date()):Promise<ReportIdentity>{
  const row=await db.prepare(`SELECT o.name AS school,c.name AS campus,os.timezone,os.currency,
    os.institution_details_json AS school_contacts,os.address AS school_address,os.website,os.phone,os.email,
    cs.address AS campus_address,cs.institution_details_json AS campus_contacts,
    (SELECT a.id FROM storage_assets a WHERE a.organization_id=o.id AND a.asset_type='logo_primary'
      AND a.content_type IN ('image/png','image/jpeg')
      AND a.campus_id IS (CASE WHEN cs.use_school_logo1=0 THEN c.id ELSE NULL END)
      ORDER BY a.created_at DESC,a.rowid DESC LIMIT 1) AS logo_id
    FROM organizations o LEFT JOIN organization_settings os ON os.organization_id=o.id
    LEFT JOIN campuses c ON c.organization_id=o.id AND c.id=?2 LEFT JOIN campus_settings cs ON cs.campus_id=c.id
    WHERE o.id=?1 AND (?2 IS NULL OR c.id IS NOT NULL)`).bind(organizationId,campusId||null).first<Record<string,unknown>>();
  if(!row)throw new Error("The report scope could not be resolved.");
  const contact=campusId?readInstitutionDetails(row.campus_contacts):row;
  const timezone=text(row.timezone)||"UTC";
  let date:string;
  try{date=now.toLocaleDateString("en-GB",{timeZone:timezone,day:"2-digit",month:"short",year:"numeric"});}
  catch{date=now.toISOString().slice(0,10);}
  return {school:text(row.school),campus:campusId?text(row.campus):"All campuses",address:text(campusId?row.campus_address:row.school_address),
    whatsapp:text(readInstitutionDetails(campusId?row.campus_contacts:row.school_contacts).whatsapp),website:text(contact.website),email:text(contact.email),phone:text(contact.phone),currency:text(row.currency),
    logo:row.logo_id?"/api/configuration/branding?fileId="+encodeURIComponent(String(row.logo_id)):"",date};
}

export function reportOrientations(request:Request){
  const url=new URL(request.url);
  const path=(value:string)=>{url.searchParams.set("orientation",value);return url.pathname+url.search;};
  return {portrait:path("portrait"),landscape:path("landscape")};
}

export function reportMoney(value:unknown,currency:string){
  if(value===null||value===undefined||value==="")return "";
  const number=Number(value);
  return Number.isFinite(number)?[currency,number.toLocaleString("en-GB",{maximumFractionDigits:2})].filter(Boolean).join(" "):"";
}
