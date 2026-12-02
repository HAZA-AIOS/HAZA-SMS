import type { D1Database } from "@cloudflare/workers-types";

type Source = Record<string, string>;
type Entry = { studentId: string; key: string; data: Source };

export function prepareAttendanceHistory(
  rows: { row_number: number; status: string; data_json: string }[],
  students: ReadonlyMap<string, string>,
): Entry[] {
  const keys = new Set<string>();
  return rows.map(({ row_number: row, status, data_json }) => {
    const fail = (reason: string): never => { throw new Error(`Row ${row}: ${reason}`); };
    if (status !== "valid") fail("The entire batch must be valid.");
    const data = JSON.parse(data_json) as Source;
    const official = String(data.admission_number || "").trim().toUpperCase();
    const studentId = students.get(official) ?? fail("The student does not belong to this campus.");
    const code = (field: string, required = false) => {
      const value = String(data[field] || "").trim();
      if ((!value && required) || (value && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(value))) fail(`Invalid ${field}.`);
      return value;
    };
    const count = (field: string, required = false) => {
      const value = String(data[field] || "").trim();
      if (!value && !required) return null;
      if (!/^\d{1,3}$/.test(value) || Number(value) > 366) fail(`${field} must be a whole number of days between 0 and 366.`);
      return Number(value);
    };
    const year = code("year_code", true), term = code("term_code"), cls = code("class_code");
    const working = count("working_days", true)!, present = count("present_days", true)!;
    const absent = count("absent_days"), late = count("late_days");
    // Late days can be a subset of present days. Do not infer leave or late marks.
    if (present + (absent ?? 0) > working || (late ?? 0) > working) fail("Attendance totals exceed working days.");
    const key = JSON.stringify([studentId, year.toUpperCase(), term.toUpperCase(), cls.toUpperCase()]);
    if (keys.has(key)) fail("Repeated attendance summary for the same student, year, term and class.");
    keys.add(key);
    return { studentId, key, data: {
      admission_number: official, year_code: year, term_code: term, class_code: cls,
      working_days: String(working), present_days: String(present),
      absent_days: absent === null ? "" : String(absent),
      late_days: late === null ? "" : String(late),
    } };
  });
}

export async function postAttendanceHistory(
  db: D1Database, org: string, campus: string, user: string, batch: string, total: number,
) {
  const [staged, people] = await Promise.all([
    db.prepare("SELECT row_number,status,data_json FROM migration_staging_rows WHERE batch_id=?1 ORDER BY row_number")
      .bind(batch).all<{row_number:number;status:string;data_json:string}>(),
    db.prepare("SELECT s.id,upper(s.admission_number) admission_number FROM students s JOIN campuses c ON c.id=s.home_campus_id AND c.organization_id=s.organization_id WHERE s.organization_id=?1 AND s.home_campus_id=?2 AND c.status='active' AND upper(s.admission_number) IN (SELECT upper(trim(json_extract(data_json,'$.admission_number'))) FROM migration_staging_rows WHERE batch_id=?3)")
      .bind(org,campus,batch).all<{id:string;admission_number:string}>(),
  ]);
  if (!total || total > 500 || staged.results.length !== total) throw new Error("The staged attendance batch is incomplete.");
  const entries = prepareAttendanceHistory(staged.results, new Map(people.results.map(s=>[s.admission_number,s.id])));
  const pending = "EXISTS(SELECT 1 FROM migration_batches WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='validated')";
  const statements = [];
  for (const e of entries) {
    // Unique scope keys make a replay or a conflicting second batch fail atomically.
    statements.push(db.prepare(`INSERT INTO person_historical_records (id,organization_id,campus_id,student_id,record_type,record_key,data_json,migration_batch_id,posted_by)
      SELECT ?4,?2,?3,?5,'attendance_history',?6,?7,?1,?8 WHERE ${pending}`)
      .bind(batch,org,campus,crypto.randomUUID(),e.studentId,e.key,JSON.stringify(e.data),user));
  }
  statements.push(db.prepare(`INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json)
    SELECT ?4,?2,?3,?5,'migration.attendance_history.post','migration_batch',?1,'success',?6 WHERE ${pending}`)
    .bind(batch,org,campus,crypto.randomUUID(),user,JSON.stringify({rows:entries.length})));
  statements.push(db.prepare("UPDATE migration_batches SET status='posted',posted_by=?4,posted_at=unixepoch()*1000 WHERE id=?1 AND organization_id=?2 AND campus_id=?3 AND status='validated'")
    .bind(batch,org,campus,user));
  let result;
  try { result = await db.batch(statements); }
  catch (error) {
    if (String(error).includes("UNIQUE constraint failed")) throw new Error("An attendance summary already exists for this student, year, term and class. Nothing new was posted.");
    throw new Error("Attendance posting failed. Review the saved batch before trying again.");
  }
  if (!result.at(-1)?.meta.changes) throw new Error("This attendance batch is no longer pending.");
  return entries.length;
}
