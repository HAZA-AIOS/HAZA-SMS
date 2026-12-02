"use client";
import SearchFirstList from "./SearchFirstList";
import { FormEvent, useMemo, useState } from "react";
import {useAppDialogs} from "./AppDialogs";
import { cn, moduleSurface } from "./ui/TailwindPrimitives";

type Row = Record<string, unknown> & {
  id: string;
  name: string;
  status: string;
};
export type AcademicsData = {
  academicYears: (Row & {
    starts_on: string;
    ends_on: string;
    is_current: number;
  })[];
  terms: Row[];
  grades: Row[];
  classes: Row[];
  sections: Row[];
  campuses: (Row & { code: string; is_main: number })[];
  subjects: Row[];
  curriculumMappings: Row[];
  canManage: boolean;
  canManageCurriculum: boolean;
};
const post = async (body: Record<string, unknown>, method = "POST") => {
  const r = await fetch("/api/academics", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = (await r.json()) as { error?: string };
  if (!r.ok) throw new Error(j.error || "Unable to save.");
  location.reload();
};

function AcademicEmpty({
  icon,
  title,
  description,
  action,
  canManage = false,
  onAdd,
}: {
  icon: string;
  title: string;
  description: string;
  action?: string;
  canManage?: boolean;
  onAdd?: () => void;
}) {
  return (
    <div className="academic-empty">
      <span>{icon}</span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action && canManage && onAdd && (
        <button type="button" onClick={onAdd}>
          ＋ {action}
        </button>
      )}
    </div>
  );
}

