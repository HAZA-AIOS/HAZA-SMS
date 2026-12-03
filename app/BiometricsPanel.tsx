"use client";
import SearchFirstList from "./SearchFirstList";

import { useEffect, useRef, useState } from "react";
import GeofenceSettings from "./GeofenceSettings";
import {currentAttendanceLocation} from "../lib/device-location";
import type {Geofence} from "../lib/attendance-geofence";
import QRCode from "qrcode";
import { loadFaceApi } from "../lib/face-model-loader";
import { requestBiometricCamera, biometricCameraError } from "../lib/biometric-camera";
import { cn, moduleSurface } from "./ui/TailwindPrimitives";
import StudentBiometricsPanel from "./StudentBiometricsPanel";
import BiometricSecurityPanel from "./BiometricSecurityPanel";
import "./biometrics.css";

type Staff = {
  campus_id: string;
  id: string;
  employee_number: string;
  first_name: string;
  last_name: string | null;
  designation: string;
};
type Template = {
  id: string;
  staff_id: string;
  staff_name: string;
  status: string;
  sample_count: number;
  model_version: string;
  consent_recorded_at: number;
};
type Device = {
  campus_id: string;
  id: string;
  current_browser: number;
  name: string;
  status: string;
  last_seen_at: number | null;
};
type Event = {
  id: string;
  outcome: string;
  attendance_action: string | null;
  confidence: number | null;
  liveness_passed: number;
  reason: string | null;
  created_at: number;
  staff_name: string | null;
  device_name: string | null;
  campus_name: string;
};
type Shift = {
  id: string;
  staff_id: string;
  staff_name: string;
  shift_start: string;
  shift_end: string;
  status: string;
};
type Report = {
  campus_id: string;
  campus_name: string;
  enrolled_staff: number;
  active_devices: number;
  matches_today: number;
  failed_today: number;
};
type Settings = {
  shift_start: string;
  shift_end: string;
  late_grace_minutes: number;
  early_grace_minutes: number;
  duplicate_window_seconds: number;
  match_threshold: number;
};
type Data = {
  collective?: boolean;
  canViewAll?: boolean;
  campus: { id: string; name: string };
  campuses: Array<{ id: string; name: string; is_main: number }>;
  staff: Staff[];
  templates: Template[];
  devices: Device[];
  events: Event[];
  shifts: Shift[];
  reports: Report[];
  settings: Settings;
  geofence?: Geofence;
  personal?: boolean;
  modelReady: boolean;
  canManage: boolean;
  canManageDevices?: boolean;
};
type Sample = { descriptor: number[]; centerX: number };

const average = (samples: Sample[]) =>
  samples[0].descriptor.map(
    (_, index) =>
      samples.reduce((sum, sample) => sum + sample.descriptor[index], 0) /
      samples.length,
  );
const descriptorDistance = (a: number[], b: number[]) =>
  Math.sqrt(a.reduce((sum, value, index) => sum + (value - b[index]) ** 2, 0));

