"use client";
import SearchFirstList from "./SearchFirstList";
import { useEffect, useMemo, useState, type FormEvent } from "react";

type Named = { id: string; name: string };
type Assignment = Record<string, string | number | null>;
type Attachment = {
  id: string;
  assignment_id: string;
  asset_id: string;
  original_name: string;
  content_type: string;
  size_bytes: number;
};
type StudentChoice = Named & {
  admission_number: string;
  campus_id: string;
  academic_year_id: string;
  class_id: string;
  section_id: string | null;
};
type Data = {
  kind: "homework" | "assignment";
  assignments: Assignment[];
  academicYears: Array<Named & { is_current: number }>;
  classes: Array<
    Named & { campus_id: string | null; academic_year_id: string | null }
  >;
  sections: Array<Named & { class_id: string; campus_id: string }>;
  subjects: Array<Named & { code: string }>;
  resources: Named[];
  students: StudentChoice[];
  attachments: Attachment[];
  campuses: Named[];
  activeCampusId: string | null;
  canManage: boolean;
  teacherScoped: boolean;
};
const today = () => new Date().toISOString().slice(0, 10);
const inputDateTime = (value: unknown) =>
  value ? new Date(Number(value)).toISOString().slice(0, 16) : "";
const prettyBytes = (value: number) =>
  value < 1024 * 1024
    ? `${Math.max(1, Math.round(value / 1024))} KB`
    : `${(value / 1024 / 1024).toFixed(1)} MB`;

