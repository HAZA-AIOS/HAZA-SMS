"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAppDialogs } from "./AppDialogs";
import FinancialDocumentGenerator from "./FinancialDocumentGenerator";
import { StudyDialog } from "./StudyForms";
import {
  starterTemplates,
  documentFields,
  signatureFields,
  type TemplateDesign,
  type DesignField,
} from "../lib/document-template-design";
import "./styles/templates.css";
type Template = {
  copyFrom?: string;
  id: string;
  revision: number;
  campus_id: string | null;
  archived_at: number | null;
  config: TemplateDesign;
};
type Choice = {
  id: string;
  name: string;
  campus_id?: string;
  class_id?: string;
  academic_year_id?: string;
};
type Options = {
  categories: string[];
  campuses: Choice[];
  campusId: string;
  allCampuses: boolean;
  canManage: boolean;
  canIssue: boolean;
  canPrintVouchers?:boolean; canPrintPayslips?:boolean;
  classes: Choice[];
  sections: Choice[];
  years: Choice[];
};
type Issued = {
  id: string;
  serial: string;
  title: string;
  recipient_name: string;
  issue_date: string;
  cancelled_at: number | null;
  cancellation_reason: string;
  template_revision: number;
};
async function responseJson(r: Response) {
  const text = await r.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error(
      r.status === 413
        ? "The upload is too large. Choose a source up to 25 MB and a background up to 10 MB."
        : "The request could not be completed. Please retry.",
    );
  }
  if (!r.ok) throw Error(data.error || "The request failed.");
  return data;
}
const icon = (
  label: string,
  symbol: string,
  onClick: () => void,
  disabled = false,
) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    onClick={onClick}
    disabled={disabled}
  >
    {symbol}
  </button>
);
export default function TemplatesPanel() {
  const [options, setOptions] = useState<Options | null>(null),
    [tab, setTab] = useState("Template Library"),
    [campus, setCampus] = useState(""),
    [q, setQ] = useState(""),
    [browse, setBrowse] = useState(false),
    [offset, setOffset] = useState(0),
    [rev, setRev] = useState(0);
  const [archived, setArchived] = useState(false),
    [items, setItems] = useState<Template[]>([]),
    [documents, setDocuments] = useState<Issued[]>([]),
    [more, setMore] = useState(false),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<Template | null>(null),
    [generate, setGenerate] = useState<Template | null>(null);
  const dialogs = useAppDialogs();
  useEffect(() => {
    const c = new AbortController();
    fetch("/api/templates?mode=options", { signal: c.signal })
      .then(responseJson)
      .then((o) => {
        setOptions(o);
        setCampus(o.campusId || "");
      })
      .catch((e) => {
        if (!c.signal.aborted) setMessage(e.message);
      });
    return () => c.abort();
  }, []);
  useEffect(() => {
    setItems([]);
    setDocuments([]);
    setMore(false);
    if (!browse || !options) return;
    const c = new AbortController();
    setMessage("");
    setBusy(true);
    const p = new URLSearchParams({
      q,
      campusId: campus,
      offset: String(offset),
      archived: archived ? "1" : "0",
      blank: tab === "Blank Forms" ? "1" : "0",
      financial: tab === "Financial documents" ? "1" : "0",
    });
    fetch(
      (tab === "Issued Documents"
        ? "/api/templates/issued?"
        : "/api/templates?") + p,
      { signal: c.signal },
    )
      .then(responseJson)
      .then((data) => {
        if (!c.signal.aborted) {
          setItems(data.templates || []);
          setDocuments(data.documents || []);
          setMore(data.hasMore);
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setMessage(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) setBusy(false);
      });
    return () => c.abort();
  }, [options, browse, q, campus, tab, offset, rev, archived]);
  function switchTab(value: string) {
    setTab(value);
    setQ("");
    setBrowse(false);
    setOffset(0);
    setArchived(false);
    setMessage("");
  }
  async function changeStatus(t: Template) {
    if (
      !(await dialogs.confirm(
        (t.archived_at ? "Restore" : "Archive") + " “" + t.config.title + "”?",
        {
          title: "Template status",
          confirmLabel: t.archived_at ? "Restore" : "Archive",
        },
      ))
    )
      return;
    try {
      await responseJson(
        await fetch("/api/templates", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            id: t.id,
            revision: t.revision,
            action: t.archived_at ? "restore" : "archive",
          }),
        }),
      );
      setRev((r) => r + 1);
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  async function cancel(d: Issued) {
    const reason = await dialogs.prompt(
      "Enter the reason for cancelling " + d.serial + ".",
    );
    if (!reason) return;
    if (
      !(await dialogs.confirm(
        "Cancel " + d.serial + "? Its issuance history will be retained.",
        { title: "Cancel document", confirmLabel: "Cancel document" },
      ))
    )
      return;
    try {
      await responseJson(
        await fetch("/api/templates/issued", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: d.id, reason }),
        }),
      );
      setRev((r) => r + 1);
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  return (
    <section className="templates-module">
      <header className="phase-heading">
        <div>
          <h1>Templates</h1>
          <p>
            Design school documents, generate letters and certificates, and
            track issued copies.
          </p>
        </div>
      </header>
      <nav className="template-tabs" aria-label="Templates sections">
        {[
          "Template Library",
          "Financial documents",
          ...(options?.canManage ? ["Create / Upload Design"] : []),
          ...(options?.canIssue ? ["Generate Documents"] : []),
          "Issued Documents",
          "Blank Forms",
        ].map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              if (t === "Create / Upload Design") {
                setEditor({
                  id: "",
                  revision: 0,
                  campus_id: campus || null,
                  archived_at: null,
                  config: {
                    ...starterTemplates[0].config,
                    title: "New template",
                    body: "{{remarks}}",
                    fields: [], bundledBackground: undefined, editableFields: [],
                    header: "school", signatures: [], prefix: "DOC", margin: 16,
                    fontFamily: "Arial", bodyFontSize: 13,
                  },
                });
              } else switchTab(t);
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      {options && (
        <div className="template-controls">
          <label>
            Campus
            <select
              value={campus}
              onChange={(e) => {
                setCampus(e.target.value);
                setOffset(0);
                setBrowse(false);
                setQ("");
              }}
            >
              {options.allCampuses && (
                <option value="">All permitted campuses</option>
              )}
              {options.campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Search{" "}
            {tab === "Issued Documents" ? "issued documents" : "templates"}
            <input
              type="search"
              value={q}
              placeholder={
                tab === "Issued Documents"
                  ? "Recipient, title or serial number"
                  : "Title or category"
              }
              onFocus={() => setBrowse(true)}
              onClick={() => setBrowse(true)}
              onChange={(e) => {
                setQ(e.target.value);
                setBrowse(true);
                setOffset(0);
              }}
            />
          </label>
          {tab !== "Issued Documents" && (
            <label>
              Template status
              <select
                value={archived ? "archived" : "active"}
                onChange={(e) => {
                  setArchived(e.target.value === "archived");
                  setOffset(0);
                  setBrowse(true);
                }}
              >
                <option value="active">Active templates</option>
                <option value="archived">Archived templates</option>
              </select>
            </label>
          )}
        </div>
      )}
      {message && <p role="alert">{message}</p>}
      {!options && !message && <p>Loading Templates…</p>}
      {options && !browse && (
        <p>Click the search box to browse templates or issued documents.</p>
      )}
      {busy && <p role="status">Loading…</p>}
      {browse && !busy && tab !== "Issued Documents" && (
        <div className="template-grid">
          {items.map((t) => (
            <article className="template-card" key={t.id}>
              <small>
                {t.config.category} ·{" "}
                {t.id.startsWith("starter:")
                  ? (t.config.documentKind ? "Global financial starter" : t.config.bundledBackground || t.config.background ? "Artwork template" : "Basic template")
                  : t.campus_id
                    ? "Campus template"
                    : "School template"}
              </small>
              {(t.config.bundledBackground || t.config.background) && <img className="template-card-artwork" loading="lazy" src={t.config.background ? "/api/templates/files?" + new URLSearchParams({templateId:t.id,revision:String(t.revision),slot:"background"}) : t.config.bundledBackground} alt={t.config.title + " artwork"} />}
              <h2>{t.config.title}</h2>
              <p>
                {t.config.audience} · A4 {t.config.orientation} ·{" "}
                {t.config.language === "ur" ? "Urdu" : "English"} · v
                {t.revision}
              </p>
              {t.config.originName && <p>Design: {t.config.originName}</p>}
              <div className="template-actions">
                {(t.config.documentKind ? (t.config.documentKind==="fee_voucher"?options?.canPrintVouchers:options?.canPrintPayslips) : options?.canIssue) &&
                  !t.archived_at &&
                  icon(
                    tab === "Generate Documents"
                      ? "Select template"
                      : "Generate or preview",
                    "▣",
                    () => setGenerate(t),
                  )}
                {options?.canManage &&
                  icon(
                    t.id.startsWith("starter:")
                      ? "Customize starter"
                      : "Edit template",
                    "✎",
                    () => setEditor(t),
                    !!t.archived_at,
                  )}
                {options?.canManage &&
                  icon("Duplicate template", "⧉", () =>
                    setEditor({
                      ...t,
                      copyFrom: t.id,
                      id: "",
                      revision: 0,
                      campus_id: campus || null,
                      archived_at: null,
                      config: {
                        ...t.config,
                        title: t.config.title + " — copy",
                      },
                    }),
                  )}
                {options?.canManage &&
                  !t.id.startsWith("starter:") &&
                  icon(
                    t.archived_at ? "Restore template" : "Archive template",
                    t.archived_at ? "↶" : "▤",
                    () => void changeStatus(t),
                  )}
                {t.config.source && (
                  <a
                    title="Download source file"
                    aria-label="Download source file"
                    href={
                      "/api/templates/files?" +
                      new URLSearchParams({
                        templateId: t.id,
                        revision: String(t.revision),
                        slot: "source",
                      })
                    }
                  >
                    ⇩
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {browse && !busy && tab === "Issued Documents" && (
        <div className="template-table">
          <table>
            <thead>
              <tr>
                <th>Serial / title</th>
                <th>Recipient</th>
                <th>Issued</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {documents.map((d) => (
                <tr key={d.id}>
                  <td>
                    {d.serial}
                    <small>
                      {d.title} · template v{d.template_revision}
                    </small>
                  </td>
                  <td>{d.recipient_name}</td>
                  <td>{d.issue_date}</td>
                  <td>
                    {d.cancelled_at
                      ? "Cancelled · " + d.cancellation_reason
                      : "Issued"}
                  </td>
                  <td>
                    <div className="template-actions">
                      {!d.cancelled_at && (
                        <a
                          title="View / print issued copy"
                          aria-label="View / print issued copy"
                          target="_blank"
                          rel="noreferrer"
                          href={"/api/templates/issued?id=" + d.id}
                        >
                          ◉
                        </a>
                      )}
                      {options?.canIssue &&
                        !d.cancelled_at &&
                        icon("Cancel document", "×", () => void cancel(d))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {browse &&
        !busy &&
        !(tab === "Issued Documents" ? documents : items).length && (
          <p>No matching records.</p>
        )}
      {browse && (offset > 0 || more) && (
        <nav className="template-pages">
          <button disabled={!offset} onClick={() => setOffset(offset - 25)}>
            Previous
          </button>
          <span>Page {offset / 25 + 1}</span>
          <button disabled={!more} onClick={() => setOffset(offset + 25)}>
            Next
          </button>
        </nav>
      )}
      {editor && options && (
        <TemplateEditor
          template={editor}
          options={options}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            setRev((r) => r + 1);
            setBrowse(true);
            setMessage("Template saved.");
          }}
        />
      )}
      {generate && options && (generate.config.documentKind ? <FinancialDocumentGenerator template={generate} campusId={campus} campuses={options.campuses} canManage={options.canManage} onClose={()=>setGenerate(null)}/> : <TemplateGenerator
          template={generate}
          campusId={campus}
          options={options}
          onClose={() => setGenerate(null)}
          onIssued={() => setRev((r) => r + 1)}
        />
      )}
    </section>
  );
}
function TemplateEditor({
  template: t,
  options,
  onClose,
  onSaved,
}: {
  template: Template;
  options: Options;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [design, setDesign] = useState<TemplateDesign>(
      structuredClone(t.config),
    ),
    [campus, setCampus] = useState(t.campus_id || ""),
    [source, setSource] = useState<File | null>(null),
    [background, setBackground] = useState<File | null>(null),
    [bgUrl, setBgUrl] = useState(""),
    [removeBg, setRemoveBg] = useState(false);
  const [selected, setSelected] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [custom, setCustom] = useState(design.customFields.join(", "));
  const board = useRef<HTMLDivElement>(null),
    drag = useRef<{
      id: string;
      x: number;
      y: number;
      startX: number;
      startY: number;
    } | null>(null);
  const dialogs = useAppDialogs();
  useEffect(() => {
    if (background) {
      const url = URL.createObjectURL(background);
      setBgUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setBgUrl(
      !removeBg && design.background && (t.id || t.copyFrom)
        ? "/api/templates/files?" +
            new URLSearchParams({
              templateId: t.copyFrom || t.id,
              slot: "background",
            })
        : !removeBg ? design.bundledBackground || "" : "",
    );
  }, [background, design.bundledBackground, design.background, removeBg, t.id, t.revision, t.copyFrom]);
  const field = design.fields.find((f) => f.id === selected);
  const update = (change: Partial<TemplateDesign>) =>
    setDesign((d) => ({ ...d, ...change }));
  const move = (id: string, change: Partial<DesignField>) =>
    setDesign((d) => ({
      ...d,
      fields: d.fields.map((f) => (f.id === id ? { ...f, ...change } : f)),
    }));
  async function chooseFile(file: File | null) {
    if (!file) return;
    setError("");
    setSource(file);
    if (file.size > 25 * 1024 * 1024) {
      setError("Source files can be up to 25 MB.");
      return;
    }
    if (["image/png", "image/jpeg"].includes(file.type)) {
      setBackground(file);
      setRemoveBg(false);
      return;
    }
    if (file.type !== "application/pdf") return;
    setBusy(true);
    let loading: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;
    try {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const worker = new Worker(
        new URL("./pdf-preview.worker.ts", import.meta.url),
        { type: "module" },
      );
      const pdfWorker = pdfjs.PDFWorker.create({ port: worker });
      loading = pdfjs.getDocument({
        worker: pdfWorker,
        data: new Uint8Array(await file.arrayBuffer()),
        stopAtErrors: true,
      });
      const pdf = await loading.promise;
      if (pdf.numPages !== 1)
        throw Error(
          "Use a single-page PDF for the printable background. The selected PDF can still be retained as a source file.",
        );
      const page = await pdf.getPage(1),
        viewport = page.getViewport({ scale: 1.6 }),
        canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({
        canvasContext: canvas.getContext("2d")!,
        viewport,
        canvas,
      }).promise;
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) throw Error("PDF image conversion failed.");
      setBackground(
        new File([blob], "template-background.png", { type: "image/png" }),
      );
      setRemoveBg(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      await loading?.destroy();
      setBusy(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (busy) return;
    if (
      !(await dialogs.confirm("Save this template design as a new version?", {
        title: "Save template",
        confirmLabel: "Save",
      }))
    )
      return;
    setBusy(true);
    try {
      const f = new FormData();
      f.set(
        "design",
        JSON.stringify({
          ...design,
          customFields: custom
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      );
      f.set("id", t.id);
      if (t.copyFrom) f.set("copyFrom", t.copyFrom);
      f.set("revision", String(t.revision));
      f.set("campusId", campus);
      if (source) f.set("source", source);
      if (background) f.set("background", background);
      if (removeBg) f.set("removeBackground", "1");
      await responseJson(
        await fetch("/api/templates", { method: "POST", body: f }),
      );
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <StudyDialog
      title={
        t.id && !t.id.startsWith("starter:")
          ? "Edit template"
          : "Create template"
      }
      busy={busy}
      onClose={onClose}
    >
      <form className="template-editor" onSubmit={save}>
        <fieldset disabled={busy}>
          <div className="template-form-grid">
            <label>
              Title
              <input
                required
                maxLength={180}
                value={design.title}
                onChange={(e) => update({ title: e.target.value })}
              />
            </label>
            <label>
              Category
              <input
                required
                list="template-categories"
                maxLength={100}
                value={design.category}
                onChange={(e) => update({ category: e.target.value })}
              />
              <datalist id="template-categories">
                {options.categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </datalist>
            </label>
            <label>
              Campus scope
              <select
                value={campus}
                disabled={!!t.id && !t.id.startsWith("starter:")}
                onChange={(e) => setCampus(e.target.value)}
              >
                {options.allCampuses && <option value="">School-wide</option>}
                {options.campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>Document type<select value={design.documentKind||"standard"} disabled={!!t.id&&!t.id.startsWith("starter:")} onChange={e=>{
              const kind=e.target.value as "fee_voucher"|"payslip"|"standard";
              update({documentKind:kind==="standard"?undefined:kind,audience:kind==="payslip"?"staff":"student",category:kind==="standard"?design.category:"Financial documents",fields:[],body:"",signatures:[],bundledBackground:undefined});
            }}><option value="standard">Certificate / letter / form</option><option value="fee_voucher">Student fee voucher</option><option value="payslip">Employee payslip</option></select></label>
            {design.documentKind&&<p>Financial values come from the selected voucher or payslip. Upload an empty background and add or move the required fields.</p>}
            <label>
              Recipient
              <select disabled={!!design.documentKind}
                value={design.audience}
                onChange={(e) =>
                  update({
                    audience: e.target.value as TemplateDesign["audience"],
                  })
                }
              >
                <option value="student">Student</option>
                <option value="staff">Employee</option>
                <option value="general">General / blank form</option>
              </select>
            </label>
            <label>
              Orientation
              <select
                value={design.orientation}
                onChange={(e) =>
                  update({
                    orientation: e.target
                      .value as TemplateDesign["orientation"],
                  })
                }
              >
                <option value="portrait">A4 portrait</option>
                <option value="landscape">A4 landscape</option>
              </select>
            </label>
            <label>
              Language
              <select
                value={design.language}
                onChange={(e) =>
                  update({ language: e.target.value as "en" | "ur" })
                }
              >
                <option value="en">English</option>
                <option value="ur">Urdu</option>
              </select>
            </label>
            <label>
              Print header
              <select
                value={design.header}
                onChange={(e) =>
                  update({ header: e.target.value as TemplateDesign["header"] })
                }
              >
                <option value="school">School branding</option>
                <option value="artwork">Uploaded artwork</option>
                <option value="plain">Preprinted letterhead / plain</option>
              </select>
            </label>
            <label>
              Page margin (mm)
              <input
                type="number"
                min="0"
                max="40"
                value={design.margin ?? 16}
                onChange={(e) => update({ margin: Number(e.target.value) })}
              />
            </label>
            <label>
              Document font
              <select
                value={design.fontFamily || "Arial"}
                onChange={(e) => update({ fontFamily: e.target.value })}
              >
                {[
                  "Arial",
                  "Georgia",
                  "Times New Roman",
                  "Noto Nastaliq Urdu",
                ].map((font) => (
                  <option key={font}>{font}</option>
                ))}
              </select>
            </label>
            <label>
              Wording size (pt)
              <input
                type="number"
                min="8"
                max="28"
                value={design.bodyFontSize ?? 13}
                onChange={(e) =>
                  update({ bodyFontSize: Number(e.target.value) })
                }
              />
            </label>
            <label>
              Serial prefix
              <input
                required
                maxLength={20}
                value={design.prefix}
                onChange={(e) => update({ prefix: e.target.value })}
              />
            </label>
            <label className="template-span">
              Design or source file
              <input
                type="file"
                onChange={(e) => void chooseFile(e.target.files?.[0] || null)}
              />
              <small>
                PNG/JPEG or a single-page PDF becomes the background. Word,
                PowerPoint and other source files are retained for download.
                Source up to 25 MB, background up to 10 MB.
              </small>
            </label>
            <label className="template-span">
              Custom field keys
              <input
                value={custom}
                placeholder="custom_award_reason, custom_event"
                onChange={(e) => setCustom(e.target.value)}
              />
            </label>
            <label className="template-span">
              Wording
              <textarea
                rows={8}
                dir={design.language === "ur" ? "rtl" : "ltr"}
                value={design.body}
                onChange={(e) => update({ body: e.target.value })}
              />
            </label>
            <label>
              Insert wording field
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value)
                    update({
                      body: design.body + " {{" + e.target.value + "}}",
                    });
                  e.target.value = "";
                }}
              >
                <option value="">Choose field</option>
                {[
                  ...documentFields.map((f) => ({ key: f[0], label: f[1] })),
                  ...custom
                    .split(",")
                    .map((k) => ({ key: k.trim(), label: k.trim() }))
                    .filter((f) => f.key),
                ]
                  .filter(
                    (f) =>
                      ![
                        "logo",
                        "photo",
                        "results",
                        ...signatureFields,
                      ].includes(f.key),
                  )
                  .map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <details>
            <summary>Signatures and official stamp</summary>
            <p>
              Use the images saved in the school profile. Select the intended
              signatories.
            </p>
            <div className="template-checks">
              {signatureFields.map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={design.signatures.includes(k)}
                    onChange={(e) =>
                      update({
                        signatures: e.target.checked
                          ? [...design.signatures, k]
                          : design.signatures.filter((s) => s !== k),
                      })
                    }
                  />
                  {documentFields.find(f => f[0] === k)?.[1] || k.replace(/^custom_/, "").replaceAll("_", " ")}
                </label>
              ))}
            </div>
          </details>
          <h3>Positioned design fields</h3>
          <p>
            Add fields for your artwork, then drag or enter exact positions.
            With positioned fields, the page uses these fields in place of the
            flowing wording layout. Add a text field for additional wording.
          </p>
          <div className="template-actions">
            <select
              aria-label="Add positioned field"
              value=""
              onChange={(e) => {
                if (!e.target.value) return;
                const key = e.target.value,
                  id = crypto.randomUUID();
                update({
                  fields: [
                    ...design.fields,
                    {
                      id,
                      key,
                      label:
                        documentFields.find((f) => f[0] === key)?.[1] || key,
                      text: key === "text" ? "Your text" : "",
                      x: 10,
                      y: 30,
                      width: 80,
                      fontSize: 16,
                      align: "center",
                      bold: false,
                    },
                  ],
                });
                setSelected(id);
              }}
            >
              <option value="">Add a field</option>
              {[
                ...documentFields.map(([key, label]) => ({ key, label })),
                { key: "text", label: "Custom text" },
                ...custom
                  .split(",")
                  .map((k) => ({ key: k.trim(), label: k.trim() }))
                  .filter((f) => f.key),
              ].map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
            {bgUrl && (
              <button
                type="button"
                onClick={() => {
                  setBackground(null);
                  setRemoveBg(true);
                }}
              >
                Remove background
              </button>
            )}
          </div>
          <div
            className="template-canvas"
            ref={board}
            style={{
              aspectRatio:
                design.orientation === "portrait" ? "210 / 297" : "297 / 210",
            }}
            onPointerMove={(e) => {
              if (!drag.current || !board.current) return;
              const rect = board.current.getBoundingClientRect(),
                f = design.fields.find((f) => f.id === drag.current!.id)!;
              move(f.id, {
                x:
                  Math.round(
                    Math.max(
                      0,
                      Math.min(
                        100 - f.width,
                        drag.current.x +
                          ((e.clientX - drag.current.startX) / rect.width) *
                            100,
                      ),
                    ) * 10,
                  ) / 10,
                y:
                  Math.round(
                    Math.max(
                      0,
                      Math.min(
                        98,
                        drag.current.y +
                          ((e.clientY - drag.current.startY) / rect.height) *
                            100,
                      ),
                    ) * 10,
                  ) / 10,
              });
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
          >
            {bgUrl && <img src={bgUrl} alt="Template background" />}
            {design.fields.map((f) => (
              <button
                key={f.id}
                type="button"
                className={f.id === selected ? "selected" : ""}
                style={{
                  left: f.x + "%",
                  top: f.y + "%",
                  width: f.width + "%",
                  textAlign: f.align,
                  fontSize: Math.min(f.fontSize, 24),
                  fontWeight: f.bold ? 700 : 400,
                  lineHeight: f.lineHeight,
                  color: f.color,
                  fontFamily: design.fontFamily,
                }}
                onClick={() => setSelected(f.id)}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setSelected(f.id);
                  drag.current = {
                    id: f.id,
                    x: f.x,
                    y: f.y,
                    startX: e.clientX,
                    startY: e.clientY,
                  };
                }}
              >
                {f.key === "wording" ? design.body : f.key === "text" ? f.text : "{{" + f.key + "}}"}
              </button>
            ))}
            {!design.fields.length && (
              <span className="template-canvas-hint">
                {bgUrl
                  ? "Add fields over your design"
                  : "Flowing wording layout · add fields for a custom page layout"}
              </span>
            )}
          </div>
          {!!design.fields.length && (
            <label>
              Selected field
              <select
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                <option value="">Choose field</option>
                {design.fields.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {field && (
            <div className="template-form-grid">
              {(["x", "y", "width", "fontSize"] as const).map((k) => (
                <label key={k}>
                  {k === "fontSize"
                    ? "Font size (pt)"
                    : k === "width"
                      ? "Width (%)"
                      : k.toUpperCase() + " position (%)"}
                  <input
                    type="number"
                    step=".1"
                    value={field[k]}
                    onChange={(e) =>
                      move(field.id, { [k]: Number(e.target.value) })
                    }
                  />
                </label>
              ))}
              <label>Line spacing<input type="number" min="1" max="3" step=".05" value={field.lineHeight ?? 1.4} onChange={e=>move(field.id,{lineHeight:Number(e.target.value)})}/></label>
              <label>
                Text color
                <input type="color" value={field.color || "#17252b"} onChange={e => move(field.id, {color:e.target.value})} />
              </label>
              <label>
                Height (%) — optional
                <input type="number" min="1" max="100" value={field.height ?? ""} onChange={e => move(field.id, {height:e.target.value ? Number(e.target.value) : undefined})} />
              </label>
              <label>
                Alignment
                <select
                  value={field.align}
                  onChange={(e) =>
                    move(field.id, {
                      align: e.target.value as DesignField["align"],
                    })
                  }
                >
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              </label>
              <label>
                Weight
                <select
                  value={field.bold ? "bold" : "regular"}
                  onChange={(e) =>
                    move(field.id, { bold: e.target.value === "bold" })
                  }
                >
                  <option value="regular">Regular</option>
                  <option value="bold">Bold</option>
                </select>
              </label>
              {field.key === "text" && (
                <label className="template-span">
                  Text
                  <textarea
                    value={field.text}
                    onChange={(e) => move(field.id, { text: e.target.value })}
                  />
                </label>
              )}
              <button
                type="button"
                onClick={() => {
                  update({
                    fields: design.fields.filter((f) => f.id !== field.id),
                  });
                  setSelected("");
                }}
              >
                Remove field
              </button>
            </div>
          )}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save template"}
        </button>
      </form>
    </StudyDialog>
  );
}
function TemplateGenerator({
  template: t,
  campusId,
  options,
  onClose,
  onIssued,
}: {
  template: Template;
  campusId: string;
  options: Options;
  onClose: () => void;
  onIssued: () => void;
}) {
  const [campus, setCampus] = useState(campusId || t.campus_id || ""),
    [classId, setClass] = useState(""),
    [sectionId, setSection] = useState(""),
    [year, setYear] = useState(""),
    [q, setQ] = useState(""),
    [browse, setBrowse] = useState(false),
    [offset, setOffset] = useState(0);
  const [people, setPeople] = useState<
      Array<Choice & { number: string; status: string }>
    >([]),
    [more, setMore] = useState(false),
    [ids, setIds] = useState<string[]>([]),
    [date, setDate] = useState(new Date().toISOString().slice(0, 10)),
    [custom, setCustom] = useState<Record<string, string>>({}),
    [assessment, setAssessment] = useState(""),
    [assessments, setAssessments] = useState<
      Array<{ id: string; title: string; class: string }>
    >([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [issued, setIssued] = useState<string[]>([]),
    [previewUrl, setPreviewUrl] = useState("");
  const requestKey = useRef(crypto.randomUUID()),
    dialogs = useAppDialogs();
  useEffect(() => {
    requestKey.current = crypto.randomUUID();
    setIssued([]);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl("");
    }
  }, [campus, classId, sectionId, year, ids, date, custom, assessment]); // Invalidate output whenever selections change.
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );
  useEffect(() => {
    setPeople([]);
    setMore(false);
    if (!browse || !campus || t.config.audience === "general") return;
    const c = new AbortController();
    fetch(
      "/api/templates/generate?" +
        new URLSearchParams({
          templateId: t.id,
          campusId: campus,
          q,
          classId,
          sectionId,
          yearId: year,
          offset: String(offset),
        }),
      { signal: c.signal },
    )
      .then(responseJson)
      .then((d) => {
        setPeople(d.people);
        setMore(d.hasMore);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [
    campus,
    browse,
    q,
    classId,
    sectionId,
    year,
    offset,
    t.id,
    t.config.audience,
  ]);
  useEffect(() => {
    setAssessments([]);
    if (!campus || t.config.category !== "Results and progress") return;
    const c = new AbortController();
    fetch(
      "/api/templates/generate?" +
        new URLSearchParams({
          mode: "assessments",
          templateId: t.id,
          campusId: campus,
        }),
      { signal: c.signal },
    )
      .then(responseJson)
      .then((d) => setAssessments(d.assessments))
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [campus, t.id, t.config.category]);
  async function generate(preview: boolean, blank = false) {
    if (busy) return;
    setError("");
    if (!campus) {
      setError("Select a campus.");
      return;
    }
    if (
      !preview &&
      !(await dialogs.confirm(
        "Issue " +
          (t.config.audience === "general" ? 1 : ids.length) +
          " document(s) using “" +
          t.config.title +
          "”?",
        { title: "Issue documents", confirmLabel: "Issue" },
      ))
    )
      return;
    setBusy(true);
    try {
      const response = await fetch("/api/templates/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          templateId: t.id,
          revision: t.revision,
          campusId: campus,
          recipientIds: blank ? [] : ids,
          issueDate: date,
          custom,
          assessmentId: assessment,
          requestKey: requestKey.current,
          preview,
          blank,
        }),
      });
      if (preview && response.ok) {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setPreviewUrl(URL.createObjectURL(await response.blob()));
      } else {
        const result = await responseJson(response);
        setIssued(result.ids);
        onIssued();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <StudyDialog
      title={"Generate · " + t.config.title}
      onClose={onClose}
      busy={busy}
    >
      <div className="template-generator">
        <div className="template-form-grid">
          <label>
            Campus
            <select
              value={campus}
              onChange={(e) => {
                setCampus(e.target.value);
                setIds([]);
                setClass("");
                setSection("");
                setYear("");
                setAssessment("");
                setOffset(0);
              }}
              disabled={busy}
            >
              <option value="">Choose campus</option>
              {options.campuses
                .filter((c) => !t.campus_id || c.id === t.campus_id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Issue date
            <input
              type="date"
              value={date}
              disabled={busy}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          {t.config.audience === "student" && (
            <>
              <label>
                Academic year
                <select
                  value={year}
                  disabled={busy}
                  onChange={(e) => {
                    setYear(e.target.value);
                    setClass("");
                    setSection("");
                    setIds([]);
                    setOffset(0);
                  }}
                >
                  <option value="">All years</option>
                  {options.years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Class
                <select
                  value={classId}
                  disabled={busy}
                  onChange={(e) => {
                    setClass(e.target.value);
                    setSection("");
                    setIds([]);
                    setOffset(0);
                  }}
                >
                  <option value="">All classes</option>
                  {options.classes
                    .filter(
                      (c) =>
                        (!c.campus_id || c.campus_id === campus) &&
                        (!year ||
                          !c.academic_year_id ||
                          c.academic_year_id === year),
                    )
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Section
                <select
                  value={sectionId}
                  disabled={busy}
                  onChange={(e) => {
                    setSection(e.target.value);
                    setIds([]);
                    setOffset(0);
                  }}
                >
                  <option value="">All sections</option>
                  {options.sections
                    .filter(
                      (s) => s.campus_id === campus && s.class_id === classId,
                    )
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </label>
            </>
          )}
          {t.config.category === "Results and progress" && (
            <label>
              Published examination
              <select
                disabled={busy}
                value={assessment}
                onChange={(e) => setAssessment(e.target.value)}
              >
                <option value="">Choose examination</option>
                {assessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} · {a.class}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {t.config.audience !== "general" && (
          <>
            <label>
              Find {t.config.audience === "student" ? "students" : "employees"}
              <input
                type="search"
                value={q}
                disabled={busy}
                onFocus={() => setBrowse(true)}
                onClick={() => setBrowse(true)}
                onChange={(e) => {
                  setQ(e.target.value);
                  setBrowse(true);
                  setOffset(0);
                }}
                placeholder="Name or official number"
              />
            </label>
            {browse && (
              <>
                <div className="template-actions">
                  <button
                    disabled={busy}
                    onClick={() =>
                      setIds((old) =>
                        [
                          ...new Set([...old, ...people.map((p) => p.id)]),
                        ].slice(0, 50),
                      )
                    }
                  >
                    Select this page
                  </button>
                  <button disabled={busy} onClick={() => setIds([])}>
                    Clear selection
                  </button>
                  <span>{ids.length} selected · up to 50 per batch</span>
                </div>
                <div className="template-person-list">
                  {people.map((p) => (
                    <label key={p.id}>
                      <input
                        type="checkbox"
                        disabled={
                          busy || (ids.length >= 50 && !ids.includes(p.id))
                        }
                        checked={ids.includes(p.id)}
                        onChange={(e) =>
                          setIds((old) =>
                            e.target.checked
                              ? [...old, p.id]
                              : old.filter((id) => id !== p.id),
                          )
                        }
                      />
                      <span>
                        {p.name}
                        <small>
                          {p.number} · {p.status}
                        </small>
                      </span>
                    </label>
                  ))}
                  {!people.length && <p>No matching people.</p>}
                </div>
                {(offset > 0 || more) && (
                  <nav className="template-pages">
                    <button
                      disabled={busy || !offset}
                      onClick={() => setOffset(offset - 25)}
                    >
                      Previous
                    </button>
                    <button
                      disabled={busy || !more}
                      onClick={() => setOffset(offset + 25)}
                    >
                      Next
                    </button>
                  </nav>
                )}
              </>
            )}
          </>
        )}
        {!!t.config.editableFields?.length && <p>These optional edits apply only to this document. Profile records remain unchanged. Individual record overrides require one recipient. Session and conduct can be shared across a batch. Review the preview before issuance.</p>}
        <div className="template-form-grid">
          {[
            ...(t.config.audience === "general" ? ["name"] : []),
            ...(t.config.editableFields?.length ? t.config.editableFields : ["award", "reason", "remarks"]),
            ...t.config.customFields,
          ].map((k) => (
            <label key={k}>
              {documentFields.find(f => f[0] === k)?.[1] || k.replace(/^custom_/, "").replaceAll("_", " ")}
              <textarea
                rows={k === "remarks" ? 4 : 2}
                placeholder={t.config.editableFields?.includes(k) ? "Leave empty to use the recorded value" : k === "custom_roll_number" ? "Leave empty to use the recorded roll number" : ""}
                disabled={busy || (!!t.config.editableFields?.includes(k) && !["conduct", "year"].includes(k) && ids.length > 1)}
                value={custom[k] || ""}
                onChange={(e) =>
                  setCustom((old) => ({ ...old, [k]: e.target.value }))
                }
              />
            </label>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="template-actions">
          <button
            disabled={
              busy || (t.config.audience !== "general" && ids.length !== 1)
            }
            onClick={() => void generate(true)}
          >
            Preview selected recipient
          </button>
          <button disabled={busy} onClick={() => void generate(true, true)}>
            Preview / print blank
          </button>
          <button
            disabled={
              busy ||
              issued.length > 0 ||
              (t.config.audience !== "general" && !ids.length)
            }
            onClick={() => void generate(false)}
          >
            {busy ? "Preparing…" : "Issue documents"}
          </button>
        </div>
        {previewUrl && (
          <>
            <a href={previewUrl} target="_blank" rel="noreferrer">
              Open preview / print
            </a>
            <iframe
              className="template-preview"
              title="Document preview"
              src={previewUrl}
            />
          </>
        )}
        {!!issued.length && (
          <div role="status">
            <p>{issued.length} document(s) issued.</p>
            <a
              target="_blank"
              rel="noreferrer"
              href={
                "/api/templates/issued?" +
                new URLSearchParams(issued.map((id) => ["ids", id]))
              }
            >
              Print issued batch
            </a>
            <ul>
              {issued.map((id) => (
                <li key={id}>
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={"/api/templates/issued?id=" + id}
                  >
                    View / print issued copy
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </StudyDialog>
  );
}