export default function BiometricsPanel() {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const faceApi = useRef<typeof import("@vladmandic/face-api") | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<
    | "scan"
    | "enroll"
    | "students"
    | "devices"
    | "settings"
    | "security"
    | "audit"
  >("scan");
  const [modelStatus, setModelStatus] = useState("Camera is off");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [staffId, setStaffId] = useState("");
  const [consent, setConsent] = useState(false);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [scanSamples, setScanSamples] = useState<Sample[]>([]);
  const [challenge, setChallenge] = useState<{
    token: string;
    action: "turn_left" | "turn_right";
  } | null>(null);
  const [enrollmentQr, setEnrollmentQr] = useState<{image:string;url:string;expiresAt:number}|null>(null);
  const [deviceIdentifier, setDeviceIdentifier] = useState("");
  const [campusId, setCampusId] = useState("");

  const reloadVersion = useRef(0);
  async function reload(selectedCampus = campusId, identifier = deviceIdentifier) {
    const version=++reloadVersion.current;
    const query = selectedCampus
      ? `?campusId=${encodeURIComponent(selectedCampus)}`
      : "";
    const response = await fetch(`/api/biometrics${query}`, {
      cache: "no-store",
      headers: { "x-biometric-device": identifier },
    });
    const result = await response.json();
    if(version!==reloadVersion.current)return;
    if (response.ok) {
      setData(result);
      if(result.collective)setTab(current=>["students","devices","enroll","audit"].includes(current)?current:"audit");
      setCampusId(result.campus.id);
    } else setMessage(result.error || "Unable to load biometric pilot.");
  }

  useEffect(() => {
    const existing =
      localStorage.getItem("haza-biometric-device") || crypto.randomUUID();
    localStorage.setItem("haza-biometric-device", existing);
    setDeviceIdentifier(existing);
    void reload("", existing);
    return () => stream.current?.getTracks().forEach((track) => track.stop());
  }, []);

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

  async function capture(): Promise<Sample | null> {
    if (!faceApi.current || !video.current) {
      setMessage("Start the camera before capturing a face.");
      return null;
    }
    if (video.current.readyState < 2 || !video.current.videoWidth) {
      setMessage("The camera is still starting. Wait a moment and try again.");
      return null;
    }
    setMessage("Detecting face… keep your face centered and still.");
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
      const box = result.detection.box;
      return {
        descriptor: Array.from(result.descriptor),
        centerX: box.x + box.width / 2,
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
            ? `Sample ${samples.length + 1} captured. Turn slightly and capture the next sample.`
            : "Three samples captured. You can now save enrollment.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function enroll() {
    if (!staffId || !consent || samples.length !== 3) {
      setMessage(
        "Select staff, record consent and capture three face samples.",
      );
      return;
    }
    setBusy(true);
    const response = await fetch("/api/biometrics", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "enroll",
        campusId,
        staffId,
        consent,
        descriptor: average(samples),
      }),
    });
    const result = await response.json();
    setMessage(result.error || result.message);
    if (response.ok) {
      setSamples([]);
      setConsent(false);
      setStaffId("");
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
      const challengeResponse = await fetch("/api/biometrics", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "issue_challenge", deviceIdentifier }),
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
    const first = scanSamples[0];
    const delta = sample.centerX - first.centerX,
      moved =
        challenge?.action === "turn_left"
          ? delta <= -8
          : challenge?.action === "turn_right"
            ? delta >= 8
            : false;
    const samePerson =
      descriptorDistance(first.descriptor, sample.descriptor) < 0.55;
    if (!moved || !samePerson) {
      setScanSamples([]);
      setChallenge(null);
      setMessage(
        "Liveness challenge failed. Keep the same person in view and make a clear head movement.",
      );
      setBusy(false);
      return;
    }
    let location = null;
    if(data?.personal && data.geofence?.mode!=='off' && data.geofence){
      try{setMessage('Checking your current campus location…');location=await currentAttendanceLocation();}
      catch(error){if(data.geofence.mode==='enforce'){setMessage(error instanceof Error?error.message:'Location required.');setBusy(false);return;}}
    }
    const response = await fetch("/api/biometrics", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "scan",
        location,
        deviceIdentifier,
        descriptor: average([first, sample]),
        livenessPassed: true,
        challengeToken: challenge?.token,
        challengeResult: challenge?.action,
      }),
    });
    const result = await response.json();
    setMessage(result.error || result.message);
    setScanSamples([]);
    setChallenge(null);
    if (response.ok) await reload();
    setBusy(false);
  }

  async function authorizeDevice(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") || "");
    setBusy(true);
    const response = await fetch("/api/biometrics", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "authorize_device",
        campusId,
        deviceIdentifier,
        name,
      }),
    });
    const result = await response.json();
    setMessage(result.error || result.message);
    if (response.ok) await reload();
    setBusy(false);
  }

  async function changeStatus(
    type: "device" | "template" | "shift",
    id: string,
    status: "active" | "revoked" | "inactive",
  ) {
    setBusy(true);
    const response = await fetch("/api/biometrics", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type, id, status }),
    });
    const result = await response.json();
    setMessage(result.error || result.message);
    if (response.ok) await reload();
    setBusy(false);
  }

  async function submitConfiguration(
    event: React.FormEvent<HTMLFormElement>,
    action: "save_settings" | "save_shift",
  ) {
    event.preventDefault();
    setBusy(true);
    const payload = {
      action,
      campusId,
      ...Object.fromEntries(new FormData(event.currentTarget)),
    };
    const response = await fetch("/api/biometrics", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    setMessage(result.error || result.message);
    if (response.ok) await reload();
    setBusy(false);
  }

  const thisDevice = data?.devices.find(
    (device) =>
      device.current_browser === 1 && device.status === "active",
  );
  return (
    <div
      className={cn(
        "foundation-page biometric-page dashboard-module-page",
        moduleSurface,
      )}
    >
      <div className="phase-heading">
        <div>
          <span className="eyebrow">MULTI-CAMPUS STAFF DEPLOYMENT</span>
          <h1>Biometric Attendance</h1>
          <p>
            Campus-specific devices, shifts, recognition controls and
            centralized attendance reporting.
          </p>
        </div>
        <span className={`phase-badge ${data?.modelReady ? "complete" : ""}`}>
          {data?.modelReady ? "Pilot ready" : "Setup required"}
        </span>
      </div>
      <div className="biometric-campus-toolbar" hidden={data?.personal}>
        <label>
          Working campus
          <select
            value={campusId}
            onChange={(event) => {
              stream.current?.getTracks().forEach(track=>track.stop());
              setChallenge(null);
              setEnrollmentQr(null);
              setData(null);
              setCampusId(event.target.value);
              setSamples([]);
              setScanSamples([]);
              setStaffId("");
              setConsent(false);
              void reload(event.target.value);
            }}
          >
            {data?.canViewAll && <option value="">All campuses</option>}
            {data?.campuses.map((campus) => (
              <option key={campus.id} value={campus.id}>
                {campus.name}
                {campus.is_main ? " · Main" : ""}
              </option>
            ))}
          </select>
        </label>
        <span>
          {data?.collective ? "Choose a working campus to enroll, scan or change device settings." : "Scans use the campus assigned to the device."}
        </span>
      </div>
      <section className="biometric-stats" hidden={data?.personal}>
        <article>
          <span>👤</span>
          <b>
            {data?.templates.filter((item) => item.status === "active")
              .length || 0}
          </b>
          <small>ENROLLED STAFF</small>
        </article>
        <article>
          <span>📱</span>
          <b>
            {data?.devices.filter((item) => item.status === "active").length ||
              0}
          </b>
          <small>AUTHORIZED DEVICES</small>
        </article>
        <article>
          <span>✅</span>
          <b>
            {data?.events.filter((item) => item.outcome === "matched").length ||
              0}
          </b>
          <small>RECENT MATCHES</small>
        </article>
        <article>
          <span>🛡️</span>
          <b>{data?.collective ? data.reports.length : Math.round((data?.settings.match_threshold || 0.52) * 100)+"%"}</b>
          <small>{data?.collective ? "CAMPUSES" : "MATCH DISTANCE LIMIT"}</small>
        </article>
      </section>
      <nav className="config-tabs biometric-tabs" hidden={data?.personal}>
        {[
          ["scan", "📷 Staff scan"],
          ["enroll", data?.collective ? "Staff roster" : "👤 Staff enrollment"],
          ["students", "🎓 Student attendance"],
          ["devices", "📱 Devices & privacy"],
          ["settings", "⏱ Shifts & controls"],
          ["security", "🛡️ Security controls"],
          ["audit", "📊 Attendance report"],
        ].filter(([key])=>!data?.collective || ["students","devices","enroll","audit"].includes(key)).map(([key, label]) => (
          <button
            key={key}
            className={tab === key ? "active" : ""}
            onClick={() => setTab(key as typeof tab)}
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
      {tab === "enroll" && data?.collective && <SearchFirstList label="staff" live><section className="config-card biometric-register"><h2>Staff roster</h2>
        {data.staff.map(person=><article key={person.id}><strong>{person.first_name} {person.last_name}</strong><small>{person.employee_number} · {data.campuses.find(c=>c.id===person.campus_id)?.name}</small></article>)}
      </section></SearchFirstList>}
      {data && !data.collective && (tab === "scan" || tab === "enroll") && (
        <section className="biometric-camera-layout">
          <div className="config-card biometric-camera">
            <video
              ref={video}
              autoPlay
              muted
              playsInline
              aria-label="Live camera preview"
            />
            <div className="biometric-face-guide" aria-hidden="true" />
            <p>{modelStatus}</p>
            <button
              type="button"
              className="primary"
              onClick={() => void startCamera()}
              disabled={busy}
            >
              Start camera
            </button>
          </div>
          {tab === "scan" ? (
            <div className="config-card biometric-action-card">
              <h2>Recognize staff</h2>
              <p>
                {thisDevice
                  ? `Authorized as ${thisDevice.name}`
                  : "Authorize this browser device before recording attendance."}
              </p>
              <ol>
                <li>Look directly at the camera.</li>
                <li>Capture the first sample.</li>
                <li>Turn slightly and scan again.</li>
              </ol>
              {!thisDevice && <p role="status">This browser is not registered for this campus. Ask the office for your personal device QR code, or authorize a shared device in Devices &amp; privacy.</p>}
              {!data?.modelReady && <p role="status">Biometric server setup is required. Contact the school administrator.</p>}
              <button
                className="primary"
                disabled={busy || !thisDevice || !data?.modelReady}
                onClick={() => void scan()}
              >
                {busy
                  ? "Processing…"
                  : scanSamples.length
                    ? "Complete live scan"
                    : "Begin live scan"}
              </button>
              <small>
                Attendance is saved only after a successful match. Use Staff Attendance for manual fallback, or contact the school office.
              </small>
            </div>
          ) : (
            <div className="config-card biometric-action-card">
              <h2>Enroll {data?.campus.name} staff face</h2>
              <label>
                Staff member
                <select
                  value={staffId}
                  onChange={(event) => setStaffId(event.target.value)}
                >
                  <option value="">Select campus staff</option>
                  {data?.staff.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.first_name} {member.last_name} ·{" "}
                      {member.employee_number}
                    </option>
                  ))}
                </select>
              </label>
              <label className="biometric-consent">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                />{" "}
                Staff member has provided informed consent for biometric
                attendance.
              </label>
              <div className="biometric-samples">
                {[0, 1, 2].map((index) => (
                  <span key={index} className={samples[index] ? "done" : ""}>
                    {samples[index] ? "✓" : index + 1}
                  </span>
                ))}
              </div>
              <button
                disabled={busy || samples.length === 3}
                onClick={() => void captureEnrollment()}
              >
                Capture sample {Math.min(3, samples.length + 1)}
              </button>
              <button
                className="primary"
                disabled={busy || samples.length !== 3 || !consent || !staffId}
                onClick={() => void enroll()}
              >
                Save encrypted face template
              </button>
            </div>
          )}
        </section>
      )}
      {tab === "students" && data && <StudentBiometricsPanel key={campusId} campusId={campusId} />}
      {tab === "security" && data && !data.collective && <BiometricSecurityPanel campusId={campusId} canManageDevices={data?.canManageDevices === true} />}
      {tab === "devices" && data && (
        <section className="biometric-management-grid">
          {data?.canManageDevices ? <><form className="config-card biometric-action-card" style={{gridColumn:'1 / -1'}} onSubmit={async(event)=>{
            event.preventDefault();setBusy(true);setEnrollmentQr(null);
            const form=new FormData(event.currentTarget);
            try {const response=await fetch('/api/biometrics/device-enrollment',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'create',staffId:form.get('staffId')})});const result=await response.json();if(!response.ok)throw new Error(result.error);setEnrollmentQr({url:result.url,expiresAt:result.expiresAt,image:await QRCode.toDataURL(result.url,{width:320,margin:2})});}catch(error){setMessage(error instanceof Error?error.message:'Could not generate registration code.');}finally{setBusy(false);}
          }}><h2>Register a staff member’s personal device</h2><p>Select the staff member. They scan this code with their phone or tablet camera, then sign in with their own school account. The code is single-use and expires in ten minutes.</p><label>Staff member<select name="staffId" required><option value="">Select staff</option>{data?.staff.map(person=><option key={person.id} value={person.id}>{person.first_name} {person.last_name} · {person.employee_number}</option>)}</select></label><button className="primary" disabled={busy}>Generate registration QR code</button>{enrollmentQr&&<div><img src={enrollmentQr.image} width={320} height={320} alt="Scan to register the selected staff member’s attendance device"/><p>Expires {new Date(enrollmentQr.expiresAt).toLocaleTimeString()}</p><a href={enrollmentQr.url}>Open registration link on this device</a><p>After registration, bookmark /attendance-device on the personal device. Clearing browser data requires a new code.</p></div>}</form>
          <form
            className="config-card biometric-action-card"
            style={{gridColumn:'1 / -1'}}
            onSubmit={authorizeDevice}
          >
            <h2>Authorize a shared staff camera for {data?.campus.name}</h2>
            <p>Open HAZA-SMS on the staff camera browser to approve it. The school student device is managed separately under Student attendance → Student device setup.</p>
            <label>
              Device name
              <input
                name="name"
                required
                placeholder={`${data?.campus.name || "Campus"} gate tablet`}
              />
            </label>
            <button className="primary" disabled={busy}>
              Authorize this browser
            </button>
          </form></> : !data.collective && <p>Only an administrator for this campus can approve or revoke attendance devices.</p>}
          <SearchFirstList label="records"><div className="config-card biometric-register">
            <h2>Campus devices</h2>
            {data?.devices.map((device) => (
              <article key={device.id}>
                <div>
                  <strong>{device.name}</strong>
                  <small>
                    {data.collective && data.campuses.find(c=>c.id===device.campus_id)?.name+" · "}{device.status} ·{" "}
                    {device.last_seen_at
                      ? `last used ${new Date(device.last_seen_at).toLocaleString()}`
                      : "not used yet"}
                  </small>
                </div>
                {data.canManageDevices && <button
                  disabled={busy}
                  onClick={() =>
                    void changeStatus(
                      "device",
                      device.id,
                      device.status === "active" ? "revoked" : "active",
                    )
                  }
                >
                  {device.status === "active" ? "Revoke" : "Restore"}
                </button>}
              </article>
            ))}
          </div></SearchFirstList>
          <SearchFirstList label="records"><div className="config-card biometric-register">
            <h2>Face templates</h2>
            {data?.templates.map((template) => (
              <article key={template.id}>
                <div>
                  <strong>{template.staff_name}</strong>
                  <small>
                    {template.status} · consent recorded{" "}
                    {new Date(
                      template.consent_recorded_at,
                    ).toLocaleDateString()}
                  </small>
                </div>
                {data.canManage && <button
                  disabled={busy}
                  onClick={() =>
                    void changeStatus(
                      "template",
                      template.id,
                      template.status === "active" ? "revoked" : "active",
                    )
                  }
                >
                  {template.status === "active" ? "Revoke" : "Restore"}
                </button>}
              </article>
            ))}
          </div></SearchFirstList>
        </section>
      )}
      {tab === "settings" && data && !data.collective && (
        <section className="biometric-settings-grid">
          {data?.canManageDevices && <GeofenceSettings campusId={campusId}/>}
          <form
            key={`${campusId}-rules`}
            className="config-card biometric-action-card"
            onSubmit={(event) =>
              void submitConfiguration(event, "save_settings")
            }
          >
            <h2>{data?.campus.name} rules</h2>
            <div className="biometric-field-grid">
              <label>
                Shift starts
                <input
                  type="time"
                  name="shiftStart"
                  defaultValue={data?.settings.shift_start}
                  required
                />
              </label>
              <label>
                Shift ends
                <input
                  type="time"
                  name="shiftEnd"
                  defaultValue={data?.settings.shift_end}
                  required
                />
              </label>
              <label>
                Late grace (minutes)
                <input
                  type="number"
                  name="lateGraceMinutes"
                  min="0"
                  max="60"
                  defaultValue={data?.settings.late_grace_minutes}
                />
              </label>
              <label>
                Early-exit grace
                <input
                  type="number"
                  name="earlyGraceMinutes"
                  min="0"
                  max="60"
                  defaultValue={data?.settings.early_grace_minutes}
                />
              </label>
              <label>
                Duplicate window (seconds)
                <input
                  type="number"
                  name="duplicateWindowSeconds"
                  min="30"
                  max="600"
                  defaultValue={data?.settings.duplicate_window_seconds}
                />
              </label>
              <label>
                Match threshold
                <input
                  type="number"
                  name="matchThreshold"
                  min="0.35"
                  max="0.65"
                  step="0.01"
                  defaultValue={data?.settings.match_threshold}
                />
              </label>
            </div>
            <button className="primary" disabled={busy}>
              Save campus rules
            </button>
          </form>
          <form
            className="config-card biometric-action-card"
            onSubmit={(event) => void submitConfiguration(event, "save_shift")}
          >
            <h2>Individual staff shift</h2>
            <label>
              Staff member
              <select name="staffId" required>
                <option value="">Select staff</option>
                {data?.staff.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.first_name} {member.last_name}
                  </option>
                ))}
              </select>
            </label>
            <div className="biometric-field-grid">
              <label>
                Starts
                <input type="time" name="shiftStart" required />
              </label>
              <label>
                Ends
                <input type="time" name="shiftEnd" required />
              </label>
            </div>
            <button className="primary" disabled={busy}>
              Save individual shift
            </button>
          </form>
          <SearchFirstList label="records"><div className="config-card biometric-register">
            <h2>Shift assignments</h2>
            {data?.shifts.length ? (
              data.shifts.map((shift) => (
                <article key={shift.id}>
                  <div>
                    <strong>{shift.staff_name}</strong>
                    <small>
                      {shift.shift_start}–{shift.shift_end} · {shift.status}
                    </small>
                  </div>
                  <button
                    disabled={busy}
                    onClick={() =>
                      void changeStatus(
                        "shift",
                        shift.id,
                        shift.status === "active" ? "inactive" : "active",
                      )
                    }
                  >
                    {shift.status === "active" ? "Disable" : "Restore"}
                  </button>
                </article>
              ))
            ) : (
              <p className="empty-state">
                No individual shifts. Campus rules apply to everyone.
              </p>
            )}
          </div></SearchFirstList>
        </section>
      )}
      {tab === "audit" && (
        <>
          <section className="biometric-report-grid">
            {data?.reports.map((report) => (
              <article key={report.campus_id}>
                <h3>{report.campus_name}</h3>
                <dl>
                  <div>
                    <dt>Enrolled</dt>
                    <dd>{report.enrolled_staff}</dd>
                  </div>
                  <div>
                    <dt>Devices</dt>
                    <dd>{report.active_devices}</dd>
                  </div>
                  <div>
                    <dt>Matches today</dt>
                    <dd>{report.matches_today}</dd>
                  </div>
                  <div>
                    <dt>Failed today</dt>
                    <dd>{report.failed_today}</dd>
                  </div>
                </dl>
              </article>
            ))}
          </section>
          <SearchFirstList label="records"><section className="config-card biometric-register">
            <h2>{data?.collective ? "Cross-campus recognition audit" : "Recognition audit"}</h2>
            {data?.events.length ? (
              data.events.map((event) => (
                <article key={event.id}>
                  <span className={event.outcome}>
                    {event.outcome === "matched" ? "✓" : "!"}
                  </span>
                  <div>
                    <strong>{event.staff_name || "Unrecognized face"}</strong>
                    <small>
                      {event.campus_name} ·{" "}
                      {event.device_name || "Unknown device"} ·{" "}
                      {event.attendance_action?.replace("_", " ") ||
                        event.reason}{" "}
                      · {new Date(event.created_at).toLocaleString()}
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
              <p className="empty-state">No biometric scans recorded yet.</p>
            )}
          </section></SearchFirstList>
        </>
      )}
    </div>
  );
}
