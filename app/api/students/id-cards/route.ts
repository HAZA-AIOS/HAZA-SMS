import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";

export const dynamic = "force-dynamic";

const esc = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>'"]/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[
        character
      ]!,
  );

type StudentCard = {
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string | null;
  date_of_birth: string | null;
  photo_asset_id: string | null;
  home_campus_id: string;
  campus_name: string;
  class_name: string | null;
  section_name: string | null;
  roll_number: string | null;
  academic_year_name: string | null;
  school_name: string;
  school_address: string | null;
  school_phone: string | null;
  school_email: string | null;
  school_website: string | null;
  campus_address: string | null;
};

export async function GET(request: Request) {
  const auth = await authorize("students.view");
  if (!auth)
    return new Response("You do not have permission to print student ID cards.", {
      status: 403,
    });

  const rawIds = new URL(request.url).searchParams.get("ids") ?? "";
  const ids = Array.from(
    new Set(
      rawIds
        .split(",")
        .map((id) => id.trim().slice(0, 80))
        .filter(Boolean),
    ),
  ).slice(0, 100);
  if (!ids.length)
    return new Response("Select at least one student to print.", { status: 400 });

  const placeholders = ids.map((_, index) => `?${index + 2}`).join(",");
  const students = await env.DB.prepare(
    `SELECT s.id,s.admission_number,s.first_name,s.last_name,s.date_of_birth,s.photo_asset_id,s.home_campus_id,
      c.name campus_name,cs.address campus_address,cl.name class_name,se.name section_name,e.roll_number,
      y.name academic_year_name,o.name school_name,os.address school_address,os.phone school_phone,
      os.email school_email,os.website school_website
    FROM students s
    JOIN organizations o ON o.id=s.organization_id
    LEFT JOIN organization_settings os ON os.organization_id=o.id
    JOIN campuses c ON c.id=s.home_campus_id
    LEFT JOIN campus_settings cs ON cs.campus_id=c.id
    LEFT JOIN academic_years y ON y.organization_id=s.organization_id AND y.is_current=1
    LEFT JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND e.status='active' AND e.academic_year_id=y.id
    LEFT JOIN classes cl ON cl.id=e.class_id
    LEFT JOIN sections se ON se.id=e.section_id
    WHERE s.organization_id=?1 AND s.enrollment_status<>'archived' AND s.id IN (${placeholders})
    ORDER BY s.admission_number COLLATE NOCASE,s.first_name,s.last_name`,
  )
    .bind(auth.organizationId, ...ids)
    .all<StudentCard>();

  if (!students.results.length)
    return new Response("No printable student records were found.", { status: 404 });

  for (const campusId of new Set(students.results.map((student) => student.home_campus_id))) {
    if(auth.activeCampusId && campusId!==auth.activeCampusId) return new Response("Student is outside the selected campus.",{status:403});
    const denied = await requireCampusAccess(auth, campusId, "student.id_card.print");
    if (denied) return denied;
  }

  const cardMarkup = students.results.map((student) => {
      const fullName = `${student.first_name} ${student.last_name ?? ""}`.trim();
      const photo = student.photo_asset_id
        ? `<img class="photo" src="/api/assets/${encodeURIComponent(student.photo_asset_id)}?preview=1" alt="${esc(fullName)}">`
        : `<div class="photo placeholder">${esc(student.first_name[0])}${esc(student.last_name?.[0] ?? "")}</div>`;
      return `<article class="id-card">
        <header><img src="/tms-original-logo-transparent.png" alt="School logo"><div><h1>${esc(student.school_name)}</h1><p>${esc(student.campus_name)}</p></div><b>STUDENT</b></header>
        <main>${photo}<section><h2>${esc(fullName)}</h2><dl><div><dt>Admission No.</dt><dd>${esc(student.admission_number)}</dd></div><div><dt>Class</dt><dd>${esc(student.class_name || "Not assigned")}</dd></div><div><dt>Section</dt><dd>${esc(student.section_name || "Not assigned")}</dd></div><div><dt>Roll No.</dt><dd>${esc(student.roll_number || "—")}</dd></div></dl></section></main>
        <footer><span>${esc(student.school_website || "www.thementorschools.com")}</span><b>${esc(student.school_email || "info@thementorschools.com")}</b></footer>
      </article>`;
    });
  const pages: string[] = [];
  for (let index = 0; index < cardMarkup.length; index += 8)
    pages.push(`<section class="sheet">${cardMarkup.slice(index, index + 8).join("")}</section>`);

  await env.DB.prepare(
    "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'student.id_cards.print','student_batch',?4,'success',?5)",
  )
    .bind(
      crypto.randomUUID(),
      auth.organizationId,
      auth.userId,
      students.results[0].id,
      JSON.stringify({ count: students.results.length, studentIds: students.results.map((v) => v.id) }),
    )
    .run();

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Student ID Cards</title><style>
    @page{size:A4 portrait;margin:10mm}*{box-sizing:border-box}body{margin:0;background:#e9edf2;color:#152438;font:12px Arial,sans-serif}.actions{position:sticky;top:0;z-index:2;display:flex;justify-content:center;gap:10px;padding:12px;background:#111b2d}.actions button{border:0;border-radius:8px;background:#7456de;color:white;padding:10px 18px;font-weight:700;cursor:pointer}.actions span{align-self:center;color:#dce5f3}.sheet{display:grid;grid-template-columns:repeat(2,85.6mm);grid-template-rows:repeat(4,54mm);gap:7mm 6mm;justify-content:center;align-content:start;min-height:277mm;padding:10mm;page-break-after:always;break-after:page}.sheet:last-child{page-break-after:auto;break-after:auto}.id-card{position:relative;overflow:hidden;width:85.6mm;height:54mm;background:white;border:1px solid #173f63;border-radius:3.5mm;break-inside:avoid;page-break-inside:avoid;box-shadow:0 4px 14px #27364a2b}.id-card:after{content:"";position:absolute;right:-18mm;bottom:-24mm;width:48mm;height:48mm;border:8mm solid #d7b23a22;border-radius:50%}.id-card header{height:14mm;display:flex;align-items:center;gap:2.5mm;padding:1.6mm 3mm;background:#173f63;color:white;border-bottom:1.4mm solid #d3a322}.id-card header img{width:10mm;height:10mm;object-fit:contain;background:white;border-radius:50%;padding:.6mm}.id-card header div{min-width:0;flex:1}.id-card h1{margin:0;font-size:4mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.id-card header p{margin:.8mm 0 0;font-size:2.3mm;opacity:.85}.id-card header>b{font-size:2.3mm;letter-spacing:.6mm}.id-card main{display:flex;gap:3mm;height:32mm;padding:3mm}.photo{width:22mm;height:27mm;object-fit:cover;border:1px solid #aab9c8;border-radius:2mm;background:#eef2f5}.photo.placeholder{display:grid;place-items:center;background:#e8edf5;color:#173f63;font-size:8mm;font-weight:800}.id-card main section{min-width:0;flex:1}.id-card h2{margin:0 0 1.6mm;color:#173f63;font-size:4.2mm;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}dl{margin:0}dl div{display:flex;justify-content:space-between;gap:2mm;padding:.75mm 0;border-bottom:.25mm solid #dbe2e9}dt{color:#6b7580;font-size:2.25mm}dd{margin:0;max-width:32mm;text-align:right;font-size:2.35mm;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.id-card footer{position:absolute;bottom:0;left:0;right:0;z-index:1;display:flex;justify-content:space-between;gap:2mm;height:6.5mm;padding:1.7mm 3mm;background:#eff3f6;color:#3e4d5a;font-size:2mm}.id-card footer span,.id-card footer b{max-width:39mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    @media print{body{background:white}.actions{display:none}.sheet{min-height:277mm;padding:0;gap:7mm 6mm}.id-card{box-shadow:none}}
    @media(max-width:760px){.sheet{grid-template-columns:85.6mm}.actions span{display:none}}
  </style></head><body><div class="actions"><button onclick="window.print()">Print / Save PDF</button><span>${students.results.length} student ID card${students.results.length === 1 ? "" : "s"} ready · 8 per A4 page</span></div>${pages.join("")}</body></html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "content-security-policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self'",
    },
  });
}