export default function AcademicsPanel({ data, initialTab = "years" }: { data: AcademicsData; initialTab?: string }) {
  const dialogs=useAppDialogs();
  const [tab, setTab] = useState(initialTab),
    [form, setForm] = useState<string | null>(null),
    [editing, setEditing] = useState<Row | null>(null),
    [message, setMessage] = useState("");
  const current = data.academicYears.find((v) => v.is_current),
    activeClasses = data.classes.filter((v) => v.status === "active"),
    activeSections = data.sections.filter((v) => v.status === "active"),
    activeGrades = data.grades.filter((v) => v.status === "active");
  const openForm = (type: string, row: Row | null = null) => {
    setEditing(row);
    setForm(type);
    setMessage("");
  };
  const closeForm = () => {
    setForm(null);
    setEditing(null);
  };
  const submit = async (e: FormEvent<HTMLFormElement>, action: string) => {
    e.preventDefault();
    setMessage("");
    const values = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await post(
        {
          action: editing ? action.replace("create_", "update_") : action,
          ...(editing ? { id: editing.id } : {}),
          ...values,
        },
        editing ? "PATCH" : "POST",
      );
    } catch (x) {
      setMessage(x instanceof Error ? x.message : "Unable to save.");
    }
  };
  const changeStatus = async (entity: string, row: Row) => {
    const restoring = row.status === "archived";
    if (
      !await dialogs.confirm(
        restoring
          ? `Restore ${row.name}? It will become available for new records again.`
          : `Archive ${row.name}? Historical records will be kept.`,
      )
    )
      return;
    setMessage("");
    try {
      await post(
        { id: row.id, entity, status: restoring ? "active" : "archived" },
        "PATCH",
      );
    } catch (x) {
      setMessage(x instanceof Error ? x.message : "Unable to change status.");
    }
  };
  const actions = (entity: string, row: Row, canManage = data.canManage) =>
    canManage ? (
      <span className="record-actions">
        <button type="button" aria-label={`Edit ${row.name}`} title={`Edit ${row.name}`} onClick={() => openForm(entity, row)}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m16 3 5 5-12 12-6 1 1-6L16 3Z M13 6l5 5"/></svg>
        </button>
        <button type="button" className={row.status === "archived" ? "restore" : "archive"} aria-label={`${row.status === "archived" ? "Restore" : "Archive"} ${row.name}`} title={row.status === "archived" ? "Restore / activate" : "Archive / deactivate"} onClick={() => changeStatus(entity, row)}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 2v10 M6.3 5.7a9 9 0 1 0 11.4 0"/></svg>
        </button>
      </span>
    ) : null;
  const hierarchy = useMemo(
    () =>
      data.grades.map((g): Row & { classes: Row[] } => ({
        ...g,
        classes: activeClasses.filter((c) => c.grade_level_id === g.id),
      })),
    [data.grades, activeClasses],
  );
  const tabSetup: Record<
    string,
    {
      icon: string;
      title: string;
      description: string;
      form?: string;
      action?: string;
    }
  > = {
    years: {
      icon: "🗓️",
      title: "Academic years",
      description: "School sessions are managed from Configuration.",
    },
    terms: {
      icon: "📆",
      title: "Terms",
      description: "Define term dates within an academic year.",
      form: "term",
      action: "Add term",
    },
    grades: {
      icon: "🎓",
      title: "Grade levels",
      description:
        "Define school-wide learning levels used for curriculum and promotion.",
      form: "grade",
      action: "Add grade level",
    },
    classes: {
      icon: "🏫",
      title: "Classes / batches",
      description:
        "Create the class offered for a grade level, campus and academic year.",
      form: "class",
      action: "Add class / batch",
    },
    sections: {
      icon: "👥",
      title: "Sections",
      description: "Create sections inside a class and campus.",
      form: "section",
      action: "Add section",
    },
  };
  const activeTab = tabSetup[tab];
  return (
    <div className={cn("academics-page foundation-page dashboard-module-page",moduleSurface)}>
      <div className="phase-heading">
        <div>
          <h1>Academic structure and curriculum</h1>
          <p>
            Manage years, grades, official class names, subjects and curriculum
            coverage across every campus.
          </p>
        </div>
      </div>
      <section className="academic-stats">
        <article>
          <span>🗓️</span>
          <b>{current?.name || "Not set"}</b>
          <small>Current academic year</small>
        </article>
        <article>
          <span>📆</span>
          <b>{data.terms.filter((v) => v.status === "active").length}</b>
          <small>Active terms</small>
        </article>
        <article>
          <span>🎓</span>
          <b>{data.grades.filter((v) => v.status === "active").length}</b>
          <small>Grade levels</small>
        </article>
        <article>
          <span>🏫</span>
          <b>{activeClasses.length}</b>
          <small>Classes across campuses</small>
        </article>
        <article>
          <span>👥</span>
          <b>{activeSections.length}</b>
          <small>Active sections</small>
        </article>
      </section>
      {message && <p className="academic-message">{message}</p>}
      <section className="academic-workspace">
        <header>
          <nav>
            {[
              ["years", "Academic years"],
              ["terms", "Terms"],
              ["grades", "Grade levels"],
              ["classes", "Classes / batches"],
              ["sections", "Sections"],
              ["subjects", "Subjects"],
              ["curriculum", "Curriculum map"],
            ].map(([id, label]) => (
              <button
                key={id}
                className={tab === id ? "active" : ""}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </nav>
        </header>
        {activeTab && (
          <div className="academic-tab-toolbar">
            <div>
              <span>{activeTab.icon}</span>
              <div>
                <h2>{activeTab.title}</h2>
                <p>{activeTab.description}</p>
              </div>
            </div>
            {activeTab.form && data.canManage ? (
              <button
                className="primary-action"
                type="button"
                onClick={() => openForm(activeTab.form!)}
                disabled={activeTab.form === "section" && !activeClasses.length}
              >
                ＋ {activeTab.action}
              </button>
            ) : activeTab.form ? (
              <small>View-only access</small>
            ) : null}
          </div>
        )}
        {tab === "years" &&
          (data.academicYears.length ? (
            <div className="academic-card-grid">
              {data.academicYears.map((y) => (
                <article key={y.id}>
                  <span>🗓️</span>
                  <div>
                    <small>
                      {y.is_current ? "CURRENT SESSION" : "ACADEMIC YEAR"}
                    </small>
                    <h3>{y.name}</h3>
                    <p>
                      {y.starts_on} — {y.ends_on}
                    </p>
                  </div>
                  <i className={y.status}>{y.status}</i>
                </article>
              ))}
            </div>
          ) : (
            <AcademicEmpty
              icon="🗓️"
              title="No academic years configured"
              description="Create an academic year from Configuration before adding terms, classes or curriculum mappings."
            />
          ))}
        {tab === "terms" &&
          (data.terms.length ? (
            <SearchFirstList label="records"><div className="academic-table">
              <div className="academic-row head">
                <span>Term</span>
                <span>Academic year</span>
                <span>Dates</span>
                <span>Status</span>
                <span>Actions</span>
              </div>
              {data.terms.map((t) => (
                <div className="academic-row" key={t.id}>
                  <span>
                    <b>{t.name}</b>
                    <small>{String(t.code)}</small>
                  </span>
                  <span>{String(t.academic_year_name)}</span>
                  <span>
                    {String(t.starts_on)} — {String(t.ends_on)}
                  </span>
                  <span>
                    <i className={String(t.status)}>{String(t.status)}</i>
                  </span>
                  {actions("term", t)}
                </div>
              ))}
            </div></SearchFirstList>
          ) : (
            <AcademicEmpty
              icon="📆"
              title="No terms added yet"
              description="Add the first term and keep its dates inside the selected academic year."
              action="Add first term"
              canManage={data.canManage}
              onAdd={() => openForm("term")}
            />
          ))}
        {tab === "grades" &&
          (hierarchy.length ? (
            <SearchFirstList label="records"><div className="academic-directory-list" role="region" aria-label="Grade levels list" tabIndex={0}>
              <table><caption className="academic-list-caption">Grade levels</caption><thead><tr><th scope="col">Grade level</th><th scope="col">Code</th><th scope="col">Stage / order</th><th scope="col">Linked classes</th><th scope="col">Promotes to</th><th scope="col">Status</th>{data.canManage&&<th scope="col" className="academic-actions-heading">Actions</th>}</tr></thead><tbody>
              {hierarchy.map(g=><tr key={g.id}><th scope="row">{g.name}</th><td>{String(g.code)}</td><td>{String(g.stage).replaceAll('_',' ')}<small>Order {String(g.sort_order)}</small></td><td>{g.classes.length?g.classes.map(c=>c.name).join(', '):'No classes linked yet'}</td><td>{String(g.promotion_to_name || "Final level / not set")}</td><td><span className={`academic-list-status ${g.status}`}>{g.status}</span></td>{data.canManage&&<td className="academic-actions-cell">{actions('grade',g)}</td>}</tr>)}
              </tbody></table>
            </div></SearchFirstList>
          ) : (
            <AcademicEmpty
              icon="🎓"
              title="No grade levels added yet"
              description="Create the school’s grade levels before linking classes and curriculum."
              action="Add first grade level"
              canManage={data.canManage}
              onAdd={() => openForm("grade")}
            />
          ))}
        {tab === "classes" &&
          (data.classes.length ? (
            <SearchFirstList label="records"><div className="academic-table">
              <div className="class-row head">
                <span>Class / batch name</span>
                <span>Grade level</span>
                <span>Campus</span>
                <span>Year</span>
                <span>Students / capacity</span>
                <span>Sections</span>
                <span>Actions</span>
              </div>
              {data.classes.map((c) => (
                <div className="class-row" key={c.id}>
                  <span>
                    <b>{c.name}</b>
                    <small>{String(c.code)}</small>
                  </span>
                  <span>{String(c.grade_name || "Unmapped")}</span>
                  <span>{String(c.campus_name || "School-wide")}</span>
                  <span>{String(c.academic_year_name || "All years")}</span>
                  <span>
                    {String(c.student_count || 0)} / {String(c.capacity || "—")}
                  </span>
                  <span>{String(c.section_count || 0)}</span>
                  {actions("class", c)}
                </div>
              ))}
            </div></SearchFirstList>
          ) : (
            <AcademicEmpty
              icon="🏫"
              title="No classes / batches added yet"
              description="Add an official class name and optionally connect it to a grade, year and campus."
              action="Add first class / batch"
              canManage={data.canManage}
              onAdd={() => openForm("class")}
            />
          ))}
        {tab === "sections" &&
          (data.sections.length ? (
            <SearchFirstList label="records"><div className="academic-table">
              <div className="class-row head">
                <span>Section name</span>
                <span>Grade level</span>
                <span>Class / batch</span>
                <span>Campus</span>
                <span>Students / capacity</span>
                <span>Status</span>
                <span>Actions</span>
              </div>
              {data.sections.map((s) => (
                <div className="class-row" key={s.id}>
                  <span>
                    <b>{s.name}</b>
                    <small>{String(s.code || "—")}</small>
                  </span>
                  <span>{String(s.grade_name || "Unmapped")}</span>
                  <span>{String(s.class_name)}</span>
                  <span>{String(s.campus_name)}</span>
                  <span>
                    {String(s.student_count || 0)} / {String(s.capacity || "—")}
                  </span>
                  <span><i className={s.status}>{s.status}</i></span>
                  {actions("section", s)}
                </div>
              ))}
            </div></SearchFirstList>
          ) : (
            <AcademicEmpty
              icon="👥"
              title="No sections added yet"
              description={
                activeClasses.length
                  ? "Create the first section and assign it to a class and campus."
                  : "Add a class first, then create sections inside it."
              }
              action={activeClasses.length ? "Add first section" : undefined}
              canManage={data.canManage}
              onAdd={() => openForm("section")}
            />
          ))}
        {tab === "subjects" && (
          <div className="academic-tab-content">
            <div className="academic-tab-toolbar">
              <div>
                <span>📚</span>
                <div>
                  <h2>Subject catalog</h2>
                  <p>
                    Add and organize subjects before mapping them to grades and
                    classes.
                  </p>
                </div>
              </div>
              {data.canManageCurriculum ? (
                <button
                  className="primary-action"
                  type="button"
                  onClick={() => openForm("subject")}
                >
                  ＋ Add subject
                </button>
              ) : (
                <small>View-only access</small>
              )}
            </div>
            {data.subjects.length ? (
              <SearchFirstList label="records"><div className="academic-directory-list" role="region" aria-label="Subjects list" tabIndex={0}>
                <table><caption className="academic-list-caption">Subjects</caption><thead><tr><th scope="col">Subject / code</th><th scope="col">Type / department</th><th scope="col">Description</th><th scope="col">Periods / week</th><th scope="col">Curriculum maps</th><th scope="col">Teachers</th><th scope="col">Status</th>{data.canManageCurriculum&&<th scope="col" className="academic-actions-heading">Actions</th>}</tr></thead><tbody>
                {data.subjects.map(s=><tr key={s.id}><th scope="row"><span className="subject-list-name"><i aria-hidden="true" style={{background:String(s.color||'#6b587d')}}/>{s.name}</span><small>{String(s.code)}</small></th><td>{String(s.subject_type)}<small>{String(s.department||'General')}</small></td><td>{String(s.description||'No subject description added.')}</td><td>{String(s.default_weekly_periods??5)}</td><td>{String(s.mapping_count||0)}</td><td>{String(s.teacher_count||0)}</td><td><span className={`academic-list-status ${s.status}`}>{s.status}</span></td>{data.canManageCurriculum&&<td className="academic-actions-cell">{actions('subject',s,data.canManageCurriculum)}</td>}</tr>)}
                </tbody></table>
              </div></SearchFirstList>
            ) : (
              <div className="academic-empty">
                <span>📘</span>
                <h3>No subjects added yet</h3>
                <p>
                  Create the first subject with its code, type, department,
                  campus scope and weekly periods.
                </p>
                {data.canManageCurriculum && (
                  <button type="button" onClick={() => openForm("subject")}>
                    ＋ Add first subject
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {tab === "curriculum" && (
          <div className="academic-tab-content">
            <div className="academic-tab-toolbar">
              <div>
                <span>🗺️</span>
                <div>
                  <h2>Curriculum mapping</h2>
                  <p>
                    Connect subjects with an academic year, grade, class and
                    campus.
                  </p>
                </div>
              </div>
              {data.canManageCurriculum ? (
                <button
                  className="primary-action"
                  type="button"
                  onClick={() => openForm("mapping")}
                  disabled={!data.subjects.length || !data.grades.length}
                >
                  ＋ Add curriculum mapping
                </button>
              ) : (
                <small>View-only access</small>
              )}
            </div>
            {data.curriculumMappings.length ? (
              <SearchFirstList label="records"><div className="academic-table">
                <div className="curriculum-row head">
                  <span>Grade / class</span>
                  <span>Subject</span>
                  <span>Year / campus</span>
                  <span>Curriculum source</span>
                  <span>Periods</span>
                  <span>Actions</span>
                </div>
                {data.curriculumMappings.map((m) => (
                  <div className="curriculum-row" key={m.id}>
                    <span>
                      <b>{String(m.grade_name)}</b>
                      <small>
                        {String(m.class_name || "All classes in grade")}
                      </small>
                    </span>
                    <span>
                      <b style={{ color: String(m.color) }}>
                        {String(m.subject_name)}
                      </b>
                      <small>{String(m.subject_code)}</small>
                    </span>
                    <span>
                      <b>{String(m.academic_year_name)}</b>
                      <small>{String(m.campus_name || "All campuses")}</small>
                    </span>
                    <span>
                      <b>
                        {String(m.curriculum_source || "School curriculum")}
                      </b>
                      <small>
                        {String(m.curriculum_reference || "No reference")}
                      </small>
                    </span>
                    <span>
                      <b>{String(m.weekly_periods)}</b>
                      <small>
                        {m.is_compulsory ? "Compulsory" : "Optional"}
                      </small>
                    </span>
                    {actions("mapping", m, data.canManageCurriculum)}
                  </div>
                ))}
              </div></SearchFirstList>
            ) : (
              <div className="academic-empty">
                <span>🗺️</span>
                <h3>No curriculum mappings yet</h3>
                <p>
                  {!data.subjects.length
                    ? "Add at least one subject first, then connect it to a grade or class."
                    : !data.grades.length
                      ? "Add at least one grade level before creating a curriculum mapping."
                      : "Map your subjects to grades, classes, campuses and the current academic year."}
                </p>
                {data.canManageCurriculum &&
                  data.subjects.length > 0 &&
                  data.grades.length > 0 && (
                    <button type="button" onClick={() => openForm("mapping")}>
                      ＋ Add first mapping
                    </button>
                  )}
              </div>
            )}
          </div>
        )}
      </section>
      {form && (
        <div className="academic-overlay">
          <div className="academic-form">
            <header>
              <div>
                <small>ACADEMIC SETUP</small>
                <h2>{editing ? "Edit" : "Add"} {form}</h2>
              </div>
              <button onClick={closeForm}>×</button>
            </header>
            {form === "subject" ? (
              <form onSubmit={(e) => submit(e, "create_subject")}>
                <label>
                  Subject name
                  <input name="name" required placeholder="English" defaultValue={String(editing?.name || "")} />
                </label>
                <label>
                  Subject code
                  <input name="code" required placeholder="ENG" defaultValue={String(editing?.code || "")} />
                </label>
                <label>
                  Subject type
                  <select name="subjectType" defaultValue={String(editing?.subject_type || "academic")}>
                    <option value="academic">Academic</option>
                    <option value="language">Language</option>
                    <option value="religious">Religious</option>
                    <option value="technology">Technology</option>
                    <option value="activity">Activity</option>
                  </select>
                </label>
                <label>
                  Department
                  <input name="department" placeholder="Languages" defaultValue={String(editing?.department || "")} />
                </label>
                <label>
                  Campus scope
                  <select name="campusId" defaultValue={String(editing?.campus_id || "")}>
                    <option value="">All campuses</option>
                    {data.campuses.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Weekly periods
                  <input
                    name="defaultWeeklyPeriods"
                    type="number"
                    min="1"
                    max="30"
                    defaultValue={String(editing?.default_weekly_periods || 5)}
                  />
                </label>
                <label>
                  Display color
                  <input name="color" type="color" defaultValue={String(editing?.color || "#7456de")} />
                </label>
                <label>
                  Description
                  <input
                    name="description"
                    placeholder="Subject purpose or scope"
                    defaultValue={String(editing?.description || "")}
                  />
                </label>
                <button>{editing ? "Update subject" : "Save subject"}</button>
              </form>
            ) : form === "mapping" ? (
              <form onSubmit={(e) => submit(e, "create_mapping")}>
                <label>
                  Academic year
                  <select name="academicYearId" required defaultValue={String(editing?.academic_year_id || current?.id || "")}>
                    {data.academicYears.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Grade level
                  <select name="gradeLevelId" required defaultValue={String(editing?.grade_level_id || "")}>
                    <option value="">Select grade</option>
                    {activeGrades.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Class scope
                  <select name="classId" defaultValue={String(editing?.class_id || "")}>
                    <option value="">All classes in grade</option>
                    {activeClasses.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Campus scope
                  <select name="campusId" defaultValue={String(editing?.campus_id || "")}>
                    <option value="">All campuses</option>
                    {data.campuses.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Subject
                  <select name="subjectId" required defaultValue={String(editing?.subject_id || "")}>
                    <option value="">Select subject</option>
                    {data.subjects
                      .filter((v) => v.status === "active")
                      .map((v) => (
                        <option value={v.id} key={v.id}>
                          {v.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Weekly periods
                  <input
                    name="weeklyPeriods"
                    type="number"
                    min="1"
                    max="30"
                    defaultValue={String(editing?.weekly_periods || 5)}
                  />
                </label>
                <label>
                  Curriculum source
                  <input
                    name="curriculumSource"
                    placeholder="CGP KS2 / IXL UK"
                    defaultValue={String(editing?.curriculum_source || "")}
                  />
                </label>
                <label>
                  Reference / textbook
                  <input
                    name="curriculumReference"
                    placeholder="Framework, book or syllabus reference"
                    defaultValue={String(editing?.curriculum_reference || "")}
                  />
                </label>
                <label className="academic-check">
                  <input name="isCompulsory" type="checkbox" defaultChecked={editing ? Boolean(editing.is_compulsory) : true} />{" "}
                  Compulsory subject
                </label>
                <button>{editing ? "Update curriculum mapping" : "Save curriculum mapping"}</button>
              </form>
            ) : form === "term" ? (
              <form onSubmit={(e) => submit(e, "create_term")}>
                <label>
                  Academic year
                  <select name="academicYearId" required defaultValue={String(editing?.academic_year_id || current?.id || "")}>
                    {data.academicYears.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Term name
                  <input name="name" required placeholder="Term 1" defaultValue={String(editing?.name || "")} />
                </label>
                <label>
                  Code
                  <input name="code" required placeholder="T1" defaultValue={String(editing?.code || "")} />
                </label>
                <label>
                  Display order
                  <input
                    name="sortOrder"
                    type="number"
                    min="0"
                    defaultValue={String(editing?.sort_order ?? 1)}
                  />
                </label>
                <label>
                  Starts on
                  <input name="startsOn" type="date" required defaultValue={String(editing?.starts_on || "")} />
                </label>
                <label>
                  Ends on
                  <input name="endsOn" type="date" required defaultValue={String(editing?.ends_on || "")} />
                </label>
                <button>{editing ? "Update term" : "Save term"}</button>
              </form>
            ) : form === "grade" ? (
              <form onSubmit={(e) => submit(e, "create_grade")}>
                <label>
                  Grade-level name
                  <input name="name" required placeholder="Grade 1" defaultValue={String(editing?.name || "")} />
                </label>
                <label>
                  Code
                  <input name="code" required placeholder="G1" defaultValue={String(editing?.code || "")} />
                </label>
                <label>
                  Stage
                  <select name="stage" defaultValue={String(editing?.stage || "early_years")}>
                    <option value="early_years">Early years</option>
                    <option value="primary">Primary</option>
                    <option value="middle">Middle</option>
                    <option value="secondary">Secondary</option>
                  </select>
                </label>
                <label>
                  Promotion order
                  <input
                    name="sortOrder"
                    type="number"
                    min="0"
                    defaultValue={String(editing?.sort_order ?? 1)}
                  />
                </label>
                <label>
                  Promotes to
                  <select name="promotionToGradeId" defaultValue={String(editing?.promotion_to_grade_id || "")}>
                    <option value="">Final / decide later</option>
                    {activeGrades.filter((v) => v.id !== editing?.id).map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button>{editing ? "Update grade" : "Save grade"}</button>
              </form>
            ) : form === "section" ? (
              <form onSubmit={(e) => submit(e, "create_section")}>
                <label>
                  Class
                  <select name="classId" required defaultValue={String(editing?.class_id || "")}>
                    {activeClasses.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Campus
                  <select name="campusId" required defaultValue={String(editing?.campus_id || "")}>
                    {data.campuses.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Section name
                  <input name="name" required placeholder="Section A" defaultValue={String(editing?.name || "")} />
                </label>
                <label>
                  Code
                  <input name="code" required placeholder="A" defaultValue={String(editing?.code || "")} />
                </label>
                <label>
                  Capacity
                  <input name="capacity" type="number" min="1" defaultValue={String(editing?.capacity || "")} />
                </label>
                <button>{editing ? "Update section" : "Save section"}</button>
              </form>
            ) : (
              <form onSubmit={(e) => submit(e, "create_class")}>
                <label>
                  Class / batch name
                  <input name="name" required placeholder="Reception 1" defaultValue={String(editing?.name || "")} />
                </label>
                <label>
                  Code
                  <input name="code" required placeholder="R1" defaultValue={String(editing?.code || "")} />
                </label>
                <label>
                  Academic year
                  <select name="academicYearId" defaultValue={String(editing?.academic_year_id || "")}>
                    <option value="">All years</option>
                    {data.academicYears.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Grade level
                  <select name="gradeLevelId" defaultValue={String(editing?.grade_level_id || "")}>
                    <option value="">Map later</option>
                    {activeGrades.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Campus
                  <select name="campusId" defaultValue={String(editing?.campus_id || "")}>
                    <option value="">School-wide</option>
                    {data.campuses.map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Capacity
                  <input name="capacity" type="number" min="1" defaultValue={String(editing?.capacity || "")} />
                </label>
                <label>
                  Display order
                  <input
                    name="sortOrder"
                    type="number"
                    min="0"
                    defaultValue={String(editing?.sort_order ?? 1)}
                  />
                </label>
                <button>{editing ? "Update class" : "Save class"}</button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
