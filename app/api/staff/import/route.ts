import {staffProfileFields,staffFinancialFields,staffProfileValues,staffFinancialValues,staffCsvColumns} from "../../../../lib/staff-profile";
import {csvCell} from "../../../../lib/csv";
import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import { parseCsv } from "../../../../lib/csv";
import { enforceRateLimit, requireSameOrigin } from "../../../../lib/security";

export const dynamic = "force-dynamic";

const get = (row: Record<string, string>, key: string, length = 180) =>
  (row[key] ?? "").trim().slice(0, length);
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const categories = new Set(["teaching", "non_teaching", "management", "support"]);
const categoryAliases: Record<string, string> = {
  administration: "management",
  administrative: "management",
  admin: "management",
  domestic: "support",
  domestic_staff: "support",
};
const employmentTypes = new Set(["full_time", "part_time", "contract", "visiting", "intern"]);
const genders = new Set(["", "male", "female", "other"]);
const statuses = new Set(["active", "archived"]);
const financialFields = ["bank_name", "bank_account_title", "bank_account_number", "tax_number", "base_salary", "payroll_notes"];
const headerAliases: Record<string, string> = {
  employee_no: "employee_number",
  employee_id: "employee_number",
  joining_date: "joined_on",
  date_joined: "joined_on",
  campus: "campus_code",
  qualification: "qualification_summary",
  experience: "experience_years",
};
const allowed = new Set([
  "template_version",...Object.values(staffProfileFields),...Object.values(staffFinancialFields),
  "employee_number", "first_name", "last_name", "gender", "date_of_birth", "national_id",
  "phone", "email", "designation",
  "department", "staff_category", "employment_type", "joined_on",
  "qualification_summary", "experience_years", "confirmed_on", "status",
  "campus_code", "campus_name", ...financialFields,
]);

