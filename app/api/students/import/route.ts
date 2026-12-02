import {admissionCsvTemplate,importAdmissionCsv} from "./admission";
import {isAdmissionCsv} from "../../../../lib/admission-csv";
import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import { parseCsv } from "../../../../lib/csv";
import { enforceRateLimit, requireSameOrigin } from "../../../../lib/security";

export const dynamic = "force-dynamic";

const expectedHeaders = [
  "admission_no", "admission_date", "batch_title", "student_name",
  "father_name", "student_cnic", "father_cnic", "father_contact_no",
  "mother_occupation", "address", "per_month_fee", "balance_due",
] as const;
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const normalizeHeader = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const decodeHtml = (value: string) => value
  .replace(/<br\s*\/?\s*>/gi, " ")
  .replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;|&#160;/gi, " ")
  .replace(/&amp;/gi, "&")
  .replace(/&quot;/gi, '"')
  .replace(/&#39;|&apos;/gi, "'")
  .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
  .replace(/\s+/g, " ")
  .trim();
const parseHtmlTable = (source: string) => {
  const tableRows = [...source.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
    [...row[1].matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((cell) => ({ kind: cell[1].toLowerCase(), value: decodeHtml(cell[2]) })),
  );
  const headerIndex = tableRows.findIndex((row) => row.length === expectedHeaders.length && row.every((cell, index) => normalizeHeader(cell.value) === expectedHeaders[index]));
  if (headerIndex < 0) return [];
  return [
    tableRows[headerIndex].map((cell) => cell.value),
    ...tableRows.slice(headerIndex + 1)
      .filter((row) => row.length === expectedHeaders.length && row.every((cell) => cell.kind === "td"))
      .map((row) => row.map((cell) => cell.value)),
  ];
};
const parseStudentFile = (source: string) => /<table\b|<tr\b/i.test(source) ? parseHtmlTable(source) : parseCsv(source);
const normalizeDate = (value: string) => {
  const trimmed = value.trim();
  if (isoDate.test(trimmed)) return trimmed;
  const local = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(trimmed);
  return local ? `${local[3]}-${local[2]}-${local[1]}` : trimmed;
};
const legacyGradeCode = (title: string) => {
  const value = title.toLowerCase();
  if (/reception\s*1|\bprep\b/.test(value)) return "R1";
  if (/reception\s*2|\bnursery\b/.test(value)) return "R2";
  if (/\bone\b|\(1\)/.test(value)) return "G1";
  if (/\btwo\b|\(2\)/.test(value)) return "G2";
  if (/\bthree\b|\(3\)/.test(value)) return "G3";
  if (/\bfour\b|\(4\)/.test(value)) return "G4";
  if (/\bfive\b|\(5\)/.test(value)) return "G5";
  if (/\bsix\b|\(6\)/.test(value)) return "G6";
  if (/\bseven\b|\(7\)/.test(value)) return "G7";
  if (/\beight\b|\(8\)/.test(value)) return "G8";
  return null;
};
const batchBaseTitle = (title: string) => title.replace(/\s*\(\d{4}\s*[-–]\s*\d{4}\)\s*$/i, "").trim();
const batchSection = (title: string) => {
  const base = batchBaseTitle(title), separator = base.lastIndexOf("-");
  return separator >= 0 ? base.slice(separator + 1).trim().toLowerCase() : "";
};
const clean = (row: Record<string, string>, key: string, length = 300) => (row[key] ?? "").trim().slice(0, length);
const money = (value: string) => {
  const normalized = value.replace(/\b(?:rs|pkr)\.?/gi, "").replaceAll(",", "").trim();
  return normalized === "" ? 0 : Number(normalized);
};
const splitName = (value: string) => {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  return { firstName: parts.shift() ?? "", lastName: parts.join(" ") || null };
};

type ImportRow = {
  row: number;
  data: Record<string, string>;
  campusId: string;
  classId: string;
  sectionId: string | null;
  yearId: string;
  admissionNumber: string;
  monthlyFee: number;
  openingBalance: number;
};

export async function GET(request:Request){return admissionCsvTemplate(request);}

export async function POST(request: Request) {
  const sameOrigin = requireSameOrigin(request);
  if (sameOrigin) return sameOrigin;
  const auth = await authorize("students.import");
  if (!auth) return Response.json({ error: "You do not have permission to import students." }, { status: 403 });
  if (!(await enforceRateLimit(auth, "student.bulk_import", 120, 600))) return Response.json({ error: "Import limit reached. Try again later." }, { status: 429 });

  const form = await request.formData(), file = form.get("file"), mode = String(form.get("mode") ?? "validate"), requestedCampusId = String(form.get("campusId") ?? "").trim(), targetCampus = auth.campuses.find((campus) => campus.id === requestedCampusId);
  if (!targetCampus) return Response.json({ error: "Select the campus that should receive this student import." }, { status: 400 });
  if (!(file instanceof File) || file.size < 1 || file.size > 2 * 1024 * 1024 || !file.name.toLowerCase().endsWith(".csv")) return Response.json({ error: "Choose a CSV file up to 2 MB." }, { status: 400 });
  const source=await file.text();
  if(isAdmissionCsv(parseCsv(source)))return importAdmissionCsv(source,form,auth,request);
  const parsed = parseStudentFile(source);
  if (parsed.length < 2) return Response.json({ error: "The CSV must include a header and at least one student." }, { status: 400 });
  if (parsed.length > 401) return Response.json({ error: "Import a maximum of 400 students at one time." }, { status: 400 });
  const headers = parsed[0].map(normalizeHeader);
  if (headers.length !== expectedHeaders.length || headers.some((header, index) => header !== expectedHeaders[index])) return Response.json({ error: "Use the supplied student CSV template and keep its 12 columns in the same order.", supported: expectedHeaders }, { status: 400 });

  const [classes, sections, year, existingStudents, guardians] = await Promise.all([
    env.DB.prepare("SELECT id,campus_id,lower(name) name,upper(code) code FROM classes WHERE organization_id=?1 AND status='active'").bind(auth.organizationId).all<{ id: string; campus_id: string | null; name: string; code: string }>(),
    env.DB.prepare("SELECT id,campus_id,class_id,lower(name) name,lower(code) code FROM sections WHERE organization_id=?1 AND status='active'").bind(auth.organizationId).all<{ id: string; campus_id: string; class_id: string; name: string; code: string }>(),
    env.DB.prepare("SELECT id FROM academic_years WHERE organization_id=?1 AND is_current=1 AND status!='archived' LIMIT 1").bind(auth.organizationId).first<{ id: string }>(),
    env.DB.prepare("SELECT upper(admission_number) admission_number FROM students WHERE organization_id=?1").bind(auth.organizationId).all<{ admission_number: string }>(),
    env.DB.prepare("SELECT id,lower(coalesce(national_id,'')) national_id,lower(primary_phone) primary_phone FROM guardians WHERE organization_id=?1 AND status='active'").bind(auth.organizationId).all<{ id: string; national_id: string; primary_phone: string }>(),
  ]);
  const existingNumbers = new Set(existingStudents.results.map((row) => row.admission_number)), seenNumbers = new Set<string>(), rows: ImportRow[] = [], errors: { row: number; field: string; message: string }[] = [];

  parsed.slice(1).forEach((values, index) => {
    const rowNumber = index + 2, data = Object.fromEntries(headers.map((header, valueIndex) => [header, values[valueIndex] ?? ""]));
    const admissionNumber = clean(data, "admission_no", 40).toUpperCase(), admittedOn = normalizeDate(clean(data, "admission_date", 10)), rawBatchTitle = clean(data, "batch_title", 120), batchTitle = rawBatchTitle.toLowerCase(), studentName = clean(data, "student_name", 160), monthlyFee = money(clean(data, "per_month_fee", 30)), openingBalance = money(clean(data, "balance_due", 30));
    data.admission_date = admittedOn;
    const gradeCode = legacyGradeCode(batchTitle), baseTitle = batchBaseTitle(batchTitle), sectionTitle = batchSection(batchTitle);
    const classMatches = classes.results.filter((item) => {
      const matchesTitle = item.name === batchTitle || item.name === baseTitle || (!!gradeCode && item.code.endsWith(`-${gradeCode}`));
      const allowedCampus = item.campus_id === null || auth.allowedCampusIds.has(item.campus_id);
      const selectedCampus = item.campus_id === null || item.campus_id === requestedCampusId;
      return matchesTitle && allowedCampus && selectedCampus;
    });
    const schoolClass = classMatches[0], campusId = schoolClass?.campus_id ?? requestedCampusId;
    const sectionId = sections.results.find((item) => item.class_id === schoolClass?.id && item.campus_id === campusId && (item.name === sectionTitle || item.code === sectionTitle))?.id ?? null;
    if (!admissionNumber) errors.push({ row: rowNumber, field: "Admission No", message: "Required." });
    if (admissionNumber && (existingNumbers.has(admissionNumber) || seenNumbers.has(admissionNumber))) errors.push({ row: rowNumber, field: "Admission No", message: "Already exists." });
    if (!admittedOn || !isoDate.test(admittedOn)) errors.push({ row: rowNumber, field: "Admission Date", message: "Use DD-MM-YYYY or YYYY-MM-DD." });
    if (!batchTitle) errors.push({ row: rowNumber, field: "Batch Title", message: "Required." });
    else if (classMatches.length === 0) errors.push({ row: rowNumber, field: "Batch Title", message: "No active class/batch with this title was found in the selected campus." });
    else if (classMatches.length > 1) errors.push({ row: rowNumber, field: "Batch Title", message: "This title exists in more than one campus; select a campus before importing." });
    else if (!campusId) errors.push({ row: rowNumber, field: "Batch Title", message: "Select a campus before importing school-wide classes." });
    if (!studentName) errors.push({ row: rowNumber, field: "Student Name", message: "Required." });
    if (!Number.isFinite(monthlyFee) || monthlyFee < 0 || !Number.isInteger(monthlyFee)) errors.push({ row: rowNumber, field: "Per Month Fee", message: "Enter a whole PKR amount of zero or more." });
    if (!Number.isFinite(openingBalance) || !Number.isInteger(openingBalance)) errors.push({ row: rowNumber, field: "Balance Due", message: "Enter a whole PKR amount. Use a negative amount for an advance/credit balance." });
    if (!year) errors.push({ row: rowNumber, field: "Batch Title", message: "Set the current academic year before importing." });
    seenNumbers.add(admissionNumber);
    rows.push({ row: rowNumber, data, campusId, classId: schoolClass?.id ?? "", sectionId, yearId: year?.id ?? "", admissionNumber, monthlyFee, openingBalance });
  });

  if (mode !== "commit" || errors.length) {
    const invalidRows = new Set(errors.map((error) => error.row)).size;
    return Response.json({ ok: errors.length === 0, mode: "validation", total: rows.length, valid: rows.length - invalidRows, invalid: invalidRows, errors: errors.slice(0, 200) });
  }

  const guardianByNationalId = new Map(guardians.results.filter((row) => row.national_id).map((row) => [row.national_id, row.id])), guardianByPhone = new Map(guardians.results.filter((row) => row.primary_phone).map((row) => [row.primary_phone, row.id])), statements = [];
  for (const item of rows) {
    const studentId = crypto.randomUUID(), student = splitName(clean(item.data, "student_name", 160)), father = splitName(clean(item.data, "father_name", 160)), fatherCnic = clean(item.data, "father_cnic", 40), fatherPhone = clean(item.data, "father_contact_no", 30), address = clean(item.data, "address", 500);
    statements.push(
      env.DB.prepare("INSERT INTO students (id,organization_id,home_campus_id,admission_number,first_name,last_name,national_id,address_line1,mother_occupation,monthly_fee,opening_balance_due,enrollment_status,admitted_on) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'active',?12)").bind(studentId, auth.organizationId, item.campusId, item.admissionNumber, student.firstName, student.lastName, clean(item.data, "student_cnic", 40) || null, address || null, clean(item.data, "mother_occupation", 120) || null, item.monthlyFee, item.openingBalance, clean(item.data, "admission_date", 10)),
      env.DB.prepare("INSERT INTO enrollments (id,organization_id,student_id,academic_year_id,campus_id,class_id,section_id,status,enrolled_on) VALUES (?1,?2,?3,?4,?5,?6,?7,'active',?8)").bind(crypto.randomUUID(), auth.organizationId, studentId, item.yearId, item.campusId, item.classId, item.sectionId, clean(item.data, "admission_date", 10)),
    );
    if (father.firstName || fatherCnic || fatherPhone) {
      const cnicKey = fatherCnic.toLowerCase(), phoneKey = fatherPhone.toLowerCase();
      let guardianId = guardianByNationalId.get(cnicKey) ?? guardianByPhone.get(phoneKey);
      if (!guardianId) {
        guardianId = crypto.randomUUID();
        statements.push(env.DB.prepare("INSERT INTO guardians (id,organization_id,first_name,last_name,national_id,primary_phone,address,status) VALUES (?1,?2,?3,?4,?5,?6,?7,'active')").bind(guardianId, auth.organizationId, father.firstName || "Father", father.lastName, fatherCnic || null, fatherPhone || "Not provided", address || null));
        if (cnicKey) guardianByNationalId.set(cnicKey, guardianId);
        if (phoneKey) guardianByPhone.set(phoneKey, guardianId);
      }
      statements.push(env.DB.prepare("INSERT OR IGNORE INTO student_guardians (student_id,guardian_id,relationship,is_primary,legal_guardian,receives_academic,receives_financial) VALUES (?1,?2,'Father',1,1,1,1)").bind(studentId, guardianId));
    }
  }
  statements.push(env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,outcome,metadata_json) VALUES (?1,?2,?3,'student.bulk_import','students','success',?4)").bind(crypto.randomUUID(), auth.organizationId, auth.userId, JSON.stringify({ count: rows.length, file: file.name.slice(0, 120), template: "student-register-v2" })));
  try {
    await env.DB.batch(statements);
    return Response.json({ ok: true, mode: "commit", imported: rows.length, campusId: targetCampus.id, campusName: targetCampus.name });
  } catch {
    return Response.json({ error: "The import could not be completed; the validated batch was not applied." }, { status: 409 });
  }
}