export default function HomeworkAssignmentsPanel({
  kind,
}: {
  kind: "homework" | "assignment";
}) {
  const singular = kind === "homework" ? "homework" : "assignment",
    singularTitle = kind === "homework" ? "Homework" : "Assignment",
    heading = kind === "homework" ? "Homework" : "Assignments";
  const [data, setData] = useState<Data | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [modal, setModal] = useState<"create" | "view" | "edit" | null>(null),
    [selected, setSelected] = useState<Assignment | null>(null),
    [statusFilter, setStatusFilter] = useState("all"),
    [search, setSearch] = useState("");
  const reload = async () => {
    const response = await fetch(`/api/homework-assignments?kind=${kind}`, {
      cache: "no-store",
    });
    const body = await response.json();
    if (!response.ok)
      throw new Error(body.error || `${heading} is unavailable.`);
    setData(body);
  };
  useEffect(() => {
    setData(null);
    void reload().catch((error: Error) => setMessage(error.message));
  }, [kind]);
  const visible = useMemo(
    () =>
      (data?.assignments ?? []).filter(
        (item) =>
          (statusFilter === "all" || item.status === statusFilter) &&
          (!search.trim() ||
            `${item.title} ${item.class_name} ${item.subject_name} ${item.target_student_name || ""}`
              .toLowerCase()
              .includes(search.trim().toLowerCase())),
      ),
    [data, search, statusFilter],
  );
  const activeCampus = data?.activeCampusId || data?.campuses[0]?.id || "",
    defaultYear =
      data?.academicYears.find((item) => item.is_current)?.id ||
      data?.academicYears[0]?.id ||
      "";
  function open(
    mode: "create" | "view" | "edit",
    item: Assignment | null = null,
  ) {
    setSelected(item);
    setModal(mode);
    setMessage("");
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget),
      files = formData
        .getAll("files")
        .filter((item): item is File => item instanceof File && item.size > 0);
    formData.delete("files");
    setBusy(true);
    setMessage("");
    const editing = modal === "edit" && selected,
      payload = { ...Object.fromEntries(formData), kind };
    const response = await fetch("/api/homework-assignments", {
      method: editing ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        editing ? { ...payload, id: selected.id, action: "save" } : payload,
      ),
    });
    const result = await response.json();
    if (!response.ok) {
      setBusy(false);
      setMessage(result.error || `Unable to save ${singular}.`);
      return;
    }
    for (const file of files) {
      const upload = new FormData();
      upload.set("file", file);
      const uploaded = await fetch(
        `/api/homework-assignments/${result.id}/attachments`,
        { method: "POST", body: upload },
      );
      if (!uploaded.ok) {
        const error = await uploaded.json();
        setBusy(false);
        await reload();
        setMessage(
          `${singularTitle} saved, but “${file.name}” was not uploaded: ${error.error}`,
        );
        return;
      }
    }
    setBusy(false);
    setModal(null);
    setSelected(null);
    await reload();
    setMessage(
      editing ? `${singularTitle} updated.` : `${singularTitle} created.`,
    );
  }
  async function changeStatus(item: Assignment, status: string) {
    setBusy(true);
    const response = await fetch("/api/homework-assignments", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: item.id, action: "status", status }),
    });
    const result = await response.json();
    setBusy(false);
    setMessage(response.ok ? "Status updated." : result.error);
    if (response.ok) await reload();
  }
  async function remove(item: Assignment) {
    if (!confirm(`Delete “${item.title}” permanently?`)) return;
    setBusy(true);
    const response = await fetch(
      `/api/homework-assignments?id=${encodeURIComponent(String(item.id))}`,
      { method: "DELETE" },
    );
    setBusy(false);
    if (response.ok) {
      await reload();
      setMessage(`${singularTitle} deleted.`);
    } else setMessage((await response.json()).error);
  }
  async function removeAttachment(item: Assignment, attachment: Attachment) {
    if (!confirm(`Remove “${attachment.original_name}”?`)) return;
    setBusy(true);
    const response = await fetch(
      `/api/homework-assignments/${item.id}/attachments?attachmentId=${attachment.id}`,
      { method: "DELETE" },
    );
    setBusy(false);
    if (response.ok) {
      await reload();
      setMessage("Attachment removed.");
    } else setMessage((await response.json()).error);
  }
  if (!data)
    return (
      <section className="learning-shell">
        <div className="learning-empty">
          {message || `Loading ${heading.toLowerCase()}…`}
        </div>
      </section>
    );
  const openCount = data.assignments.filter(
    (item) =>
      item.status === "published" &&
      (!item.due_at || Number(item.due_at) >= Date.now()),
  ).length;
  return (
    <section className="learning-shell">
      <div className="phase-heading">
        <div>
          <h1>{heading}</h1>
          <p>
            {kind === "homework"
              ? "Create and share take-home work with a class or an individual student."
              : "Create, publish and monitor assessed class assignments."}
          </p>
        </div>
        {data.canManage && (
          <button
            className="solid-primary-button"
            onClick={() => open("create")}
          >
            + New {singular}
          </button>
        )}
      </div>
      {data.teacherScoped && (
        <p className="learning-message">
          Teacher view: only your assigned classes, sections, subjects and
          students are shown.
        </p>
      )}
      {message && <p className="learning-message">{message}</p>}
      <div className="learning-stats">
        <article>
          <span>{kind === "homework" ? "📘" : "📝"}</span>
          <strong>{data.assignments.length}</strong>
          <small>Total</small>
        </article>
        <article>
          <span>📣</span>
          <strong>{openCount}</strong>
          <small>Open now</small>
        </article>
        <article>
          <span>🗒️</span>
          <strong>
            {data.assignments.filter((item) => item.status === "draft").length}
          </strong>
          <small>Drafts</small>
        </article>
        <article>
          <span>✅</span>
          <strong>
            {data.assignments.filter((item) => item.status === "closed").length}
          </strong>
          <small>Closed</small>
        </article>
      </div>
      <div className="learning-card">
        <div className="homework-toolbar">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={`Search ${heading.toLowerCase()}, class or student`}
            aria-label={`Search ${heading.toLowerCase()}`}
          />
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            aria-label="Filter status"
          >
            <option value="all">All statuses</option>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="closed">Closed</option>
          </select>
        </div>
        <SearchFirstList label="records"><div className="homework-table-wrap">
          <table className="homework-table">
            <thead>
              <tr>
                <th>{singularTitle}</th>
                <th>Class / section</th>
                <th>Assigned to</th>
                <th>Subject</th>
                <th>Due</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((item) => (
                <tr key={String(item.id)}>
                  <td>
                    <strong>{String(item.title)}</strong>
                    <small>{String(item.created_by_name || "")}</small>
                  </td>
                  <td>
                    {String(item.class_name)}
                    <small>{String(item.section_name || "Whole class")}</small>
                  </td>
                  <td>
                    {item.target_student_id ? (
                      <>
                        <strong>{String(item.target_student_name)}</strong>
                        <small>{String(item.target_admission_number)}</small>
                      </>
                    ) : (
                      "Whole class"
                    )}
                  </td>
                  <td>{String(item.subject_name)}</td>
                  <td>
                    {item.due_at
                      ? new Date(Number(item.due_at)).toLocaleString()
                      : "No deadline"}
                  </td>
                  <td>
                    <span className={`learning-status ${item.status}`}>
                      {String(item.status)}
                    </span>
                  </td>
                  <td>
                    <div className="homework-actions">
                      <button
                        title="View"
                        aria-label={`View ${item.title}`}
                        onClick={() => open("view", item)}
                      >
                        👁
                      </button>
                      {data.canManage && (
                        <>
                          <button
                            title="Edit"
                            aria-label={`Edit ${item.title}`}
                            onClick={() => open("edit", item)}
                          >
                            ✏️
                          </button>
                          <button
                            title={
                              item.status === "published" ? "Close" : "Publish"
                            }
                            disabled={busy}
                            onClick={() =>
                              changeStatus(
                                item,
                                item.status === "published"
                                  ? "closed"
                                  : "published",
                              )
                            }
                          >
                            {item.status === "published" ? "✅" : "📣"}
                          </button>
                          <button
                            className="danger"
                            title="Delete"
                            disabled={busy}
                            onClick={() => remove(item)}
                          >
                            🗑
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!visible.length && (
            <div className="learning-empty">
              No {heading.toLowerCase()} match these filters.
            </div>
          )}
        </div></SearchFirstList>
      </div>
      {modal && (
        <div
          className="profile-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="homework-modal-title"
          onMouseDown={(event) =>
            event.target === event.currentTarget && setModal(null)
          }
        >
          <div className="homework-modal">
            <header>
              <div>
                <small>
                  {modal === "create"
                    ? `New ${singular}`
                    : modal === "edit"
                      ? `Update ${singular}`
                        : `${singularTitle} details`}
                </small>
                <h2 id="homework-modal-title">
                  {modal === "create"
                    ? `Create ${singular}`
                    : String(selected?.title)}
                </h2>
              </div>
              <button aria-label="Close" onClick={() => setModal(null)}>
                ×
              </button>
            </header>
            <div className="homework-modal-body">
              {modal === "view" && selected ? (
                <WorkDetails
                  item={selected}
                  attachments={data.attachments.filter(
                    (file) => file.assignment_id === selected.id,
                  )}
                  canManage={data.canManage}
                  onRemove={(file) => removeAttachment(selected, file)}
                />
              ) : (
                <WorkForm
                  kind={kind}
                  data={data}
                  selected={modal === "edit" ? selected : null}
                  activeCampus={activeCampus}
                  defaultYear={defaultYear}
                  busy={busy}
                  onSubmit={save}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function WorkDetails({
  item,
  attachments,
  canManage,
  onRemove,
}: {
  item: Assignment;
  attachments: Attachment[];
  canManage: boolean;
  onRemove: (item: Attachment) => void;
}) {
  return (
    <div className="homework-detail">
      <p>{String(item.instructions || "No instructions provided.")}</p>
      <dl>
        {[
          ["Campus", item.campus_name],
          ["Academic year", item.academic_year_name],
          ["Class", item.class_name],
          ["Section", item.section_name || "Whole class"],
          ["Assigned to", item.target_student_name || "Whole class"],
          ["Subject", item.subject_name],
          ["Maximum points", item.max_points],
          ["Assigned on", item.assigned_on],
          [
            "Due",
            item.due_at
              ? new Date(Number(item.due_at)).toLocaleString()
              : "No deadline",
          ],
          ["Status", item.status],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <dt>{String(label)}</dt>
            <dd>{String(value)}</dd>
          </div>
        ))}
      </dl>
      {item.external_url && (
        <a
          className="homework-resource-link"
          href={String(item.external_url)}
          target="_blank"
          rel="noreferrer"
        >
          🔗 Open supporting link
        </a>
      )}
      <div className="homework-attachments">
        <h3>Attachments</h3>
        {attachments.length ? (
          attachments.map((file) => (
            <article key={file.id}>
              {file.content_type.startsWith("image/") && (
                <img
                  src={`/api/homework-assignments/${item.id}/attachments?attachmentId=${file.id}&preview=1`}
                  alt=""
                />
              )}
              <span>
                <b>{file.original_name}</b>
                <small>{prettyBytes(Number(file.size_bytes))}</small>
              </span>
              <a
                href={`/api/homework-assignments/${item.id}/attachments?attachmentId=${file.id}`}
                title="Download"
                aria-label={`Download ${file.original_name}`}
              >
                ⬇️
              </a>
              {canManage && (
                <button
                  type="button"
                  title="Remove file"
                  aria-label={`Remove ${file.original_name}`}
                  onClick={() => onRemove(file)}
                >
                  🗑
                </button>
              )}
            </article>
          ))
        ) : (
          <p>No files attached.</p>
        )}
      </div>
    </div>
  );
}

function WorkForm({
  kind,
  data,
  selected,
  activeCampus,
  defaultYear,
  busy,
  onSubmit,
}: {
  kind: "homework" | "assignment";
  data: Data;
  selected: Assignment | null;
  activeCampus: string;
  defaultYear: string;
  busy: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [campusId, setCampusId] = useState(
      String(selected?.campus_id || activeCampus),
    ),
    [academicYearId, setAcademicYearId] = useState(
      String(selected?.academic_year_id || defaultYear),
    ),
    [classId, setClassId] = useState(String(selected?.class_id || "")),
    [sectionId, setSectionId] = useState(String(selected?.section_id || "")),
    [targetMode, setTargetMode] = useState(
      selected?.target_student_id ? "student" : "class",
    ),
    [studentId, setStudentId] = useState(
      String(selected?.target_student_id || ""),
    );
  const classes = data.classes.filter(
    (item) =>
      (!campusId || !item.campus_id || item.campus_id === campusId) &&
      (!academicYearId ||
        !item.academic_year_id ||
        item.academic_year_id === academicYearId),
  );
  const sections = data.sections.filter(
    (item) =>
      item.class_id === classId && (!campusId || item.campus_id === campusId),
  );
  const students = data.students.filter(
    (item) =>
      item.campus_id === campusId &&
      item.academic_year_id === academicYearId &&
      item.class_id === classId &&
      (!sectionId || item.section_id === sectionId),
  );
  const resetTarget = (next: {
    campusId?: string;
    academicYearId?: string;
  }) => {
    if (next.campusId !== undefined) setCampusId(next.campusId);
    if (next.academicYearId !== undefined)
      setAcademicYearId(next.academicYearId);
    setClassId("");
    setSectionId("");
    setStudentId("");
  };
  return (
    <form className="homework-form" onSubmit={onSubmit}>
      <input type="hidden" name="kind" value={kind} />
      <label className="span-2">
        Title
        <input
          name="title"
          required
          maxLength={160}
          defaultValue={String(selected?.title || "")}
        />
      </label>
      <label className="span-2">
        Instructions
        <textarea
          name="instructions"
          rows={5}
          defaultValue={String(selected?.instructions || "")}
        />
      </label>
      <label>
        Campus
        <select
          name="campusId"
          required
          value={campusId}
          onChange={(event) => resetTarget({ campusId: event.target.value })}
        >
          <option value="" disabled>
            Select campus
          </option>
          {data.campuses.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Academic year
        <select
          name="academicYearId"
          required
          value={academicYearId}
          onChange={(event) =>
            resetTarget({ academicYearId: event.target.value })
          }
        >
          <option value="" disabled>
            Select academic year
          </option>
          {data.academicYears.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Class
        <select
          name="classId"
          required
          value={classId}
          onChange={(event) => {
            setClassId(event.target.value);
            setSectionId("");
            setStudentId("");
          }}
        >
          <option value="" disabled>
            {classes.length
              ? "Select class"
              : "No classes for this campus and year"}
          </option>
          {classes.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Section
        <select
          name="sectionId"
          value={sectionId}
          onChange={(event) => {
            setSectionId(event.target.value);
            setStudentId("");
          }}
          disabled={!classId}
        >
          <option value="">
            {classId ? "Whole class / all sections" : "Select a class first"}
          </option>
          {sections.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Assign to
        <select
          name="targetMode"
          value={targetMode}
          onChange={(event) => {
            setTargetMode(event.target.value);
            setStudentId("");
          }}
        >
          <option value="class">Whole class</option>
          <option value="student">Single student</option>
        </select>
      </label>
      <label>
        Student
        <select
          name="targetStudentId"
          value={studentId}
          onChange={(event) => {
            const id = event.target.value,
              student = students.find((item) => item.id === id);
            setStudentId(id);
            if (student?.section_id) setSectionId(student.section_id);
          }}
          disabled={targetMode !== "student" || !classId}
          required={targetMode === "student"}
        >
          <option value="">
            {classId ? "Select enrolled student" : "Select a class first"}
          </option>
          {students.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · {item.admission_number}
            </option>
          ))}
        </select>
      </label>
      <label>
        Subject
        <select
          name="subjectId"
          required
          defaultValue={String(selected?.subject_id || "")}
        >
          <option value="" disabled>
            Select subject
          </option>
          {data.subjects.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Assigned on
        <input
          name="assignedOn"
          type="date"
          required
          defaultValue={String(selected?.assigned_on || today())}
        />
      </label>
      <label>
        Due date &amp; time
        <input
          name="dueAt"
          type="datetime-local"
          defaultValue={inputDateTime(selected?.due_at)}
        />
      </label>
      <label>
        Maximum points
        <input
          name="maxPoints"
          type="number"
          min="1"
          max="10000"
          step="0.5"
          defaultValue={String(selected?.max_points || 100)}
        />
      </label>
      <label className="span-2">
        Supporting link
        <input
          name="externalUrl"
          type="url"
          placeholder="https://…"
          defaultValue={String(selected?.external_url || "")}
        />
      </label>
      <label>
        Learning resource
        <select
          name="resourceId"
          defaultValue={String(selected?.resource_id || "")}
        >
          <option value="">None</option>
          {data.resources.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Status
        <select
          name="status"
          defaultValue={String(selected?.status || "draft")}
        >
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          <option value="closed">Closed</option>
        </select>
      </label>
      <label className="span-2 homework-file-picker">
        Attach files
        <input
          name="files"
          type="file"
          multiple
          accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
        />
        <small>
          Pictures, PDF, Word, Excel, PowerPoint, text, CSV or ZIP. Maximum 10
          MB per file.
        </small>
      </label>
      <div className="span-2 homework-form-actions">
        <button type="submit" disabled={busy}>
          {busy ? "Saving…" : selected ? "Save changes" : `Create ${kind}`}
        </button>
      </div>
    </form>
  );
}