const normalizeHeader = (value: string) => {
  const normalized = value.replace(/^\uFEFF/, "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return headerAliases[normalized] ?? normalized;
};
const normalizeChoice = (value: string) => value.trim().toLowerCase().replace(/[\s-]+/g, "_");
const normalizeDate = (value: string) => {
  const input = value.trim();
  if (!input) return "";
  const iso = input.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const local = input.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const parts = iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : local ? [Number(local[3]), Number(local[2]), Number(local[1])] : null;
  if (!parts) return null;
  const [year, month, day] = parts;
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() + 1 !== month || parsed.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("staff.import");
  if (!auth) return Response.json({ error: "Permission denied." }, { status: 403 });
  if (!await enforceRateLimit(auth, "staff.bulk_import", 10, 600)) return Response.json({ error: "Import limit reached." }, { status: 429 });

  const data = await request.formData();
  const file = data.get("file");
  const mode = String(data.get("mode") ?? "validate"),strategy=String(data.get("strategy")||"create");
  if(!["create","update"].includes(strategy))return Response.json({error:"Select an import strategy."},{status:400});
  if(strategy==="update"&&!auth.permissions.has("staff.edit"))return Response.json({error:"Staff editing permission is required to update existing records."},{status:403});
  if (!(file instanceof File) || file.size < 1 || file.size > 2 * 1024 * 1024 || !file.name.toLowerCase().endsWith(".csv")) {
    return Response.json({ error: "Choose a CSV file up to 2 MB." }, { status: 400 });
  }
  const parsed = parseCsv(await file.text());
  if (parsed.length < 2 || parsed.length > 301) return Response.json({ error: "Include a header and 1–300 staff rows." }, { status: 400 });

  const headers = parsed[0].map(normalizeHeader);
  const required = ["first_name", "phone", "designation", "joined_on", "campus_code"];
  const unsupported = headers.filter(header => !allowed.has(header));
  const missing = required.filter(header => !headers.includes(header));
  const duplicates = headers.filter((header, index) => headers.indexOf(header) !== index);
  if (unsupported.length || missing.length || duplicates.length) {
    const details = [
      unsupported.length ? `Unsupported: ${[...new Set(unsupported)].join(", ")}.` : "",
      missing.length ? `Missing: ${missing.join(", ")}.` : "",
      duplicates.length ? `Duplicated: ${[...new Set(duplicates)].join(", ")}.` : "",
    ].filter(Boolean).join(" ");
    return Response.json({ error: `Check the staff CSV headings. ${details}`, supported: [...allowed] }, { status: 400 });
  }
  const containsFinancialData = parsed.slice(1).some(values => financialFields.some(field => {
    const column = headers.indexOf(field);
    return column >= 0 && String(values[column] ?? "").trim() !== "";
  }));
  if (containsFinancialData && !auth.permissions.has("staff.financial")) {
    return Response.json({ error: "This CSV contains salary or bank information. Staff financial permission is required to import it." }, { status: 403 });
  }

  const [campuses, existing] = await Promise.all([
    env.DB.prepare("SELECT id,upper(code) code,lower(name) name FROM campuses WHERE organization_id=?1 AND status='active'").bind(auth.organizationId).all<{id:string;code:string;name:string}>(),
    env.DB.prepare("SELECT *,upper(employee_number) lookup_number FROM staff WHERE organization_id=?1").bind(auth.organizationId).all<Record<string,unknown>&{employee_number:string;lookup_number:string;id:string;campus_id:string}>(),
  ]);
  const campusMap = new Map(campuses.results.map(campus => [campus.code, campus.id]));
  const campusNameMap = new Map(campuses.results.map(campus => [campus.name.trim(), campus.id]));
  const existingByNumber=new Map(existing.results.map(staff=>[staff.lookup_number,staff]));
  const numbers = new Set<string>();
  const extras:Record<string,string|number|null>[]=[];
  const errors: {row:number;field:string;message:string}[] = [];
  const rows: {row:Record<string,string>;campusId:string;number:string;category:string;employmentType:string;experienceYears:number;joinedOn:string;dateOfBirth:string;confirmedOn:string;gender:string;status:string;baseSalary:number|null}[] = [];
  const importStamp = Date.now().toString(36).toUpperCase();

  parsed.slice(1).forEach((values, index) => {
    const row = Object.fromEntries(headers.map((header, column) => [header, values[column] ?? ""]));
    if(values.length!==headers.length)errors.push({row:index+2,field:"CSV",message:"Cell count does not match the headings."});
    const csvRow = index + 2;
    const campusId = campusMap.get(get(row, "campus_code", 40).toUpperCase()) ?? campusNameMap.get(get(row, "campus_name", 120).toLowerCase()) ?? "";
    const number = get(row, "employee_number", 40).toUpperCase() || `IMP-EMP-${importStamp}-${csvRow}`;
    const joinedOn = normalizeDate(get(row, "joined_on", 20));
    const dateOfBirth = normalizeDate(get(row, "date_of_birth", 20));
    const confirmedOn = normalizeDate(get(row, "confirmed_on", 20));
    const gender = normalizeChoice(get(row, "gender", 20));
    const status = normalizeChoice(get(row, "status", 20) || "active");
    const rawCategory = normalizeChoice(get(row, "staff_category", 30) || "teaching");
    const category = categoryAliases[rawCategory] ?? rawCategory;
    const employmentType = normalizeChoice(get(row, "employment_type", 30) || "full_time");
    const emailAddress = get(row, "email", 160);
    const experienceText = get(row, "experience_years", 3);
    const experienceYears = experienceText === "" ? 0 : Number(experienceText);
    const salaryText = get(row, "base_salary", 14).replaceAll(",", "");
    const baseSalary = salaryText === "" ? null : Number(salaryText);
    if (!get(row, "first_name")) errors.push({ row: csvRow, field: "first_name", message: "Required." });
    if (!get(row, "phone")) errors.push({ row: csvRow, field: "phone", message: "Required." });
    if (!get(row, "designation")) errors.push({ row: csvRow, field: "designation", message: "Required." });
    if (!campusId) errors.push({ row: csvRow, field: "campus_code", message: "Active campus code not found." });
    if (!joinedOn) errors.push({ row: csvRow, field: "joined_on", message: "Use YYYY-MM-DD or DD/MM/YYYY." });
    if (dateOfBirth === null) errors.push({ row: csvRow, field: "date_of_birth", message: "Use YYYY-MM-DD or DD/MM/YYYY, or leave it blank." });
    if (confirmedOn === null) errors.push({ row: csvRow, field: "confirmed_on", message: "Use YYYY-MM-DD or DD/MM/YYYY, or leave it blank." });
    if (!genders.has(gender)) errors.push({ row: csvRow, field: "gender", message: "Use male, female, other, or leave it blank." });
    if (!statuses.has(status)) errors.push({ row: csvRow, field: "status", message: "Use active or archived." });
    if (emailAddress && !email.test(emailAddress)) errors.push({ row: csvRow, field: "email", message: "Enter a valid email address or leave it blank." });
    if (!categories.has(category)) errors.push({ row: csvRow, field: "staff_category", message: "Use teaching, non_teaching, management or support." });
    if (!employmentTypes.has(employmentType)) errors.push({ row: csvRow, field: "employment_type", message: "Use full_time, part_time, contract, visiting or intern." });
    if (!Number.isInteger(experienceYears) || experienceYears < 0 || experienceYears > 99) errors.push({ row: csvRow, field: "experience_years", message: "Use a whole number from 0 to 99." });
    if (baseSalary !== null && (!Number.isInteger(baseSalary) || baseSalary < 0)) errors.push({ row: csvRow, field: "base_salary", message: "Use a whole PKR amount of zero or more." });
    const current=existingByNumber.get(number);
    if(auth.organizationWide===false&&!auth.campuses.some(c=>c.id===campusId))errors.push({row:csvRow,field:"campus_code",message:"Campus is outside your access."});
    if(strategy==="create"&&current)errors.push({row:csvRow,field:"employee_number",message:"Already exists. Choose update mode to edit existing employees."});
    if(strategy==="update"&&!current)errors.push({row:csvRow,field:"employee_number",message:"No existing employee matches this number."});
    if(current&&strategy==="update"&&current.campus_id!==campusId)errors.push({row:csvRow,field:"campus_code",message:"Use the audited campus transfer tool to change campus."});
    if(current&&strategy==="update"&&headers.includes("status")&&status!==current.status&&!auth.permissions.has("staff.archive"))errors.push({row:csvRow,field:"status",message:"Staff archive permission is required to change active/archived status."});
    if (numbers.has(number)) errors.push({ row: csvRow, field: "employee_number", message: "Already exists or is repeated in this file." });
    numbers.add(number);
    const supplemental:Record<string,unknown>={};for(const [key,column]of Object.entries(staffProfileFields))if(headers.includes(column))supplemental[key]=row[column]||'';
    supplemental.joinedOn=joinedOn||'';if(headers.includes('date_of_birth'))supplemental.dateOfBirth=dateOfBirth||'';if(headers.includes('confirmed_on'))supplemental.confirmedOn=confirmedOn||'';if(headers.includes('gender'))supplemental.gender=gender;if(headers.includes('staff_category'))supplemental.staffCategory=category;if(headers.includes('employment_type'))supplemental.employmentType=employmentType;if(headers.includes('experience_years'))supplemental.experienceYears=String(experienceYears);
    for(const key of ['cnicExpiresOn','probationEndsOn','leftOn']){const column=staffProfileFields[key];if(headers.includes(column)){const normalized=normalizeDate(row[column]||'');if(normalized===null)errors.push({row:csvRow,field:column,message:'Use a valid date.'});supplemental[key]=normalized||'';}}
    if(headers.includes('job_type'))supplemental.jobType=normalizeChoice(String(supplemental.jobType||''));
    if(row.template_version&&row.template_version!=='staff_v2')errors.push({row:csvRow,field:'template_version',message:'Use staff_v2.'});
    if(row.template_version==='staff_v2'&&strategy==='create')for(const field of ['father_name','national_id','date_of_birth','gender','department'])if(!row[field])errors.push({row:csvRow,field,message:'Required for a complete staff profile.'});
    const financialBody:Record<string,unknown>={};for(const [key,column]of Object.entries(staffFinancialFields))if(headers.includes(column))financialBody[key]=row[column]||'';
    let extra:Record<string,string|number|null>={};try{extra={...staffProfileValues(supplemental),...(auth.permissions.has('staff.financial')?staffFinancialValues(financialBody):{})};}catch(error){errors.push({row:csvRow,field:'Profile',message:(error as Error).message});}extras.push(extra);
    rows.push({ row, campusId, number, category, employmentType, experienceYears, joinedOn: joinedOn ?? "", dateOfBirth: dateOfBirth ?? "", confirmedOn: confirmedOn ?? "", gender, status, baseSalary });
  });

  const invalid = new Set(errors.map(error => error.row)).size;
  if (mode !== "commit" || errors.length) {
    return Response.json({ ok: errors.length === 0, mode: "validation", total: rows.length, valid: rows.length - invalid, invalid, errors });
  }

  const statements = rows.map((item,index)=>{
    const {row,campusId,number,category,employmentType,experienceYears,joinedOn,dateOfBirth,confirmedOn,gender,status,baseSalary}=item;
    const current=existingByNumber.get(number),extra=extras[index];
    if(strategy==='update'&&current){const changes={...extra};if(headers.includes('status')){changes.status=status;changes.archived_at=status==='archived'?Date.now():null;changes.archived_by=status==='archived'?auth.userId:null;}const columns=Object.keys(changes);return env.DB.prepare(`UPDATE staff SET ${columns.map((c,i)=>c+'=?'+(i+1)).join(',')},updated_at=unixepoch()*1000 WHERE id=?${columns.length+1} AND organization_id=?${columns.length+2} AND campus_id=?${columns.length+3}`).bind(...Object.values(changes),current.id,auth.organizationId,campusId);}
    const fields={id:crypto.randomUUID(),organization_id:auth.organizationId,campus_id:campusId,employee_number:number,first_name:get(row,'first_name',80),last_name:get(row,'last_name',80)||null,phone:get(row,'phone',30),email:get(row,'email',160).toLowerCase()||null,designation:get(row,'designation',100),department:get(row,'department',100)||null,staff_category:category,employment_type:employmentType,joined_on:joinedOn,confirmed_on:confirmedOn||null,date_of_birth:dateOfBirth||null,gender:gender||null,qualification_summary:get(row,'qualification_summary',400)||null,experience_years:experienceYears,status,...extra,created_by:auth.userId};
    const columns=Object.keys(fields);return env.DB.prepare(`INSERT INTO staff (${columns.join(',')}) VALUES (${columns.map((_,i)=>'?'+(i+1)).join(',')})`).bind(...Object.values(fields));
  });
  statements.push(env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,outcome,metadata_json) VALUES (?1,?2,?3,'staff.bulk_import','staff','success',?4)").bind(crypto.randomUUID(), auth.organizationId, auth.userId, JSON.stringify({ count: rows.length, strategy, file: file.name.slice(0, 120) })));
  try {
    await env.DB.batch(statements);
    return Response.json({ ok: true, mode: "commit", imported: rows.length, strategy });
  } catch {
    return Response.json({ error: "The validated staff rows could not be saved. Check for duplicate employee numbers and try again." }, { status: 409 });
  }
}

export async function GET(request:Request){const auth=await authorize('staff.import');if(!auth)return Response.json({error:'Permission denied.'},{status:403});const sample=new URL(request.url).searchParams.get('template')==='sample',financial=auth.permissions.has('staff.financial'),columns=staffCsvColumns.filter(column=>financial||!Object.values(staffFinancialFields).includes(column));const rows:unknown[][]=[columns];if(sample){const campus=await env.DB.prepare("SELECT code FROM campuses WHERE organization_id=?1 AND status='active' AND (?2='' OR id=?2) ORDER BY name LIMIT 1").bind(auth.organizationId,auth.activeCampusId||'').first<{code:string}>();if(!campus)return Response.json({error:'Configure an accessible active campus first.'},{status:409});const row:Record<string,string>={template_version:'staff_v2',employee_number:'SAMPLE-EMP-001',campus_code:campus.code,first_name:'Fictional',last_name:'Employee',father_name:'Fictional Father',mother_name:'Fictional Mother',gender:'female',date_of_birth:'1990-04-15',national_id:'00000-0000000-0',nationality:'Pakistani',religion:'Islam',blood_group:'O+',marital_status:'single',place_of_birth:'Fictional City',phone:'00000000000',alternate_phone:'00000000001',landline:'',email:'employee@example.invalid',building:'Sample building',address:'FICTIONAL address — replace sample data',city:'Sample City',province:'Punjab',postal_code:'00000',department:'Primary',designation:'Teacher',employment_type:'full_time',job_type:'permanent',staff_category:'teaching',joined_on:new Date().toISOString().slice(0,10),qualification_summary:'Fictional B.Ed',experience_years:'3',status:'active',emergency_contact_name:'Fictional Contact',emergency_contact_relation:'Sibling',emergency_contact_phone:'00000000002',profile_notes:'FICTIONAL SAMPLE — replace this row before importing real staff.'};rows.push(columns.map(c=>row[c]||''));}return new Response('\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n',{headers:{'content-type':'text/csv; charset=utf-8','content-disposition':`attachment; filename="staff-profile-${sample?'sample':'blank'}.csv"`,'cache-control':'private, no-store'}});}
