"use client";
import SearchFirstList from "./SearchFirstList";
import { useEffect, useRef, useState } from "react";
import { loadFaceApi } from "../lib/face-model-loader";
import { requestBiometricCamera, biometricCameraError } from "../lib/biometric-camera";
import "./student-biometrics.css";

type Student = {
  campus_name: string;
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string | null;
  class_name: string;
  section_name: string | null;
  guardian_id: string | null;
  guardian_name: string | null;
};
type Template = {
  id: string;
  student_id: string;
  student_name: string;
  guardian_name: string;
  status: string;
  consent_recorded_at: number;
};
type Event = {
  id: string;
  outcome: string;
  attendance_status: string | null;
  confidence: number | null;
  reason: string | null;
  created_at: number;
  student_name: string | null;
  device_name: string | null;
  class_name: string | null;
  section_name: string | null;
};
type Data = {
  collective?: boolean;
  students: Student[];
  templates: Template[];
  events: Event[];
  device: { name: string; status: string } | null;
  kiosk: { id: string; name: string; campus: string; status: string } | null;
  campus: { id: string; name: string };
  canManageDevice: boolean;
  settings: { shift_start: string; late_grace_minutes: number };
  modelReady: boolean;
};
type Sample = { descriptor: number[]; centerX: number };
const average = (samples: Sample[]) =>
  samples[0].descriptor.map(
    (_, i) =>
      samples.reduce((sum, sample) => sum + sample.descriptor[i], 0) /
      samples.length,
  );
const descriptorDistance = (a: number[], b: number[]) =>
  Math.sqrt(a.reduce((sum, value, i) => sum + (value - b[i]) ** 2, 0));

