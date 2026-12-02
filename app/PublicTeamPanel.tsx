"use client";
import SearchFirstList from "./SearchFirstList";
import { FormEvent, useState } from "react";
import type { PublicContentData, PublicTeamMember } from "./PublicContentPanel";
import { cn, moduleSurface } from "./ui/TailwindPrimitives";
const groups = [
  "Management Team",
  "Administration Team",
  "Teaching Team",
  "Technical Team",
];
export default function PublicTeamPanel({
  data: initial,
  embedded = false,
}: {
  data: PublicContentData;
  embedded?: boolean;
}) {
  const [data, setData] = useState(initial),
    [editing, setEditing] = useState<PublicTeamMember | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const reload = async () => {
    const r = await fetch("/api/public-content", { cache: "no-store" }),
      j = await r.json();
    if (!r.ok) throw Error(j.error);
    setData(j);
  };
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    const form = e.currentTarget;
    try {
      const formData = new FormData(form);
      const photo = formData.get("profilePhoto");
      formData.delete("profilePhoto");
      const staffId = String(formData.get("staffId") || "");
      const body = {
        ...Object.fromEntries(formData),
        id: editing?.id,
      };
      const r = await fetch("/api/public-content/team", {
          method: editing ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
        j = await r.json();
      if (!r.ok) throw Error(j.error);
      if (photo instanceof File && photo.size > 0) {
        const upload = new FormData();
        upload.set("staffId", staffId);
        upload.set("file", photo);
        const photoResponse = await fetch("/api/public-content/team/photo", {
          method: "POST",
          body: upload,
        });
        const photoResult = await photoResponse.json();
        if (!photoResponse.ok)
          throw Error(
            `${j.message} However, the profile picture could not be uploaded: ${photoResult.error}`,
          );
        setMessage(`${j.message} Profile picture updated.`);
      } else setMessage(j.message);
      setEditing(null);
      form.reset();
      await reload();
    } catch (x) {
      setMessage(x instanceof Error ? x.message : "Unable to save.");
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string) => {
    if (
      !window.confirm("Remove this staff member from the public landing page?")
    )
      return;
    setBusy(true);
    const r = await fetch(
        `/api/public-content/team?id=${encodeURIComponent(id)}`,
        { method: "DELETE" },
      ),
      j = await r.json();
    if (!r.ok) setMessage(j.error);
    else {
      setMessage(j.message);
      await reload();
    }
    setBusy(false);
  };
  return (
    <div
      className={
        embedded
          ? "public-team-embedded"
          : cn(
              "foundation-page public-content-page dashboard-module-page",
              moduleSurface,
            )
      }
    >
      {!embedded && (
        <header className="module-hero">
          <div>
            <span>PUBLIC WEBSITE</span>
            <h1>Public team management</h1>
            <p>
              Control which staff appear on the landing page for Main Campus
              and Hadi Campus without editing code.
            </p>
          </div>
        </header>
      )}
      {message && (
        <p className="form-message" role="status">
          {message}
        </p>
      )}
      <div className="public-content-layout">
        <form
          key={editing?.id || "new"}
          className="config-card public-content-form"
          onSubmit={save}
        >
          <div className="card-title">
            <h2>
              {editing ? "Edit public profile" : "Add staff to public team"}
            </h2>
            <p>
              Name and campus come from the selected staff profile. Uploading a
              picture here also updates that staff member&apos;s dashboard photo.
            </p>
          </div>
          <div className="public-content-form-fields">
            <label className="wide">
              Staff member
              <select
                name="staffId"
                defaultValue={editing?.staff_id || ""}
                required
              >
                <option value="">Select active staff</option>
                {data.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.designation} · {s.campus_name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Public section
              <select
                name="groupName"
                defaultValue={editing?.group_name || "Teaching Team"}
              >
                {groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </label>
            <label>
              Display order
              <input
                name="displayOrder"
                type="number"
                min="0"
                max="999"
                defaultValue={editing?.display_order || 0}
              />
            </label>
            <label className="wide">
              Public role
              <input
                name="publicRole"
                maxLength={120}
                defaultValue={editing?.public_role || ""}
                placeholder="e.g. Primary Teacher"
                required
              />
            </label>
            <label className="wide">
              Biography
              <textarea
                name="biography"
                maxLength={1000}
                rows={5}
                defaultValue={editing?.biography || ""}
                required
              />
            </label>
            <label>
              Status
              <select
                name="status"
                defaultValue={editing?.status || "published"}
              >
                <option value="published">Published</option>
                <option value="hidden">Hidden</option>
              </select>
            </label>
            <label>
              Profile picture
              <input
                name="profilePhoto"
                type="file"
                accept="image/png,image/jpeg"
              />
              <small>
                PNG or JPEG, up to 10 MB. Leave empty to keep the current
                picture.
              </small>
            </label>
            <input
              type="hidden"
              name="imagePath"
              value={editing?.image_path || ""}
            />
          </div>
          <div className="public-content-form-actions">
            <button className="primary" disabled={busy}>
              {busy
                ? "Saving…"
                : editing
                  ? "Save changes"
                  : "Add to public page"}
            </button>
            {editing && (
              <button type="button" onClick={() => setEditing(null)}>
                Cancel
              </button>
            )}
          </div>
        </form>
        <section className="config-card public-content-feed">
          <div className="card-title">
            <h2>Landing-page staff</h2>
            <p>
              {data.teamMembers.length} managed public profile
              {data.teamMembers.length === 1 ? "" : "s"}.
            </p>
          </div>
          <SearchFirstList label="records"><div className="public-content-list">
            {data.teamMembers.length ? (
              data.teamMembers.map((member) => (
                <article key={member.id}>
                  <span className="public-team-photo">
                    {member.photo_asset_id ? (
                      <img
                        src={`/api/assets/${member.photo_asset_id}?preview=1`}
                        alt=""
                      />
                    ) : (
                      "👤"
                    )}
                  </span>
                  <div>
                    <strong>{member.staff_name}</strong>
                    <small>
                      {member.public_role} · {member.campus_name} ·{" "}
                      {member.group_name} · order {member.display_order}
                    </small>
                    <p>{member.biography}</p>
                    <em className={`fee-record-status ${member.status}`}>
                      {member.status}
                    </em>
                  </div>
                  <div className="public-content-item-actions">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setEditing(member)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="danger"
                      disabled={busy}
                      onClick={() => void remove(member.id)}
                    >
                      Remove
                    </button>
                  </div>
                </article>
              ))
            ) : (
              <p className="empty-state">
                No managed profiles yet. Until the first profile is added, the
                existing public team remains visible. Every published profile
                you add here will appear on the landing page.
              </p>
            )}
          </div></SearchFirstList>
        </section>
      </div>
    </div>
  );
}
