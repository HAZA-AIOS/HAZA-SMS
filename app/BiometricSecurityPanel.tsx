"use client";
import SearchFirstList from "./SearchFirstList";
import { useEffect, useState } from "react";
import "./biometric-security.css";
type Settings = {
  max_failed_attempts: number;
  lockout_minutes: number;
  challenge_ttl_seconds: number;
  template_retention_days: number;
  review_confidence_threshold: number;
};
type Device = {
  id: string;
  name: string;
  status: string;
  failed_attempts: number;
  locked_until: number | null;
  last_failure_at: number | null;
};
type Incident = {
  id: string;
  incident_type: string;
  severity: string;
  details: string;
  status: string;
  created_at: number;
  resolved_at: number | null;
  device_name: string | null;
};
type Data = {
  settings: Settings;
  devices: Device[];
  incidents: Incident[];
  retention: { expiredStaff: number; expiredStudents: number };
};
export default function BiometricSecurityPanel({
  campusId,
  canManageDevices = false,
}: {
  campusId: string;
  canManageDevices?: boolean;
}) {
  const [data, setData] = useState<Data | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  async function reload() {
    const response = await fetch(
        `/api/biometrics/security?campusId=${encodeURIComponent(campusId)}`,
        { cache: "no-store" },
      ),
      result = await response.json();
    if (response.ok) setData(result);
    else
      setMessage(result.error || "Unable to load biometric security controls.");
  }
  useEffect(() => {
    void reload();
  }, [campusId]);
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const response = await fetch("/api/biometrics/security", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          campusId,
          ...Object.fromEntries(new FormData(event.currentTarget)),
        }),
      }),
      result = await response.json();
    setMessage(result.error || result.message);
    if (response.ok) await reload();
    setBusy(false);
  }
  async function recover(
    type: "unlock_device" | "resolve_incident" | "purge_expired",
    id: string,
  ) {
    if (
      type === "purge_expired" &&
      !confirm(
        "Permanently erase expired encrypted face descriptors? Attendance history will remain.",
      )
    )
      return;
    setBusy(true);
    const response = await fetch("/api/biometrics/security", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, id }),
      }),
      result = await response.json();
    setMessage(result.error || result.message);
    if (response.ok) await reload();
    setBusy(false);
  }
  return (
    <section className="biometric-security-shell">
      {message && (
        <p className="attendance-message" role="status">
          {message}
        </p>
      )}
      <div className="biometric-security-summary">
        <article>
          <b>
            {data?.incidents.filter((item) => item.status === "open").length ||
              0}
          </b>
          <span>Open incidents</span>
        </article>
        <article>
          <b>
            {data?.devices.filter(
              (item) => item.locked_until && item.locked_until > Date.now(),
            ).length || 0}
          </b>
          <span>Locked devices</span>
        </article>
        <article>
          <b>
            {(data?.retention.expiredStaff || 0) +
              (data?.retention.expiredStudents || 0)}
          </b>
          <span>Expired templates</span>
        </article>
      </div>
      <form
        key={campusId}
        className="config-card biometric-action-card"
        onSubmit={save}
      >
        <h2>Campus security policy</h2>
        <p>
          Signed random challenges expire quickly and cannot be reused on
          another device.
        </p>
        <div className="biometric-field-grid">
          <label>
            Failures before lockout
            <input
              name="maxFailedAttempts"
              type="number"
              min="3"
              max="10"
              defaultValue={data?.settings.max_failed_attempts}
            />
          </label>
          <label>
            Lockout minutes
            <input
              name="lockoutMinutes"
              type="number"
              min="5"
              max="120"
              defaultValue={data?.settings.lockout_minutes}
            />
          </label>
          <label>
            Challenge validity (seconds)
            <input
              name="challengeTtlSeconds"
              type="number"
              min="30"
              max="120"
              defaultValue={data?.settings.challenge_ttl_seconds}
            />
          </label>
          <label>
            Template retention (days)
            <input
              name="templateRetentionDays"
              type="number"
              min="90"
              max="3650"
              defaultValue={data?.settings.template_retention_days}
            />
          </label>
          <label>
            Manual-review confidence
            <input
              name="reviewConfidenceThreshold"
              type="number"
              min="0.5"
              max="0.95"
              step="0.01"
              defaultValue={data?.settings.review_confidence_threshold}
            />
          </label>
        </div>
        <button className="primary" disabled={busy}>
          Save security policy
        </button>
      </form>
      <div className="biometric-management-grid">
        <SearchFirstList label="records"><div className="config-card biometric-register">
          <h2>Device protection</h2>
          {data?.devices.map((device) => (
            <article key={device.id}>
              <div>
                <strong>{device.name}</strong>
                <small>
                  {device.locked_until && device.locked_until > Date.now()
                    ? `Locked until ${new Date(device.locked_until).toLocaleString()}`
                    : `${device.failed_attempts} failed attempts`}
                </small>
              </div>
              {canManageDevices && Boolean(device.failed_attempts || device.locked_until) && (
                <button
                  disabled={busy}
                  onClick={() => void recover("unlock_device", device.id)}
                >
                  Clear lockout
                </button>
              )}
            </article>
          ))}
        </div></SearchFirstList>
        <SearchFirstList label="records"><div className="config-card biometric-register">
          <h2>Security incidents</h2>
          {data?.incidents.length ? (
            data.incidents.map((incident) => (
              <article key={incident.id}>
                <span className={incident.severity}>
                  {incident.severity === "high" ? "!" : "i"}
                </span>
                <div>
                  <strong>{incident.incident_type.replaceAll("_", " ")}</strong>
                  <small>
                    {incident.device_name || "Unknown device"} ·{" "}
                    {incident.details} ·{" "}
                    {new Date(incident.created_at).toLocaleString()}
                  </small>
                </div>
                {incident.status === "open" ? (
                  <button
                    disabled={busy}
                    onClick={() =>
                      void recover("resolve_incident", incident.id)
                    }
                  >
                    Resolve
                  </button>
                ) : (
                  <b>Resolved</b>
                )}
              </article>
            ))
          ) : (
            <p className="empty-state">No security incidents recorded.</p>
          )}
        </div></SearchFirstList>
      </div>
      <div className="config-card biometric-retention">
        <div>
          <h2>Retention enforcement</h2>
          <p>
            {data?.retention.expiredStaff || 0} staff and{" "}
            {data?.retention.expiredStudents || 0} student templates exceed the
            policy.
          </p>
        </div>
        <button
          className="danger"
          disabled={
            busy ||
            !(
              (data?.retention.expiredStaff || 0) +
              (data?.retention.expiredStudents || 0)
            )
          }
          onClick={() => void recover("purge_expired", campusId)}
        >
          Purge expired descriptors
        </button>
      </div>
      <p className="biometric-security-caution">
        Browser-based randomized head turns reduce simple photo replay attacks,
        but they are not certified presentation-attack detection. High-security
        installations should use depth/IR hardware or a certified liveness
        provider.
      </p>
    </section>
  );
}