export default function StudentBiometricsPanel({
  campusId,
}: {
  campusId: string;
}) {
  const video = useRef<HTMLVideoElement>(null),
    stream = useRef<MediaStream | null>(null),
    faceApi = useRef<typeof import("@vladmandic/face-api") | null>(null);
  const [data, setData] = useState<Data | null>(null),
    [view, setView] = useState<"scan" | "enroll" | "register" | "device">("scan"),
    [message, setMessage] = useState(""),
    [modelStatus, setModelStatus] = useState("Camera is off"),
    [busy, setBusy] = useState(false),
    [studentId, setStudentId] = useState(""),
    [consent, setConsent] = useState(false),
    [samples, setSamples] = useState<Sample[]>([]),
    [scanSamples, setScanSamples] = useState<Sample[]>([]),
    [challenge, setChallenge] = useState<{
      token: string;
      action: "turn_left" | "turn_right";
    } | null>(null),
    [confirmReplace, setConfirmReplace] = useState(false);
  const currentData = data?.campus.id === campusId ? data : null;
  async function reload() {
    const response = await fetch(
        `/api/biometrics/students?campusId=${encodeURIComponent(campusId)}`,
        { cache: "no-store" },
      ),
      result = await response.json();
    if (response.ok) setData(result);
    else setMessage(result.error || "Unable to load student biometrics.");
  }
  useEffect(() => {
    setData(null);
    setConfirmReplace(false);
    setChallenge(null);
    setStudentId("");
    setConsent(false);
    setSamples([]);
    setScanSamples([]);
    void reload();
    return () => stream.current?.getTracks().forEach((track) => track.stop());
  }, [campusId]);
  async function startCamera() {
    setBusy(true);
    setMessage("");
    try {
      stream.current?.getTracks().forEach((track) => track.stop());
      setModelStatus("Requesting camera permission…");
      stream.current = await requestBiometricCamera();
      if (!video.current) throw new Error("Camera preview is unavailable. Reopen the scan or enrollment tab and try again.");
      video.current.srcObject = stream.current;
      video.current.muted = true;
      video.current.playsInline = true;
      await video.current.play();
      setModelStatus("Camera connected — loading private on-device face model…");
      const api = await loadFaceApi();
      await Promise.all([
        api.nets.tinyFaceDetector.loadFromUri("/face-models"),
        api.nets.faceLandmark68TinyNet.loadFromUri("/face-models"),
        api.nets.faceRecognitionNet.loadFromUri("/face-models"),
      ]);
      faceApi.current = api;
      setModelStatus("Camera ready — processing stays on this device");
    } catch (error) {
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      if (video.current) video.current.srcObject = null;
      faceApi.current = null;
      setModelStatus("Camera unavailable");
      setMessage(biometricCameraError(error));
    } finally {
      setBusy(false);
    }
  }
  async function capture() {
    if (!faceApi.current || !video.current) {
      setMessage("Start the camera before capturing a face.");
      return null;
    }
    if (video.current.readyState < 2 || !video.current.videoWidth) {
      setMessage("The camera is still starting. Wait a moment and try again.");
      return null;
    }
    setMessage("Detecting face… keep the face centered and still.");
    try {
      const api = faceApi.current;
      let result = await api
        .detectSingleFace(
          video.current,
          new api.TinyFaceDetectorOptions({
            inputSize: 416,
            scoreThreshold: 0.35,
          }),
        )
        .withFaceLandmarks(true)
        .withFaceDescriptor();
      if (!result)
        result = await api
          .detectSingleFace(
            video.current,
            new api.TinyFaceDetectorOptions({
              inputSize: 512,
              scoreThreshold: 0.25,
            }),
          )
          .withFaceLandmarks(true)
          .withFaceDescriptor();
      if (!result) {
        setMessage(
          "No face was detected. Face the camera directly, add front lighting and move slightly closer.",
        );
        return null;
      }
      return {
        descriptor: Array.from(result.descriptor),
        centerX: result.detection.box.x + result.detection.box.width / 2,
      };
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `Face capture failed: ${error.message}`
          : "Face capture failed. Restart the camera and try again.",
      );
      return null;
    }
  }
  async function captureEnrollment() {
    setBusy(true);
    try {
      const sample = await capture();
      if (sample) {
        setSamples((current) => [...current, sample].slice(0, 3));
        setMessage(
          samples.length < 2
            ? `Sample ${samples.length + 1} captured. Turn slightly for the next sample.`
            : "Three samples captured. Confirm consent and save.",
        );
      }
    } finally {
      setBusy(false);
    }
  }
  const selected = data?.students.find((student) => student.id === studentId);
  async function enroll() {
    if (!selected?.guardian_id || !consent || samples.length !== 3)
      return setMessage(
        "Select a student with a primary/legal guardian, confirm consent and capture three samples.",
      );
    setBusy(true);
    const response = await fetch("/api/biometrics/students", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "enroll",
          campusId,
          studentId,
          guardianId: selected.guardian_id,
          guardianConsent: true,
          descriptor: average(samples),
        }),
      }),
      result = await response.json();
    setMessage(result.error || result.message);
    if (response.ok) {
      setSamples([]);
      setConsent(false);
      setStudentId("");
      await reload();
    }
    setBusy(false);
  }
  async function scan() {
    setBusy(true);
    const sample = await capture();
    if (!sample) {
      setBusy(false);
      return;
    }
    if (!scanSamples.length) {
      const challengeResponse = await fetch("/api/biometrics/students", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "issue_challenge", campusId }),
        }),
        issued = await challengeResponse.json();
      if (!challengeResponse.ok) {
        setMessage(issued.error || "Unable to issue liveness challenge.");
        setBusy(false);
        return;
      }
      setScanSamples([sample]);
      setChallenge({ token: issued.token, action: issued.challenge });
      setMessage(
        issued.challenge === "turn_left"
          ? "Random challenge: turn your head LEFT, then scan again."
          : "Random challenge: turn your head RIGHT, then scan again.",
      );
      setBusy(false);
      return;
    }
    const first = scanSamples[0],
      delta = sample.centerX - first.centerX,
      moved =
        challenge?.action === "turn_left"
          ? delta <= -8
          : challenge?.action === "turn_right"
            ? delta >= 8
            : false,
      samePerson =
        descriptorDistance(first.descriptor, sample.descriptor) < 0.55;
    if (!moved || !samePerson) {
      setScanSamples([]);
      setChallenge(null);
      setMessage(
        "Liveness challenge failed. Keep the same student in view and make a clear head movement.",
      );
      setBusy(false);
      return;
    }
    const response = await fetch("/api/biometrics/students", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "scan",
          campusId,
          descriptor: average([first, sample]),
          livenessPassed: true,
          challengeToken: challenge?.token,
          challengeResult: challenge?.action,
        }),
      }),
      result = await response.json();
    setMessage(result.error || result.message);
    setScanSamples([]);
    setChallenge(null);
    if (response.ok) await reload();
    setBusy(false);
  }
  async function changeStatus(template: Template) {
    setBusy(true);
    const response = await fetch("/api/biometrics/students", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: template.id,
          status: template.status === "active" ? "revoked" : "active",
        }),
      }),
      result = await response.json();
    setMessage(result.error || result.message);
    if (response.ok) await reload();
    setBusy(false);
  }
  async function configureDevice(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentData?.canManageDevice || (currentData.kiosk && !confirmReplace)) return;
    const name = String(new FormData(event.currentTarget).get("deviceName") || "");
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/biometrics/students", {
        method:"POST", headers:{"content-type":"application/json"},
        body:JSON.stringify({action:"configure_student_device",campusId,name,expectedDeviceId:currentData.kiosk?.id || ""}),
      });
      const result = await response.json();
      setMessage(result.error || result.message);
      setConfirmReplace(false);
      if (response.ok || response.status === 409) await reload();
    } catch {
      setMessage("Setup could not be confirmed. Reload to check the active school device before trying again.");
    } finally {
      setBusy(false);
    }
  }
  if (!currentData && !campusId) return <p role="status">{message || "Loading student attendance…"}</p>;
  if (currentData?.collective) return <section className="student-biometric-shell">
    <h2>Student face attendance</h2>
    <SearchFirstList label="students" live><section className="config-card biometric-register">
      {currentData.students.map(student=><article key={student.id}><strong>{student.first_name} {student.last_name}</strong><small>{student.admission_number} · {student.campus_name} · {student.class_name}</small></article>)}
    </section></SearchFirstList>
    <SearchFirstList label="student scans" live><section className="config-card biometric-register"><h3>Recent student scans</h3>
      {currentData.events.map(event=><article key={event.id}><strong>{event.student_name || "Unidentified"} · {event.outcome}</strong><small>{event.device_name} · {new Date(event.created_at).toLocaleString()}</small></article>)}
    </section></SearchFirstList>
  </section>;
  return (
    <section className="student-biometric-shell">
      <div className="student-biometric-heading">
        <div>
          <h2>Student Face Attendance</h2>
          <p>
            Guardian-consented enrollment with class and section-aware
            attendance.
          </p>
        </div>
        <span
          className={currentData?.device?.status === "active" ? "ready" : "warning"}
        >
          {currentData?.device?.status === "active"
            ? `Active device: ${currentData.device.name}`
            : "This browser is not the active student device"}
        </span>
      </div>
      <nav
        className="student-biometric-tabs"
        aria-label="Student biometric controls"
      >
        {[
          ["scan", "Student scan"],
          ["enroll", "Guardian consent & enrollment"],
          ["register", "Templates & exceptions"],
          ...(currentData?.canManageDevice ? [["device", "Student device setup"]] : []),
        ].map(([key, label]) => (
          <button
            key={key}
            className={view === key ? "active" : ""}
            onClick={() => setView(key as typeof view)}
          >
            {label}
          </button>
        ))}
      </nav>
      {message && (
        <p className="attendance-message" role="status">
          {message}
        </p>
      )}
      {view === "device" && currentData?.canManageDevice && (
        <form className="config-card biometric-action-card student-device-setup" onSubmit={configureDevice}>
          <h2>School student attendance device</h2>
          <p>Only one camera browser can mark student face attendance for this school. Open this page on the phone, tablet, or computer you want to use. Scans are recorded only for the assigned campus.</p>
          <p>{currentData.kiosk
            ? `Active assignment: ${currentData.kiosk.name} · ${currentData.kiosk.campus}`
            : "No student attendance device has been configured."}</p>
          {currentData.device?.status === "active" ? <p>This browser is already active.</p> : <>
            <p>New assignment: {currentData.campus.name}</p>
            <label>Device name<input name="deviceName" maxLength={80} required placeholder="e.g. Front gate iPad" /></label>
            {currentData.kiosk && <label className="student-device-confirm"><input type="checkbox" checked={confirmReplace} onChange={e=>setConfirmReplace(e.target.checked)} /> Turn off the previous student attendance device when I register this browser.</label>}
            <button className="primary" disabled={busy || (!!currentData.kiosk && !confirmReplace)}>{currentData.kiosk ? "Replace with this browser" : "Register this browser"}</button>
          </>}
          <small>Keep using this browser profile. Clearing its site data requires re-registering. This setup does not change staff attendance devices or past records.</small>
        </form>
      )}
      {(view === "scan" || view === "enroll") && (
        <div className="biometric-camera-layout">
          <div className="config-card biometric-camera">
            <video
              ref={video}
              autoPlay
              muted
              playsInline
              aria-label="Live student camera preview"
            />
            <div className="biometric-face-guide" aria-hidden="true" />
            <p>{modelStatus}</p>
            <button
              className="primary"
              disabled={busy || (view === "scan" && currentData?.device?.status !== "active")}
              onClick={() => void startCamera()}
            >
              Start camera
            </button>
          </div>
          {view === "scan" ? (
            <div className="config-card biometric-action-card">
              <h2>Mark student attendance</h2>
              <p>
                Scans create a draft attendance record for teacher review. Late
                status begins after {data?.settings.shift_start} plus{" "}
                {data?.settings.late_grace_minutes || 0} minutes.
              </p>
              <button
                className="primary"
                disabled={
                  busy || currentData?.device?.status !== "active" || !currentData?.modelReady
                }
                onClick={() => void scan()}
              >
                {busy
                  ? "Processing…"
                  : scanSamples.length
                    ? "Complete live scan"
                    : "Begin live scan"}
              </button>
              <small>
                Duplicate daily scans are blocked. Manual attendance remains
                available.
              </small>
            </div>
          ) : (
            <div className="config-card biometric-action-card">
              <h2>Enroll student</h2>
              <label>
                Student
                <select
                  value={studentId}
                  onChange={(event) => {
                    setStudentId(event.target.value);
                    setConsent(false);
                    setSamples([]);
                  }}
                >
                  <option value="">Select current student</option>
                  {data?.students.map((student) => (
                    <option key={student.id} value={student.id}>
                      {student.first_name} {student.last_name} ·{" "}
                      {student.class_name}
                      {student.section_name ? ` / ${student.section_name}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              {selected && (
                <p className="guardian-consent-note">
                  Guardian on record:{" "}
                  <strong>{selected.guardian_name || "Missing"}</strong>
                </p>
              )}
              <label className="biometric-consent">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={!selected?.guardian_id}
                  onChange={(event) => setConsent(event.target.checked)}
                />{" "}
                The named legal/primary guardian has provided informed consent.
              </label>
              <div className="biometric-samples">
                {[0, 1, 2].map((index) => (
                  <span key={index} className={samples[index] ? "done" : ""}>
                    {samples[index] ? "✓" : index + 1}
                  </span>
                ))}
              </div>
              <button
                disabled={busy || !studentId || samples.length === 3}
                onClick={() => void captureEnrollment()}
              >
                Capture sample {Math.min(3, samples.length + 1)}
              </button>
              <button
                className="primary"
                disabled={
                  busy ||
                  samples.length !== 3 ||
                  !consent ||
                  !selected?.guardian_id
                }
                onClick={() => void enroll()}
              >
                Save encrypted student template
              </button>
            </div>
          )}
        </div>
      )}
      {view === "register" && (
        <div className="biometric-management-grid">
          <SearchFirstList label="records"><div className="config-card biometric-register">
            <h2>Student templates</h2>
            {data?.templates.length ? (
              data.templates.map((template) => (
                <article key={template.id}>
                  <div>
                    <strong>{template.student_name}</strong>
                    <small>
                      {template.status} · guardian {template.guardian_name} ·{" "}
                      {new Date(
                        template.consent_recorded_at,
                      ).toLocaleDateString()}
                    </small>
                  </div>
                  <button
                    disabled={busy}
                    onClick={() => void changeStatus(template)}
                  >
                    {template.status === "active" ? "Revoke" : "Restore"}
                  </button>
                </article>
              ))
            ) : (
              <p className="empty-state">
                No students enrolled for this campus.
              </p>
            )}
          </div></SearchFirstList>
          <SearchFirstList label="records"><div className="config-card biometric-register">
            <h2>Recent student scan exceptions</h2>
            {data?.events.length ? (
              data.events.map((event) => (
                <article key={event.id}>
                  <span className={event.outcome}>
                    {event.outcome === "matched" ? "✓" : "!"}
                  </span>
                  <div>
                    <strong>
                      {event.student_name || "Unrecognized student"}
                    </strong>
                    <small>
                      {event.class_name || "No class"}
                      {event.section_name
                        ? ` / ${event.section_name}`
                        : ""} · {event.attendance_status || event.reason} ·{" "}
                      {new Date(event.created_at).toLocaleString()}
                    </small>
                  </div>
                  <b>
                    {event.confidence == null
                      ? "—"
                      : `${Math.round(event.confidence * 100)}%`}
                  </b>
                </article>
              ))
            ) : (
              <p className="empty-state">No student scans recorded.</p>
            )}
          </div></SearchFirstList>
        </div>
      )}
    </section>
  );
}
