"use client";
import {useAppDialogs} from "./AppDialogs";
import { useCallback, useEffect, useState } from "react";

type CleanupData = {
  counts: Record<string, number>;
  backup: { id: string; created_at: number; status: string } | null;
  backupReady: boolean;
};
const labels: Record<string, string> = {
  students: "Students",
  guardians: "Guardians",
  staff: "Staff",
  admissions: "Admissions",
  invoices: "Fee invoices",
  payments: "Payments",
  student_attendance: "Student attendance",
  staff_attendance: "Staff attendance",
  assignments: "Assignments",
  lms_assessments:"LMS assessments", submissions:"Submissions", portfolios:"Portfolios", certificates:"Certificates", device_invites:"Device invites",
  biometric_templates: "Biometric templates",
  files: "Uploaded files",
  memberships: "Linked login accounts",
  campuses: "Campuses preserved",
  classes: "Classes preserved",
  sections: "Sections preserved",
};

export default function DataCleanupPanel({
  schoolName,
}: {
  schoolName: string;
}) {
  const dialogs = useAppDialogs();
  const [data, setData] = useState<CleanupData | null>(null),
    [confirmation, setConfirmation] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const load = useCallback(async () => {
    const response = await fetch("/api/security/people-cleanup", {
        cache: "no-store",
      }),
      result = await response.json();
    if (response.ok) setData(result);
    else setMessage(result.error ?? "Cleanup preview is unavailable.");
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function execute() {
    if (
      !await dialogs.confirm(
        "Permanently delete all students, guardians, staff, admissions and their related fee, attendance, payroll and personal LMS records? Unrelated records and configuration will stay.",
      )
    )
      return;
    setBusy(true);
    setMessage("");
    try {
    const response = await fetch("/api/security/people-cleanup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmation }),
      }),
      result = await response.json().catch(() => ({}));
    setMessage(result.error ?? (response.ok ? result.message ?? "Cleanup completed." : "Cleanup failed. No success was confirmed. Please retry or contact the administrator."));
    if (response.ok) {
      setConfirmation("");
      await load();
    }
    } catch {
      setMessage("The connection was interrupted. Refresh the preview to check the current counts before retrying.");
    } finally { setBusy(false); }
  }
  const phrase = `DELETE PEOPLE ${schoolName}`;
  return (
    <section className="security-card data-cleanup-card">
      <div className="card-title">
        <h2>Student and staff data cleanup</h2>
        <p>
          Remove students, guardians, staff, admissions and their linked records. Preserve unrelated records and school configuration.
        </p>
      </div>
      <div className="cleanup-preserved">
        <strong>Preserved</strong>
        <p>
          School and subscription · Super Administrator access · roles and
          permissions · campuses · academic years and terms · grade levels ·
          subjects · classes · sections · school branding and configuration · integration connections and templates · reusable learning content · fee structures · accounts · expenses
        </p>
      </div>
      <div className="cleanup-counts">
        {data ? (
          Object.entries(data.counts).map(([key, value]) => (
            <article
              key={key}
              className={
                key.includes("campuses") ||
                key.includes("classes") ||
                key.includes("sections")
                  ? "preserved"
                  : "remove"
              }
            >
              <b>{value}</b>
              <span>{labels[key] ?? key.replaceAll("_", " ")}</span>
            </article>
          ))
        ) : (
          <p>Loading exact record counts…</p>
        )}
      </div>
      <div
        className={
          data?.backupReady ? "cleanup-backup ready" : "cleanup-backup blocked"
        }
      >
        <b>
          {data?.backupReady
            ? "✓ Recovery snapshot ready"
            : "! Recent recovery snapshot required"}
        </b>
        <span>
          {data?.backup
            ? new Date(data.backup.created_at).toLocaleString()
            : "Create a backup from Backup & recovery before cleaning data."}
        </span>
      </div>
      <label>
        Type <code>{phrase}</code> to confirm
        <input
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          autoComplete="off"
        />
      </label>
      <button
        className="danger"
        disabled={busy || !data?.backupReady || confirmation !== phrase}
        onClick={() => void execute()}
      >
        {busy
          ? "Cleaning and verifying…"
          : "Permanently delete people and related records"}
      </button>
      {message ? (
        <p className="access-message" role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
}
