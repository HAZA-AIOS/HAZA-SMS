"use client";
import SearchFirstList from "./SearchFirstList";
import { FormEvent, useState } from "react";
import { cn, moduleSurface } from "./ui/TailwindPrimitives";
export type TeachersData = {
  activeCampusId?: string | null;
  assignments: Array<Record<string, unknown>>;
  classTeachers: Array<Record<string, unknown>>;
  curriculumCoverage?: Array<Record<string, unknown>>;
  workload: Array<{
    staff_id: string;
    employee_number: string;
    name: string;
    designation: string;
    classes: string[];
    subjects: string[];
    periods: number;
  }>;
  teachers: Array<{
    id: string;
    employee_number: string;
    first_name: string;
    last_name: string | null;
    campus_id: string;
    designation: string;
  }>;
  subjects: Array<{
    id: string;
    name: string;
    code: string;
    campus_id: string | null;
    color: string;
    subject_type: string;
  }>;
  classes: Array<{
    id: string;
    name: string;
    code: string;
    campus_id: string | null;
  }>;
  sections: Array<{
    id: string;
    name: string;
    class_id: string;
    campus_id: string;
  }>;
  academicYears: Array<{ id: string; name: string; is_current: number }>;
  campuses: Array<{ id: string; name: string }>;
};
const str = (v: unknown) => String(v ?? "");
export default function TeachersPanel({
  data: initial,
}: {
  data: TeachersData;
}) {
  const [data, setData] = useState(initial),
    [tab, setTab] = useState<
      "manage" | "workload" | "coverage" | "subjects" | "class_teachers"
    >("manage"),
    [manageTab, setManageTab] = useState<"subject_teachers" | "class_incharge">(
      "subject_teachers",
    ),
    [form, setForm] = useState<
      "subject" | "assignment" | "class_teacher" | null
    >(null),
    [editing, setEditing] = useState<Record<string, unknown> | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [campus, setCampus] = useState(initial.activeCampusId ?? ""),
    [formCampus, setFormCampus] = useState(initial.campuses[0]?.id ?? ""),
    [formClass, setFormClass] = useState(""),
    [selectedClass, setSelectedClass] = useState(initial.classes[0]?.id ?? ""),
    [year, setYear] = useState(
      initial.academicYears.find((v) => v.is_current)?.id ?? "",
    );
  function openForm(next: "subject" | "assignment" | "class_teacher") {
    setMessage("");
    setEditing(null);
    const classCampus = data.classes.find(
      (v) => v.id === selectedClass,
    )?.campus_id;
    setFormCampus(campus || classCampus || data.campuses[0]?.id || "");
    setFormClass(next === "subject" ? "" : selectedClass);
    setForm(next);
  }
  function editAssignment(
    record: Record<string, unknown>,
    next: "assignment" | "class_teacher",
  ) {
    setMessage("");
    setEditing(record);
    setFormCampus(str(record.campus_id));
    setFormClass(str(record.class_id));
    setForm(next);
  }
  async function reload(c = campus, y = year) {
    const q = new URLSearchParams({ campusId: c, academicYearId: y }),
      r = await fetch(`/api/teachers?${q}`, { cache: "no-store" }),
      b = await r.json();
    if (r.ok) setData(b);
  }
  async function submit(e: FormEvent<HTMLFormElement>, action: string) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    const payload = {
        ...Object.fromEntries(new FormData(form).entries()),
        action,
        id: editing?.id,
        isPrimary: new FormData(form).get("isPrimary") === "on",
      },
      r = await fetch("/api/teachers", {
        method: editing ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      b = await r.json();
    setBusy(false);
    setMessage(b.error ?? "Assignment saved.");
    if (r.ok) {
      form.reset();
      setForm(null);
      setEditing(null);
      await reload();
    }
  }
  async function remove(id: unknown, type: string) {
    if (!confirm("Remove this teacher assignment?")) return;
    setBusy(true);
    const r = await fetch(`/api/teachers?id=${id}&type=${type}`, {
        method: "DELETE",
      }),
      b = await r.json();
    setBusy(false);
    setMessage(b.error ?? "Assignment removed.");
    if (r.ok) await reload();
  }
  function manageWorkload(staffId: string) {
    const first = data.assignments.find((v) => str(v.staff_id) === staffId);
    if (first) {
      setSelectedClass(str(first.class_id));
      setCampus(str(first.campus_id));
      setYear(str(first.academic_year_id));
    }
    setManageTab("subject_teachers");
    setTab("manage");
  }
  const formTeachers = data.teachers.filter((v) => v.campus_id === formCampus),
    formClasses = data.classes.filter(
      (v) => !v.campus_id || v.campus_id === formCampus,
    ),
    formSubjects = data.subjects.filter(
      (v) => !v.campus_id || v.campus_id === formCampus,
    ),
    formSections = data.sections.filter(
      (v) => v.campus_id === formCampus && v.class_id === formClass,
    ),
    visibleClasses = data.classes.filter(
      (v) => !campus || !v.campus_id || v.campus_id === campus,
    ),
    selectedClassIndex = Math.max(
      0,
      visibleClasses.findIndex((v) => v.id === selectedClass),
    ),
    selectedClassRecord = visibleClasses[selectedClassIndex],
    classAssignments = data.assignments.filter(
      (v) => str(v.class_id) === selectedClassRecord?.id,
    ),
    classIncharges = data.classTeachers.filter(
      (v) => str(v.class_id) === selectedClassRecord?.id,
    ),
    classSections = data.sections.filter(
      (v) => v.class_id === selectedClassRecord?.id,
    ),
    assignedSubjects = new Set(classAssignments.map((v) => str(v.subject_id)));
  function stepClass(direction: -1 | 1) {
    if (!visibleClasses.length) return;
    const next =
      (selectedClassIndex + direction + visibleClasses.length) %
      visibleClasses.length;
    setSelectedClass(visibleClasses[next].id);
  }
  return (
    <div className={cn("teachers-page dashboard-module-page", moduleSurface)}>
      <div className="access-heading">
        <div>
          <h1>Teacher Assignments</h1>
          <p>
            Connect teachers with subjects, classes and sections while keeping
            workload clear and conflict-free.
          </p>
        </div>
        <div className="teacher-actions">
          <button
            type="button"
            className="student-secondary"
            onClick={() => openForm("subject")}
          >
            ＋ Subject
          </button>
          <button
            type="button"
            className="student-add"
            onClick={() => openForm("assignment")}
          >
            ＋ Assign teacher
          </button>
        </div>
      </div>
      {message && <p className="access-message">{message}</p>}
      <div className="teacher-summary">
        <article>
          <span>🧑‍🏫</span>
          <b>{data.teachers.length}</b>
          <small>Available teachers</small>
        </article>
        <article>
          <span>📚</span>
          <b>{data.subjects.length}</b>
          <small>Active subjects</small>
        </article>
        <article>
          <span>🔗</span>
          <b>{data.assignments.length}</b>
          <small>Subject assignments</small>
        </article>
        <article>
          <span>🏫</span>
          <b>{data.classTeachers.length}</b>
          <small>Class teachers</small>
        </article>
        <article>
          <span>🎯</span>
          <b>
            {
              (data.curriculumCoverage ?? []).filter(
                (v) => Number(v.teacher_count) > 0,
              ).length
            }
            /{(data.curriculumCoverage ?? []).length}
          </b>
          <small>Curriculum coverage</small>
        </article>
      </div>
      <section className="teacher-workspace">
        <header>
          <nav role="tablist" aria-label="Teacher assignment views">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "manage"}
              className={tab === "manage" ? "active" : ""}
              onClick={() => setTab("manage")}
            >
              <span data-module-tab-icon="" aria-hidden="true">🧩</span> Manage assignments
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "workload"}
              className={tab === "workload" ? "active" : ""}
              onClick={() => setTab("workload")}
            >
              <span data-module-tab-icon="" aria-hidden="true">📊</span> Teacher workload
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "coverage"}
              className={tab === "coverage" ? "active" : ""}
              onClick={() => setTab("coverage")}
            >
              <span data-module-tab-icon="" aria-hidden="true">🎯</span> Allocation coverage
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "subjects"}
              className={tab === "subjects" ? "active" : ""}
              onClick={() => setTab("subjects")}
            >
              <span data-module-tab-icon="" aria-hidden="true">📘</span> Subject assignments
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "class_teachers"}
              className={tab === "class_teachers" ? "active" : ""}
              onClick={() => setTab("class_teachers")}
            >
              <span data-module-tab-icon="" aria-hidden="true">⭐</span> Class teachers
            </button>
          </nav>
          <div>
            <select
              value={campus}
              onChange={(e) => {
                setCampus(e.target.value);
                const first = data.classes.find(
                  (v) => !v.campus_id || v.campus_id === e.target.value,
                );
                setSelectedClass(first?.id ?? "");
                void reload(e.target.value, year);
              }}
            >
              {!initial.activeCampusId && <option value="">All campuses</option>}
              {data.campuses.map((v) => (
                <option value={v.id} key={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <select
              value={year}
              onChange={(e) => {
                setYear(e.target.value);
                void reload(campus, e.target.value);
              }}
            >
              <option value="">All years</option>
              {data.academicYears.map((v) => (
                <option value={v.id} key={v.id}>
                  {v.name}
                  {v.is_current ? " · Current" : ""}
                </option>
              ))}
            </select>
          </div>
        </header>
        {tab === "manage" && (
          <div className="teacher-class-manager">
            <section className="teacher-class-switcher">
              <button
                type="button"
                aria-label="Previous class"
                onClick={() => stepClass(-1)}
                disabled={visibleClasses.length < 2}
              >
                ‹
              </button>
              <label>
                <span>Selected class / batch</span>
                <select
                  value={selectedClassRecord?.id ?? ""}
                  onChange={(e) => setSelectedClass(e.target.value)}
                >
                  {visibleClasses.map((v) => (
                    <option value={v.id} key={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                aria-label="Next class"
                onClick={() => stepClass(1)}
                disabled={visibleClasses.length < 2}
              >
                ›
              </button>
            </section>
            {selectedClassRecord ? (
              <>
                <section className="teacher-class-summary">
                  <div>
                    <small>Class / batch</small>
                    <strong>{selectedClassRecord.name}</strong>
                  </div>
                  <div>
                    <small>Subjects assigned</small>
                    <strong>{assignedSubjects.size}</strong>
                  </div>
                  <div>
                    <small>Subject teachers</small>
                    <strong>{classAssignments.length}</strong>
                  </div>
                  <div>
                    <small>Class incharges</small>
                    <strong>{classIncharges.length}</strong>
                  </div>
                  <div>
                    <small>Sections</small>
                    <strong>{classSections.length}</strong>
                  </div>
                </section>
                <div className="teacher-manage-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={manageTab === "subject_teachers"}
                    className={manageTab === "subject_teachers" ? "active" : ""}
                    onClick={() => setManageTab("subject_teachers")}
                  >
                    <span data-module-tab-icon="" aria-hidden="true">📘</span> Assign subject teachers
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={manageTab === "class_incharge"}
                    className={manageTab === "class_incharge" ? "active" : ""}
                    onClick={() => setManageTab("class_incharge")}
                  >
                    <span data-module-tab-icon="" aria-hidden="true">⭐</span> Assign class incharge
                  </button>
                </div>
                {manageTab === "subject_teachers" ? (
                  <SearchFirstList label="records"><section className="teacher-manage-list">
                    <header>
                      <div>
                        <h3>Subject teacher assignments</h3>
                        <p>Assign each subject to the responsible teacher for this class or section.</p>
                      </div>
                      <button type="button" onClick={() => openForm("assignment")}>
                        ＋ Assign subject teacher
                      </button>
                    </header>
                    {classAssignments.length ? (
                      <div className="teacher-table">
                        <div className="teacher-row teacher-head">
                          <span>Subject</span><span>Teacher</span><span>Section</span><span>Periods</span><span>Role</span><span />
                        </div>
                        {classAssignments.map((v, i) => (
                          <div className="teacher-row" key={str(v.id) || i}>
                            <span><b style={{ color: str(v.color) }}>{str(v.subject_name)}</b><small>{str(v.subject_code)}</small></span>
                            <span><b>{str(v.first_name)} {str(v.last_name)}</b><small>{str(v.employee_number)}</small></span>
                            <span><b>{str(v.section_name) || "All sections"}</b><small>{str(v.campus_name)}</small></span>
                            <span><b>{str(v.weekly_periods)}</b><small>per week</small></span>
                            <span><b>{Number(v.is_primary) ? "Primary" : "Additional"}</b><small>subject teacher</small></span>
                            <div className="teacher-row-actions"><button type="button" onClick={() => editAssignment(v, "assignment")}>Edit</button><button type="button" disabled={busy} onClick={() => remove(v.id, "subject")}>Remove</button></div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="teacher-empty"><span>📘</span><h3>No subject teachers assigned</h3><p>Use Assign subject teacher to create the first assignment for this class.</p></div>
                    )}
                  </section></SearchFirstList>
                ) : (
                  <SearchFirstList label="records"><section className="teacher-manage-list">
                    <header>
                      <div><h3>Class incharge assignments</h3><p>Assign one incharge to the whole class or separately to each section.</p></div>
                      <button type="button" onClick={() => openForm("class_teacher")}>＋ Assign class incharge</button>
                    </header>
                    <div className="class-teacher-grid">
                      {classIncharges.map((v, i) => (
                        <article key={str(v.id) || i}><span>⭐</span><div><small>{str(v.section_name) || "Whole class"} · {str(v.academic_year_name)}</small><h3>{str(v.first_name)} {str(v.last_name)}</h3><p>{str(v.employee_number)} · {str(v.campus_name)}</p></div><div className="teacher-card-actions"><button type="button" onClick={() => editAssignment(v, "class_teacher")}>Edit</button><button type="button" onClick={() => remove(v.id, "class_teacher")}>×</button></div></article>
                      ))}
                    </div>
                    {!classIncharges.length && <div className="teacher-empty"><span>⭐</span><h3>No class incharge assigned</h3><p>Assign an incharge for the complete class or for an individual section.</p></div>}
                  </section></SearchFirstList>
                )}
              </>
            ) : (
              <div className="teacher-empty"><span>🏫</span><h3>No class is available</h3><p>Create an active class in Academics before assigning teachers.</p></div>
            )}
          </div>
        )}
        {tab === "workload" && (
          <div className="workload-grid">
            {data.workload.length ? (
              data.workload.map((v) => (
                <article key={v.staff_id}>
                  <header>
                    <span>
                      {v.name
                        .split(" ")
                        .map((x) => x[0])
                        .join("")
                        .slice(0, 2)}
                    </span>
                    <div>
                      <small>{v.employee_number}</small>
                      <h3>{v.name}</h3>
                      <p>{v.designation}</p>
                    </div>
                    <b>
                      {v.periods}
                      <small>periods/week</small>
                    </b>
                  </header>
                  <div>
                    <label>Subjects</label>
                    <p>
                      {v.subjects.map((s) => (
                        <i key={s}>{s}</i>
                      ))}
                    </p>
                  </div>
                  <div>
                    <label>Classes</label>
                    <p>{v.classes.join(" · ")}</p>
                  </div>
                  <footer>
                    <progress max="30" value={Math.min(v.periods, 30)} />
                    <small>
                      {v.periods < 12
                        ? "Light workload"
                        : v.periods <= 24
                          ? "Balanced workload"
                          : "High workload"}
                    </small>
                    <button type="button" onClick={() => manageWorkload(v.staff_id)}>
                      Manage assignments
                    </button>
                  </footer>
                </article>
              ))
            ) : (
              <div className="teacher-empty">
                <span>🧑‍🏫</span>
                <h3>No subject assignments yet</h3>
                <p>
                  Assign a teacher to a class and subject to calculate workload.
                </p>
              </div>
            )}
          </div>
        )}
        {tab === "subjects" && (
          <SearchFirstList label="records"><div className="teacher-table">
            <div className="teacher-row teacher-head">
              <span>Teacher</span>
              <span>Subject</span>
              <span>Class / section</span>
              <span>Campus / year</span>
              <span>Periods</span>
              <span />
            </div>
            {data.assignments.map((v, i) => (
              <div className="teacher-row" key={str(v.id) || i}>
                <span>
                  <b>
                    {str(v.first_name)} {str(v.last_name)}
                  </b>
                  <small>{str(v.employee_number)}</small>
                </span>
                <span>
                  <b style={{ color: str(v.color) }}>{str(v.subject_name)}</b>
                  <small>{str(v.subject_code)}</small>
                </span>
                <span>
                  <b>{str(v.class_name)}</b>
                  <small>{str(v.section_name) || "All sections"}</small>
                </span>
                <span>
                  <b>{str(v.campus_name)}</b>
                  <small>{str(v.academic_year_name)}</small>
                </span>
                <span>
                  <b>{str(v.weekly_periods)}</b>
                  <small>per week</small>
                </span>
                <div className="teacher-row-actions">
                  <button type="button" onClick={() => editAssignment(v, "assignment")}>Edit</button>
                  <button disabled={busy} onClick={() => remove(v.id, "subject")}>Remove</button>
                </div>
              </div>
            ))}
          </div></SearchFirstList>
        )}
        {tab === "class_teachers" && (
          <div className="class-teacher-view">
            <div className="class-teacher-intro">
              <div>
                <span>⭐</span>
                <h3>Class-teacher appointments</h3>
                <p>
                  Only one class teacher can be assigned to each class or
                  section in an academic year.
                </p>
              </div>
              <button type="button" onClick={() => openForm("class_teacher")}>
                ＋ Assign class teacher
              </button>
            </div>
            <div className="class-teacher-grid">
              {data.classTeachers.map((v, i) => (
                <article key={str(v.id) || i}>
                  <span>🏫</span>
                  <div>
                    <small>
                      {str(v.campus_name)} · {str(v.academic_year_name)}
                    </small>
                    <h3>
                      {str(v.class_name)}{" "}
                      {v.section_name ? `· ${str(v.section_name)}` : ""}
                    </h3>
                    <p>
                      {str(v.first_name)} {str(v.last_name)} ·{" "}
                      {str(v.employee_number)}
                    </p>
                  </div>
                  <div className="teacher-card-actions"><button type="button" onClick={() => editAssignment(v, "class_teacher")}>Edit</button><button type="button" onClick={() => remove(v.id, "class_teacher")}>×</button></div>
                </article>
              ))}
            </div>
          </div>
        )}
        {tab === "coverage" && (
          <div className="coverage-grid">
            {(data.curriculumCoverage ?? []).map((v, i) => (
              <article
                className={Number(v.teacher_count) ? "covered" : "uncovered"}
                key={str(v.id) || i}
              >
                <span>{Number(v.teacher_count) ? "✓" : "!"}</span>
                <div>
                  <small>
                    {str(v.academic_year_name)} ·{" "}
                    {str(v.campus_name) || "All campuses"}
                  </small>
                  <h3>
                    {str(v.grade_name)}
                    {v.class_name ? ` · ${str(v.class_name)}` : ""}
                  </h3>
                  <p>
                    {str(v.subject_name)} · {str(v.weekly_periods)} periods/week
                  </p>
                </div>
                <b>
                  {Number(v.teacher_count)
                    ? `${str(v.teacher_count)} allocated`
                    : "Teacher needed"}
                </b>
              </article>
            ))}
            {!(data.curriculumCoverage ?? []).length && (
              <div className="teacher-empty">
                <span>🎯</span>
                <h3>No curriculum mappings yet</h3>
                <p>
                  Create curriculum mappings in Academics to monitor teacher
                  allocation coverage.
                </p>
              </div>
            )}
          </div>
        )}
      </section>
      {form && (
        <div className="teacher-overlay">
          <section className="teacher-form" key={str(editing?.id) || form}>
            <header>
              <div>
                <small>ACADEMIC STAFFING</small>
                <h2>
                  {form === "subject"
                    ? "Create subject"
                    : form === "class_teacher"
                      ? editing ? "Edit class incharge" : "Assign class incharge"
                      : editing ? "Edit subject assignment" : "Assign subject teacher"}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close teacher form"
                onClick={() => { setForm(null); setEditing(null); }}
              >
                ×
              </button>
            </header>
            {form === "subject" ? (
              <form onSubmit={(e) => submit(e, "create_subject")}>
                <label>
                  Subject name
                  <input name="name" required />
                </label>
                <label>
                  Subject code
                  <input name="code" placeholder="ENG" required />
                </label>
                <label>
                  Campus scope
                  <select name="campusId">
                    <option value="">All campuses</option>
                    {data.campuses.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Subject type
                  <select name="subjectType">
                    <option value="academic">Academic</option>
                    <option value="language">Language</option>
                    <option value="religious">Religious</option>
                    <option value="technology">Technology</option>
                    <option value="activity">Activity</option>
                  </select>
                </label>
                <label>
                  Display color
                  <input name="color" type="color" defaultValue="#7456de" />
                </label>
                <button disabled={busy}>Create subject</button>
              </form>
            ) : (
              <form
                onSubmit={(e) =>
                  submit(
                    e,
                    form === "class_teacher"
                      ? "assign_class_teacher"
                      : "assign_subject",
                  )
                }
              >
                <label>
                  Academic year
                  <select name="academicYearId" defaultValue={str(editing?.academic_year_id) || year} required>
                    <option value="">Select year</option>
                    {data.academicYears.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Campus
                  <select
                    name="campusId"
                    value={formCampus}
                    onChange={(event) => {
                      setFormCampus(event.target.value);
                      setFormClass("");
                    }}
                    required
                  >
                    <option value="">Select campus</option>
                    {data.campuses.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Teacher
                  <select name="staffId" defaultValue={str(editing?.staff_id)} required>
                    <option value="">Select teacher</option>
                    {formTeachers.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.first_name} {v.last_name} · {v.employee_number}
                      </option>
                    ))}
                  </select>
                </label>
                {form === "assignment" && (
                  <label>
                    Subject
                    <select name="subjectId" defaultValue={str(editing?.subject_id)} required>
                      <option value="">Select subject</option>
                      {formSubjects.map((v) => (
                        <option value={v.id} key={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Class
                  <select
                    name="classId"
                    value={formClass}
                    onChange={(event) => setFormClass(event.target.value)}
                    required
                  >
                    <option value="">Select class</option>
                    {formClasses.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Section
                  <select name="sectionId" defaultValue={str(editing?.section_id)}>
                    <option value="">All sections / none</option>
                    {formSections.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                {form === "assignment" ? (
                  <>
                    <label>
                      Weekly periods
                      <input
                        name="weeklyPeriods"
                        type="number"
                        min="1"
                        max="30"
                        defaultValue={str(editing?.weekly_periods) || "5"}
                        required
                      />
                    </label>
                    <label className="teacher-check">
                      <input name="isPrimary" type="checkbox" defaultChecked={Boolean(editing?.is_primary)} /> Primary subject
                      teacher
                    </label>
                  </>
                ) : (
                  <label>
                    Notes
                    <textarea name="notes" defaultValue={str(editing?.notes)} />
                  </label>
                )}
                <button disabled={busy}>
                  {editing
                    ? "Save changes"
                    : form === "class_teacher"
                      ? "Assign class incharge"
                      : "Save assignment"}
                </button>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
