import {studentMonthlyFee} from "../../../../lib/student-fee-summary";
import {admissionExtraFields,admissionText} from "../../../../lib/student-admission";
import { env } from "cloudflare:workers";
import { authorize, requireCampusAccess } from "../../../../lib/authorization";
import { requireSameOrigin } from "../../../../lib/security";

export const dynamic = "force-dynamic";
const clean = (value: unknown, length = 500) =>
  typeof value === "string" ? value.trim().slice(0, length) : "";
const fields = [
  "preferredName",
  "bloodGroup",
  "nationality",
  "religion",
  "nationalId",
  "placeOfBirth",
  "motherTongue",
  "domicileDistrict",
  "identityMark",
  "admissionCategory",
  "admissionSource",
  "previousAdmissionNumber",
  "phone",
  "email",
  "addressLine1",
  "addressLine2",
  "city",
  "province",
  "postalCode",
  "emergencyContactName",
  "emergencyContactPhone",
  "emergencyContactRelation",
  "medicalNotes",
  "allergies",
  "dietaryRequirements",
  "specialNeeds",
  "accessibilityNotes",
  "doctorName",
  "doctorPhone",
  "vaccinationNotes",
  "previousSchool",
  "previousClass",
  "profileNotes",
  "motherOccupation",
  "monthlyFee",
  "openingBalanceDue",
] as const;
const columns = [
  "preferred_name",
  "blood_group",
  "nationality",
  "religion",
  "national_id",
  "place_of_birth",
  "mother_tongue",
  "domicile_district",
  "identity_mark",
  "admission_category",
  "admission_source",
  "previous_admission_number",
  "phone",
  "email",
  "address_line1",
  "address_line2",
  "city",
  "province",
  "postal_code",
  "emergency_contact_name",
  "emergency_contact_phone",
  "emergency_contact_relation",
  "medical_notes",
  "allergies",
  "dietary_requirements",
  "special_needs",
  "accessibility_notes",
  "doctor_name",
  "doctor_phone",
  "vaccination_notes",
  "previous_school",
  "previous_class",
  "profile_notes",
  "mother_occupation",
  "monthly_fee",
  "opening_balance_due",
];

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await authorize("students.view");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to view student profiles." },
      { status: 403 },
    );
  const { id } = await params;
  const student = await env.DB.prepare(
    `SELECT s.*,c.name campus_name,sa.id photo_asset_id FROM students s JOIN campuses c ON c.id=s.home_campus_id LEFT JOIN storage_assets sa ON sa.id=s.photo_asset_id WHERE s.id=?1 AND s.organization_id=?2`,
  )
    .bind(id, auth.organizationId)
    .first();
  if (!student || (auth.activeCampusId && student.home_campus_id !== auth.activeCampusId))
    return Response.json({ error: "Student not found." }, { status: 404 });
  const denied = await requireCampusAccess(
    auth,
    (student as { home_campus_id: string }).home_campus_id,
    "student.profile.view",
  );
  if (denied) return denied;
  const [enrollments, enrollmentEvents, documents, activity, familyContact] =
    await Promise.all([
      env.DB.prepare(
        `SELECT e.id,e.academic_year_id,e.campus_id,e.class_id,e.section_id,e.status,e.roll_number,e.enrolled_on,e.ended_on,y.name academic_year,c.name campus_name,g.name grade_level_name,cl.name class_name,se.name section_name FROM enrollments e JOIN academic_years y ON y.id=e.academic_year_id JOIN campuses c ON c.id=e.campus_id LEFT JOIN classes cl ON cl.id=e.class_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id LEFT JOIN sections se ON se.id=e.section_id WHERE e.student_id=?1 AND e.organization_id=?2 ORDER BY y.starts_on DESC`,
      )
        .bind(id, auth.organizationId)
        .all(),
      env.DB.prepare(
        `SELECT ev.id,ev.event_type,ev.effective_on,ev.reason,ev.notes,fc.name from_campus,tc.name to_campus,fcl.name from_class,tcl.name to_class,u.display_name performed_by FROM enrollment_events ev LEFT JOIN campuses fc ON fc.id=ev.from_campus_id LEFT JOIN campuses tc ON tc.id=ev.to_campus_id LEFT JOIN classes fcl ON fcl.id=ev.from_class_id LEFT JOIN classes tcl ON tcl.id=ev.to_class_id LEFT JOIN users u ON u.id=ev.performed_by WHERE ev.student_id=?1 AND ev.organization_id=?2 ORDER BY ev.effective_on DESC,ev.created_at DESC`,
      )
        .bind(id, auth.organizationId)
        .all(),
      env.DB.prepare(
        `SELECT d.id,d.document_type,d.title,d.notes,d.issued_on,d.expires_on,d.status,d.verification_status,d.is_required,d.version,d.verified_at,d.created_at,a.id asset_id,a.original_name,a.content_type,a.size_bytes,u.display_name verified_by_name FROM student_documents d JOIN storage_assets a ON a.id=d.asset_id LEFT JOIN users u ON u.id=d.verified_by WHERE d.student_id=?1 AND d.organization_id=?2 ORDER BY d.status='active' DESC,d.created_at DESC`,
      )
        .bind(id, auth.organizationId)
        .all(),
      env.DB.prepare(
        `SELECT a.id,a.action,a.outcome,a.created_at,u.display_name actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_user_id WHERE a.organization_id=?1 AND a.entity_type='student' AND a.entity_id=?2 ORDER BY a.created_at DESC LIMIT 30`,
      )
        .bind(auth.organizationId, id)
        .all(),
      auth.permissions.has("students.edit") && !auth.personalStudent && !auth.personalParent && !auth.personalStaff
        ? env.DB.prepare("SELECT phone,email,home_address FROM student_family_contacts WHERE organization_id=?1 AND student_id=?2").bind(auth.organizationId,id).first()
        : Promise.resolve(null),
    ]);
  await env.DB.prepare(
    "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'student.profile.view','student',?5,'success')",
  )
    .bind(
      crypto.randomUUID(),
      auth.organizationId,
      (student as { home_campus_id: string }).home_campus_id,
      auth.userId,
      id,
    )
    .run();
  const fee = await studentMonthlyFee(env.DB,auth.organizationId,id,new Date().toISOString().slice(0,10));
  if(fee&&student){(student as Record<string,unknown>).monthly_fee=fee.amount;(student as Record<string,unknown>).fee_managed_by_package="yes";}
  return Response.json({
    student,
    enrollments: enrollments.results,
    enrollmentEvents: enrollmentEvents.results,
    documents: documents.results,
    activity: activity.results,
    familyContact,
  }, {headers:{"Cache-Control":"private, no-store"}});
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const sameOrigin = requireSameOrigin(request);
  if (sameOrigin) return sameOrigin;
  const auth = await authorize("students.edit");
  if (!auth)
    return Response.json(
      { error: "You do not have permission to edit student profiles." },
      { status: 403 },
    );
  const { id } = await params,
    body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
  if (!body)
    return Response.json(
      { error: "Enter valid profile information." },
      { status: 400 },
    );
  const student = await env.DB.prepare(
    "SELECT home_campus_id,admission_number,previous_admission_number FROM students WHERE id=?1 AND organization_id=?2",
  )
    .bind(id, auth.organizationId)
    .first<{ home_campus_id: string; admission_number: string; previous_admission_number:string|null }>();
  if (!student)
    return Response.json({ error: "Student not found." }, { status: 404 });
  const denied = await requireCampusAccess(
    auth,
    student.home_campus_id,
    "student.profile.update",
  );
  if (denied) return denied;
  const admissionNumber = Object.prototype.hasOwnProperty.call(body,"admissionNumber") ? clean(body.admissionNumber, 41).toUpperCase() : student.admission_number;
  if (!/^[A-Z0-9][A-Z0-9._\/-]{0,39}$/.test(admissionNumber)) return Response.json({error:"Enter an admission number of 1–40 letters, digits, dots, slashes, underscores or hyphens."},{status:400});
  const renumber = admissionNumber !== student.admission_number;
  if (renumber && await env.DB.prepare("SELECT id FROM students WHERE organization_id=?1 AND upper(admission_number)=?2 AND id<>?3").bind(auth.organizationId,admissionNumber,id).first()) return Response.json({error:"That admission number is already assigned."},{status:409});
  const values: (string | number | null)[] = fields.map((field, index) => {
    const value = clean(body[field], index >= 15 ? 2000 : 180);
    if (field === "monthlyFee" || field === "openingBalanceDue")
      return value === "" ? null : Number(value);
    return value || null;
  });
  if(renumber&&!values[fields.indexOf("previousAdmissionNumber")]) values[fields.indexOf("previousAdmissionNumber")]=student.previous_admission_number||student.admission_number;
  if (values[13] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(values[13])))
    return Response.json(
      { error: "Enter a valid email address." },
      { status: 400 },
    );
  if (
    values
      .slice(-2)
      .some(
        (value) =>
          value !== null && (!Number.isInteger(value) || Number(value) < 0),
      )
  )
    return Response.json(
      {
        error:
          "Monthly fee and opening balance must be whole PKR amounts of zero or more.",
      },
      { status: 400 },
    );
  const fee = await studentMonthlyFee(env.DB,auth.organizationId,id,new Date().toISOString().slice(0,10));
  if(fee) values[fields.indexOf("monthlyFee")]=fee.amount;
  const existingAdmission = await env.DB.prepare("SELECT admission_details_json FROM students WHERE id=?1 AND organization_id=?2").bind(id,auth.organizationId).first<{admission_details_json:string}>();
  const admissionDetails=JSON.parse(existingAdmission?.admission_details_json||"{}");
  for(const key of admissionExtraFields)if(Object.prototype.hasOwnProperty.call(body,"admission_"+key))admissionDetails[key]=admissionText(body["admission_"+key]);
  const assignments = columns
    .map((column, index) => `${column}=?${index + 1}`)
    .join(",");
  await env.DB.batch([
    ...(renumber ? [
      env.DB.prepare("UPDATE students SET admission_number=?1,previous_admission_number=coalesce(nullif(previous_admission_number,''),?2),updated_at=unixepoch()*1000 WHERE id=?3 AND organization_id=?4").bind(admissionNumber,student.admission_number,id,auth.organizationId),
      env.DB.prepare("UPDATE migration_staging_rows SET data_json=json_set(data_json,'$.source_admission_number',coalesce(json_extract(data_json,'$.source_admission_number'),json_extract(data_json,'$.admission_number')),'$.admission_number',?1),source_key=CASE WHEN upper(source_key)=upper(?2) THEN ?1 ELSE source_key END WHERE batch_id IN (SELECT id FROM migration_batches WHERE organization_id=?3) AND upper(json_extract(data_json,'$.admission_number'))=upper(?2)").bind(admissionNumber,student.admission_number,auth.organizationId),
      env.DB.prepare("INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(?1,?2,?3,?4,'student.admission_number.update','student',?5,'success',?6)").bind(crypto.randomUUID(),auth.organizationId,student.home_campus_id,auth.userId,id,JSON.stringify({previous:student.admission_number,current:admissionNumber})),
    ] : []),
    env.DB.prepare("UPDATE students SET admission_details_json=?1 WHERE id=?2 AND organization_id=?3").bind(JSON.stringify(admissionDetails),id,auth.organizationId),
    env.DB.prepare(
      `UPDATE students SET ${assignments},updated_at=unixepoch()*1000 WHERE id=?${values.length + 1} AND organization_id=?${values.length + 2}`,
    ).bind(...values, id, auth.organizationId),
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,?4,'student.profile.update','student',?5,'success',?6)",
    ).bind(
      crypto.randomUUID(),
      auth.organizationId,
      student.home_campus_id,
      auth.userId,
      id,
      JSON.stringify({ fields: fields.filter((field) => field in body) }),
    ),
  ]);
  return Response.json({ ok: true });
}
