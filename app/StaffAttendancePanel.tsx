"use client";
import SearchFirstList from "./SearchFirstList";
import "./styles/staff-attendance-register.css";
import { FormEvent, useMemo, useState } from "react";
import { cn, moduleSurface } from "./ui/TailwindPrimitives";
type Row = {
  staff_id: string;
  employee_number: string;
  first_name: string;
  last_name: string | null;
  designation: string;
  department: string | null;
  campus_id: string;
  campus_name: string;
  attendance_id: string | null;
  status: string | null;
  check_in: string | null;
  check_out: string | null;
  late_minutes: number | null;
  worked_minutes: number | null;
  notes: string | null;
};
export type StaffAttendanceData = {
  date: string;
  month: string;
  campusId: string;
  roster: Row[];
  summary: {
    total: number;
    present: number | null;
    absent: number | null;
    late: number | null;
    on_leave: number | null;
  };
  monthly: Array<Record<string, unknown>>;
  corrections: Array<Record<string, unknown>>;
  campuses: { id: string; name: string }[];
  selfService?: boolean;
  canManage: boolean;
  canCorrect: boolean;
};
type LeaveData = {
  types: Array<Record<string, unknown>>;
  requests: Array<Record<string, unknown>>;
  balances: Array<Record<string, unknown>>;
  staff: Array<Record<string, unknown>>;
  academicYears: Array<Record<string, unknown>>;
  canApprove: boolean;
  canManageTypes: boolean;
};
const s = (v: unknown) => String(v ?? "");
const today = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export default function StaffAttendancePanel({
  data: initial,
}: {
  data: StaffAttendanceData;
}) {
  const [exceptionReason,setExceptionReason]=useState("");
  const [data, setData] = useState(initial),
    [tab, setTab] = useState<"daily" | "leave" | "monthly" | "corrections">(
      "daily",
    ),
    [date, setDate] = useState(initial.date),
    [month, setMonth] = useState(initial.month),
    [campus, setCampus] = useState(initial.campusId),
    [rows, setRows] = useState(() =>
      initial.roster.map((v) => ({
        ...v,
        status: v.status || (initial.selfService?"":"present"),
        check_in: v.check_in || (initial.selfService?"":"09:00"),
        check_out: v.check_out || (initial.selfService?"":"13:00"),
        notes: v.notes || "",
      })),
    ),
    [leave, setLeave] = useState<LeaveData | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  async function load(d = date, c = campus, m = month) {
    const q = new URLSearchParams({ date: d, campusId: c, month: m }),
      r = await fetch(`/api/staff-attendance?${q}`, { cache: "no-store" }),
      b = await r.json();
    if (r.ok) {
      setMessage("");
      setData(b);
      setRows(
        b.roster.map((v: Row) => ({
          ...v,
          status: v.status || (b.selfService?"":"present"),
          check_in: v.check_in || (b.selfService?"":"09:00"),
          check_out: v.check_out || (b.selfService?"":"13:00"),
          notes: v.notes || "",
        })),
      );
    } else setMessage(b.error || "Unable to load attendance. Please try again.");
  }
  async function loadLeave() {
    const r = await fetch("/api/staff-leave", { cache: "no-store" }),
      b = await r.json();
    if (r.ok) setLeave(b);
  }
  async function recordOwn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form=e.currentTarget;
    setBusy(true);setMessage("");
    try {
      const payload=Object.fromEntries(new FormData(form).entries());
      const r=await fetch("/api/staff-attendance",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...payload,action:"self_record",date:today()})});
      const b=await r.json();
      if(r.ok){await load(today());setDate(today());setMessage(b.message || "Attendance saved.");}else setMessage(b.error || "Unable to save attendance.");
    }catch{setMessage("Unable to save attendance. Please try again.");}finally{setBusy(false);}
  }
  async function save() {
    setBusy(true);
    const r = await fetch("/api/staff-attendance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          date,
          exceptionReason,
          entries: rows.map((v) => ({
            staffId: v.staff_id,
            status: v.status,
            checkIn: v.check_in,
            checkOut: v.check_out,
            notes: v.notes,
          })),
        }),
      }),
      b = await r.json();
    setBusy(false);
    setMessage(b.error ?? `${b.count} attendance records saved.`);
    if (r.ok) await load();
  }
  async function submit(e: FormEvent<HTMLFormElement>, endpoint: string) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    const payload = Object.fromEntries(new FormData(form).entries()),
      r = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      b = await r.json();
    setBusy(false);
    setMessage(b.error ?? "Saved successfully.");
    if (r.ok) {
      form.reset();
      await loadLeave();
      await load();
    }
  }
  async function decide(endpoint: string, id: unknown, decision: string) {
    setBusy(true);
    const r = await fetch(endpoint, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, decision }),
      }),
      b = await r.json();
    setBusy(false);
    setMessage(b.error ?? `Request ${decision}.`);
    if (r.ok) {
      await loadLeave();
      await load();
    }
  }
  const marked = useMemo(
    () => rows.filter((v) => v.attendance_id).length,
    [rows],
  );
  return (
    <div className={cn("attendance-page",data.selfService && "personal-attendance",moduleSurface)}>
      <div className="phase-heading">
        <div>

          <h1>{data.selfService?"My attendance & leave":"Staff attendance & leave"}</h1>
          {data.selfService && <a href="/attendance-device">Open my registered attendance device</a>}
          <p>
            {data.selfService?"Record your check-in and check-out, view your attendance and apply for leave. Contact the office to correct saved entries.":"Track daily presence, working time, corrections, leave balances and approvals across permitted campuses."}
          </p>
        </div>
        {!data.selfService && <label style={{width:'100%'}}>Office exception reason (required for campuses with location enforcement)<input value={exceptionReason} onChange={e=>setExceptionReason(e.target.value)} placeholder="Explain why the office is entering attendance manually" maxLength={500}/></label>}
        <span className="phase-badge complete">{data.selfService?"Personal staff record":"Live register"}</span>
      </div>
      <section className="attendance-stats">
        <article>
          <span>👥</span>
          <b>{data.summary.total}</b>
          <small>{data.selfService?"MY PROFILE":"ACTIVE STAFF"}</small>
        </article>
        <article>
          <span>✅</span>
          <b>{data.summary.present ?? 0}</b>
          <small>PRESENT TODAY</small>
        </article>
        <article>
          <span>⏰</span>
          <b>{data.summary.late ?? 0}</b>
          <small>LATE ARRIVALS</small>
        </article>
        <article>
          <span>🌿</span>
          <b>{data.summary.on_leave ?? 0}</b>
          <small>ON LEAVE</small>
        </article>
        {!data.selfService && <article>
          <span>📝</span>
          <b>{data.corrections.filter((v) => v.status === "pending").length}</b>
          <small>CORRECTIONS DUE</small>
        </article>}
      </section>
      <section className="attendance-workspace">
        <header>
          <nav className="staff-attendance-tabs" aria-label="Staff Attendance views">
            {([
              ["daily", data.selfService ? "My attendance" : "Daily register"],
              ["leave", data.selfService ? "My leave" : "Leave management"],
              ["monthly", data.selfService ? "My monthly record" : "Monthly summary"],
              ["corrections", "Corrections"],
            ] as const).filter(([k]) => k !== "corrections" || (!data.selfService && data.canCorrect)).map(([k, label]) => (
              <button
                key={k}
                type="button"
                data-attendance-tab={k}
                aria-current={tab === k ? "true" : undefined}
                onClick={() => {
                  setTab(k);
                  if (k === "leave") void loadLeave();
                }}
              >
                {label}
              </button>
            ))}
          </nav>
          {tab !== "leave" && <div className="attendance-filters">
            {data.selfService ? <div className="personal-campus"><small>Registered campus</small><strong>{data.campuses[0]?.name || rows[0]?.campus_name || "Campus unavailable — contact the office"}</strong></div> : <select
              aria-label="Campus"
              value={campus}
              onChange={(e) => {
                setCampus(e.target.value);
                void load(date, e.target.value, month);
              }}
            >
              {!initial.campusId&&<option value="">{data.selfService?"My campus":"All campuses"}</option>}
              {data.campuses.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>}
            {tab === "monthly" ? (
              <input
                aria-label="Attendance month"
                type="month"
                value={month}
                onChange={(e) => {
                  setMonth(e.target.value);
                  void load(date, campus, e.target.value);
                }}
              />
            ) : data.selfService ? <div className="personal-campus"><small>Today</small><strong>{today()}</strong></div> : (
              <input
                aria-label="Attendance date"
                type="date"
                value={date}
                max={today()}
                onChange={(e) => {
                  setDate(e.target.value);
                  void load(e.target.value, campus, month);
                }}
              />
            )}
          </div>}
        </header>
        {message && <p className="attendance-message">{message}</p>}
        {tab === "daily" && (
          <>
            <div className="register-toolbar">
              <div>
                <b>
                  {data.selfService ? (marked ? "Office attendance record" : "Attendance not recorded") : `${marked} of ${rows.length} marked`}
                </b>
                <small>{data.selfService ? "Enter your times below. Saved times can only be corrected by the school office." : "Default working hours 9:00 AM–1:00 PM"}</small>
              </div>
              <div>
                {data.canManage && <button
                  onClick={() =>
                    setRows((v) => v.map((x) => ({ ...x, status: "present" })))
                  }
                >
                  Mark all present
                </button>}
                {data.canManage && (
                  <button className="primary" disabled={busy} onClick={save}>
                    {busy ? "Saving…" : "Save attendance"}
                  </button>
                )}
              </div>
            </div>
            {data.selfService ? <div className="personal-daily-record">
              {!rows.length && <p>No linked staff profile is available. Contact the school office.</p>}
              {rows.map(v => <article key={v.staff_id}>
                <header><div><h2>{v.first_name} {v.last_name}</h2><p>{v.employee_number} · {v.designation}</p></div><span className="attendance-record-status">{v.status ? v.status.replaceAll("_", " ") : "Not marked"}</span></header>
                <dl><div><dt>Date</dt><dd>{date}</dd></div><div><dt>Check in</dt><dd>{v.check_in || "Not recorded"}</dd></div><div><dt>Check out</dt><dd>{v.check_out || "Not recorded"}</dd></div></dl>
                {date === today() && (!v.status || ['present','late'].includes(v.status)) && <div className="personal-clock-actions">
                  <form className="personal-clock-form" onSubmit={recordOwn}>
                    <label>Check-in time<input name="checkIn" type="time" required defaultValue={v.check_in || ""} readOnly={!!v.check_in} key={`in-${v.check_in}`} /></label>
                    <p>{v.check_in ? "Check-in saved. Contact the office for corrections." : "Enter your arrival time, then save check-in."}</p>
                    <button type="submit" disabled={busy || !!v.check_in}>{v.check_in ? "Check-in saved" : busy ? "Saving…" : "Save check-in"}</button>
                  </form>
                  <form className="personal-clock-form" onSubmit={recordOwn}>
                    <input name="checkIn" type="hidden" value={v.check_in || ""} />
                    <label>Check-out time<input name="checkOut" type="time" required min={v.check_in || undefined} defaultValue={v.check_out || ""} disabled={!v.check_in} readOnly={!!v.check_out} key={`out-${v.check_out}`} /></label>
                    <p>{v.check_out ? "Check-out saved. Attendance completed." : v.check_in ? "Enter your departure time when you leave, then save check-out." : "Save check-in first. Check-out will then be available."}</p>
                    <button type="submit" disabled={busy || !v.check_in || !!v.check_out}>{v.check_out ? "Check-out saved" : busy ? "Saving…" : "Save check-out"}</button>
                  </form>
                </div>}
                {v.check_out && <p>Attendance completed. Contact the office if a correction is needed.</p>}
                <section><h3>Office notes</h3><p>{v.notes || "No notes recorded."}</p></section>
              </article>)}
            </div> : <div className="staff-daily-register"><SearchFirstList label="records"><div className="attendance-table">
              <div className="attendance-row head">
                <span>Staff member</span>
                <span>Status</span>
                <span>Check in</span>
                <span>Check out</span>
                <span>Notes</span>
              </div>
              {rows.map((v, i) => (
                <div className="attendance-row" key={v.staff_id}>
                  <span className="attendance-person">
                    <i>
                      {v.first_name[0]}
                      {v.last_name?.[0] || ""}
                    </i>
                    <b>
                      {v.first_name} {v.last_name}
                      <small>
                        {v.employee_number} · {v.designation}
                        <br />
                        {v.campus_name}
                      </small>
                    </b>
                  </span>
                  <label className="staff-attendance-field">
                    <span aria-hidden="true" data-field-label="Status" />
                    <select
                      aria-label={`Status for ${v.first_name} ${v.last_name || ""}`.trim()}
                      disabled={!data.canManage}
                      value={v.status}
                      onChange={(e) =>
                        setRows((x) =>
                          x.map((r, n) =>
                            n === i ? { ...r, status: e.target.value } : r,
                          ),
                        )
                      }
                    >
                      {!data.canManage&&<option value="">Not marked</option>}
                      <option value="present">Present</option>
                      <option value="absent">Absent</option>
                      <option value="late">Late</option>
                      <option value="leave">Leave</option>
                      <option value="half_day">Half day</option>
                      <option value="official_duty">Official duty</option>
                    </select>
                  </label>
                  <label className="staff-attendance-field">
                    <span aria-hidden="true" data-field-label="Check in" />
                    <input
                      aria-label={`Check in for ${v.first_name} ${v.last_name || ""}`.trim()}
                      disabled={!data.canManage}
                      type="time"
                      value={v.check_in}
                      onChange={(e) =>
                        setRows((x) =>
                          x.map((r, n) =>
                            n === i ? { ...r, check_in: e.target.value } : r,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="staff-attendance-field">
                    <span aria-hidden="true" data-field-label="Check out" />
                    <input
                      aria-label={`Check out for ${v.first_name} ${v.last_name || ""}`.trim()}
                      disabled={!data.canManage}
                      type="time"
                      value={v.check_out}
                      onChange={(e) =>
                        setRows((x) =>
                          x.map((r, n) =>
                            n === i ? { ...r, check_out: e.target.value } : r,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="staff-attendance-field">
                    <span aria-hidden="true" data-field-label="Notes" />
                    <input
                      aria-label={`Notes for ${v.first_name} ${v.last_name || ""}`.trim()}
                      disabled={!data.canManage}
                      value={v.notes}
                      placeholder="Optional note"
                      onChange={(e) =>
                        setRows((x) =>
                          x.map((r, n) =>
                            n === i ? { ...r, notes: e.target.value } : r,
                          ),
                        )
                      }
                    />
                  </label>
                </div>
              ))}
            </div></SearchFirstList></div>}
          </>
        )}
        {tab === "monthly" && (
          <SearchFirstList label="records"><div className="monthly-table">
            <div className="monthly-row head">
              <span>Staff member</span>
              <span>Marked</span>
              <span>Present</span>
              <span>Late</span>
              <span>Absent</span>
              <span>Leave</span>
            </div>
            {data.monthly.map((v, i) => (
              <div className="monthly-row" key={s(v.staff_id) || i}>
                <span>
                  <b>
                    {s(v.first_name)} {s(v.last_name)}
                  </b>
                  <small>
                    {s(v.employee_number)} · {s(v.designation)}
                  </small>
                </span>
                <b>{s(v.marked) || "0"}</b>
                <b className="good">{s(v.present) || "0"}</b>
                <b className="warn">{s(v.late) || "0"}</b>
                <b className="bad">{s(v.absent) || "0"}</b>
                <b>{s(v.on_leave) || "0"}</b>
              </div>
            ))}
          </div></SearchFirstList>
        )}
        {tab === "corrections" && !data.selfService && data.canCorrect && (
          <div className="correction-grid">
            <form onSubmit={(e) => submit(e, "/api/staff-attendance")}>
              <h3>Request a correction</h3>
              <input type="hidden" name="action" value="request_correction" />
              <label>
                Attendance record
                <select name="attendanceId" required>
                  <option value="">Select marked record</option>
                  {rows
                    .filter((v) => v.attendance_id)
                    .map((v) => (
                      <option value={v.attendance_id!} key={v.attendance_id!}>
                        {v.first_name} {v.last_name} · {date}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Correct status
                <select name="status">
                  <option value="present">Present</option>
                  <option value="absent">Absent</option>
                  <option value="late">Late</option>
                  <option value="leave">Leave</option>
                  <option value="half_day">Half day</option>
                </select>
              </label>
              <div>
                <label>
                  Check in
                  <input name="checkIn" type="time" />
                </label>
                <label>
                  Check out
                  <input name="checkOut" type="time" />
                </label>
              </div>
              <label>
                Reason
                <textarea name="reason" required maxLength={500} />
              </label>
              <button disabled={busy}>Submit correction</button>
            </form>
            <section>
              <h3>Correction queue</h3>
              {data.corrections.map((v, i) => (
                <article key={s(v.id) || i}>
                  <div>
                    <b>
                      {s(v.first_name)} {s(v.last_name)}
                    </b>
                    <small>
                      {s(v.employee_number)} · {s(v.attendance_date)}
                    </small>
                    <p>{s(v.reason)}</p>
                  </div>
                  <span className={`request-status ${s(v.status)}`}>
                    {s(v.status)}
                  </span>
                  {v.status === "pending" && data.canManage && (
                    <footer>
                      <button
                        onClick={() =>
                          decide("/api/staff-attendance", v.id, "rejected")
                        }
                      >
                        Reject
                      </button>
                      <button
                        onClick={() =>
                          decide("/api/staff-attendance", v.id, "approved")
                        }
                      >
                        Approve
                      </button>
                    </footer>
                  )}
                </article>
              ))}
            </section>
          </div>
        )}
        {tab === "leave" && leave && (
          <div className={cn("leave-layout", data.selfService && "personal-leave-layout")}>
            <aside>
              <form onSubmit={(e) => submit(e, "/api/staff-leave")}>
                <h3>{data.selfService ? "Apply for leave" : "New leave request"}</h3>
                {data.selfService && <p className="leave-intro">Choose your leave dates and explain the reason. Your application will be sent to the school office for approval.</p>}
                <input type="hidden" name="action" value="request" />
                {data.selfService ? <section className="leave-profile" aria-label="Your staff details">
                  <div><small>Applicant</small><strong>{s(leave.staff[0]?.first_name)} {s(leave.staff[0]?.last_name)}</strong></div>
                  <div><small>Employee number</small><strong>{s(leave.staff[0]?.employee_number) || "Profile unavailable"}</strong></div>
                  <div><small>Campus</small><strong>{data.campuses.find(c => c.id === s(leave.staff[0]?.campus_id))?.name || rows[0]?.campus_name || "Your school campus"}</strong></div>
                </section> : <>
                <label>
                  Staff member
                  <select name="staffId" required>
                    <option value="">Select staff</option>
                    {leave.staff.map((v) => (
                      <option key={s(v.id)} value={s(v.id)}>
                        {s(v.first_name)} {s(v.last_name)} ·{" "}
                        {s(v.employee_number)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Leave type
                  <select name="leaveTypeId" required>
                    <option value="">Select leave type</option>
                    {leave.types.map((v) => (
                      <option key={s(v.id)} value={s(v.id)}>
                        {s(v.name)} · {s(v.annual_allowance)} days
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Academic year
                  <select name="academicYearId" required>
                    {leave.academicYears.map((v) => (
                      <option key={s(v.id)} value={s(v.id)}>
                        {s(v.name)}
                        {v.is_current ? " · Current" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                </>}
                <div>
                  <label>
                    Starts
                    <input name="startsOn" type="date" required />
                  </label>
                  <label>
                    Ends
                    <input name="endsOn" type="date" required />
                  </label>
                </div>
                <label>
                  Reason
                  <textarea name="reason" required maxLength={500} />
                </label>
                <button disabled={busy || (data.selfService && !leave.staff.length)}>{busy ? "Submitting…" : "Submit leave application"}</button>
              </form>
              {leave.canManageTypes && (
                <form onSubmit={(e) => submit(e, "/api/staff-leave")}>
                  <h3>Create leave policy</h3>
                  <input type="hidden" name="action" value="create_type" />
                  <div>
                    <label>
                      Name
                      <input name="name" required />
                    </label>
                    <label>
                      Code
                      <input name="code" required />
                    </label>
                  </div>
                  <label>
                    Annual allowance
                    <input
                      name="annualAllowance"
                      type="number"
                      min="0"
                      step=".5"
                      required
                    />
                  </label>
                  <label className="check">
                    <input name="carryForward" type="checkbox" /> Allow
                    carry-forward
                  </label>
                  <button disabled={busy}>Create leave type</button>
                </form>
              )}
            </aside>
            <main>
              <h3>{data.selfService ? "My leave applications" : "Leave requests"}</h3>
              {!leave.requests.length && <p className="leave-empty">No leave applications yet.</p>}
              <div className="leave-requests">
                {leave.requests.map((v, i) => (
                  <article key={s(v.id) || i}>
                    <header>
                      <div>
                        <b>
                          {s(v.first_name)} {s(v.last_name)}
                        </b>
                        <small>
                          {s(v.employee_number)} · {s(v.campus_name)}
                        </small>
                      </div>
                      <span className={`request-status ${s(v.status)}`}>
                        {s(v.status)}
                      </span>
                    </header>
                    <dl>
                      <div>
                        <dt>Leave</dt>
                        <dd>{s(v.leave_type_name)}</dd>
                      </div>
                      <div>
                        <dt>Dates</dt>
                        <dd>
                          {s(v.starts_on)} → {s(v.ends_on)}
                        </dd>
                      </div>
                      <div>
                        <dt>Duration</dt>
                        <dd>{s(v.total_days)} days</dd>
                      </div>
                    </dl>
                    <p>{s(v.reason)}</p>
                    {v.status === "pending" && leave.canApprove && (
                      <footer>
                        <button
                          onClick={() =>
                            decide("/api/staff-leave", v.id, "rejected")
                          }
                        >
                          Reject
                        </button>
                        <button
                          onClick={() =>
                            decide("/api/staff-leave", v.id, "approved")
                          }
                        >
                          Approve
                        </button>
                      </footer>
                    )}
                  </article>
                ))}
              </div>
              <h3>{data.selfService ? "My leave balances" : "Leave balances"}</h3>
              {!leave.balances.length && <p className="leave-empty">Your leave balance will appear when the office allocates it.</p>}
              <div className="balance-grid">
                {leave.balances.map((v, i) => (
                  <article key={s(v.id) || i}>
                    <span>🌱</span>
                    <div>
                      <b>
                        {s(v.first_name)} {s(v.last_name)}
                      </b>
                      <small>{s(v.leave_type_name)}</small>
                    </div>
                    <strong>
                      {s(v.remaining_days)}
                      <small>days left</small>
                    </strong>
                  </article>
                ))}
              </div>
            </main>
          </div>
        )}
      </section>
    </div>
  );
}
