import { effectiveInstitutionDetails, readInstitutionDetails } from "./institution-profile";

export function escapeReportText(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]!);
}

const escape = escapeReportText;
const printStyles = `
@page { size:A4 portrait; margin:9mm 7mm 13mm; @bottom-center {content:"Page " counter(page) " of " counter(pages);font:9pt Arial,sans-serif;color:#313638} }
* {box-sizing:border-box}
body {margin:0;background:#edf0f1;color:#171a1b;font:14px/1.38 Arial,"Noto Sans Arabic",sans-serif}
main {max-width:210mm;margin:18px auto;background:white;padding:7mm;box-shadow:0 1px 8px #22334424}
.identity {display:grid;grid-template-columns:10% minmax(0,1.4fr) minmax(0,1fr) 10%;gap:1.5%;align-items:center;padding:2.3mm;border:1px solid #93978a;background:#f5ffc9}
.logo,.portrait img {width:100%;height:100%;object-fit:contain}
.logo {max-height:25mm}.school h1 {font-size:clamp(15px,2vw,21px);line-height:1.1;text-transform:uppercase;margin:0 0 2px}
.campus {color:#9c2631;font-weight:700}.school address {font-style:normal;margin:4px 0 2px}
.contact {display:flex;flex-wrap:wrap;gap:0 10px}.school,.identity dd {overflow-wrap:anywhere}
.details {margin:0;font-size:11px}.details div {display:grid;grid-template-columns:40% 1fr;gap:3px;padding:1px 0}
.details dt {color:#354137}.details dd {margin:0;font-weight:650}
.portrait {width:100%;height:22mm;border:1px solid #999f8d;border-radius:9px;display:grid;place-items:center;position:relative;overflow:hidden;color:#53604f;text-align:center;font-size:10px}
.portrait img {position:absolute;inset:0;background:#f5ffc9}
.values {display:flex;border:1px solid #939799;background:#e3e4e5;margin:2.4mm 0 1.5mm;padding:2.5mm 0}
.values div {flex:1;text-align:center;min-width:0;padding:1mm;overflow-wrap:anywhere}.values div+div {border-left:1px solid #babdbf}
.values span {display:block;font-size:11px}.values strong {display:block;font-size:14px;margin-top:2px;font-variant-numeric:tabular-nums}
h2 {margin:0 0 1.5mm;background:#c4d5ff;border:1px solid #93989e;padding:2mm 4mm;font-size:16px}
.data {border:1px solid #939799;padding:2mm 3mm;min-height:105mm}
h3 {font-size:13px;margin:3mm 0 1.3mm;break-after:avoid}
table {width:100%;border-collapse:collapse;font-size:11px;table-layout:auto}
th,td {border:1px solid #c9cdd0;padding:1.15mm;vertical-align:top;overflow-wrap:anywhere}
th {background:#edf1f4;text-align:start}tbody tr:nth-child(even) {background:#f8fafb}thead {display:table-header-group}
.historical {table-layout:fixed}.historical th:nth-child(1){width:14%}.historical th:nth-child(2){width:17%}.historical th:nth-child(3){width:31%}.historical th:nth-child(4),.historical th:nth-child(5){width:12%}.historical th:nth-child(6){width:14%}
tr {break-inside:avoid}.note {margin:4mm 0 1mm;color:#495459;font-size:11px}.school {font-size:11px}
.actions {display:flex;justify-content:center;padding:0 0 18px}.actions button {font:inherit;padding:.65rem 1.3rem;background:#253c64;color:white;border:0;border-radius:6px;cursor:pointer}
@media screen and (max-width:620px){main{margin:0;padding:8px}.identity{grid-template-columns:13% 1fr 15%}.school{grid-column:2}.details{grid-row:2;grid-column:1/-1}.portrait{grid-column:3;grid-row:1}.values{flex-wrap:wrap}.data{overflow-x:auto}}
@media print {body{background:white}main{box-shadow:none;max-width:none;margin:0;padding:0}.actions{display:none}.identity,.values,h2{break-inside:avoid;break-after:avoid}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}.data{min-height:195mm;box-decoration-break:clone}}
`;

export function studentReportPrint(student: Record<string, unknown>, campusId: string, title: string,
  values: Array<[string, string]>, content: string, generatedAt = new Date()) {
  const contact = effectiveInstitutionDetails({
    email: String(student.school_email || ""), phone: String(student.school_phone || ""), website: String(student.school_website || ""),
  }, readInstitutionDetails(student.campus_details));
  const address = Number(student.use_school_address ?? 1) ? student.school_address : student.campus_address;
  let date: string;
  try { date = generatedAt.toLocaleDateString("en-GB", {day:"2-digit",month:"short",year:"numeric",timeZone:String(student.timezone || "Asia/Karachi")}); }
  catch { date = generatedAt.toISOString().slice(0,10); }
  const facts = [["Current date",date],["Admission no.",student.admission_number],["Student",student.student_name],
    ["Guardian",student.guardian_name],["Class",student.placement],["Academic year",student.academic_year_name],["Guardian phone",student.guardian_phone]];
  const picture = student.photo_asset_id ? '<img alt="Student photo" src="/api/assets/'+encodeURIComponent(String(student.photo_asset_id))+'?preview=1" onerror="this.hidden=true">' : "";
  const logo = "/api/configuration/branding"+(student.branding_campus ? "?campusId="+encodeURIComponent(campusId) : "");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} · ${escape(student.student_name)}</title><style>${printStyles}</style></head><body>
  <main><header class="identity"><img class="logo" src="${escape(logo)}" alt="School logo"><section class="school"><h1 dir="auto">${escape(student.school_name)}</h1><span class="campus">${escape(student.campus_name)}</span><address>${escape(address)}</address><div class="contact">${[contact.website,contact.email,contact.phone].filter(Boolean).map(x=>"<span>"+escape(x)+"</span>").join("")}</div></section>
  <dl class="details">${facts.map(([label,value])=>"<div><dt>"+escape(label)+"</dt><dd dir='auto'>"+escape(value||"—")+"</dd></div>").join("")}</dl>
  <div class="portrait"><span>Photo unavailable</span>${picture}</div></header>
  <section class="values" aria-label="Statement totals">${values.map(([k,v])=>"<div><span>"+escape(k)+"</span><strong>"+escape(v)+"</strong></div>").join("")}</section>
  <h2>${escape(title)}</h2><section class="data">${content}</section></main>
  <div class="actions"><button type="button" onclick="window.print()">Print / Save PDF</button></div></body></html>`;
}
