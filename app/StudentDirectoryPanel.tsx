"use client";
import HistoricalRecordsPanel from "./HistoricalRecordsPanel";
/* eslint-disable @next/next/no-html-link-for-pages -- The CSV export is a file download endpoint, not an application page. */
import {useAppDialogs} from "./AppDialogs";
import {admissionExtraFields} from "../lib/student-admission";
import {parseCsv} from "../lib/csv";
import {isAdmissionCsv,encodeAdmissionCsv} from "../lib/admission-csv";
import StudentAdmissionForm from "./StudentAdmissionForm";
import { FormEvent, useEffect, useRef, useState, type ReactNode } from "react";
import { cn, moduleSurface } from "./ui/TailwindPrimitives";

type StudentRow = {
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string | null;
  preferred_name: string | null;
  gender: string | null;
  date_of_birth: string | null;
  enrollment_status: string;
  admitted_on: string | null;
  photo_asset_id: string | null;
  campus_name: string;
  grade_level_name: string | null;
  class_name: string | null;
  section_name: string | null;
};
type StudentStatusAction = {
  studentId: string;
  studentName: string;
  action: "archive" | "restore";
};
type BulkTransferPreview = {
  eligible: number;
  financiallyCleared: number;
  blockedByDues: number;
  outstandingDues: number;
  sourceCampusName: string;
  destinationCampusName: string;
  classSummary: { class_name: string; students: number }[];
  duesStudents: {
    studentId: string;
    admissionNumber: string;
    studentName: string;
    openingBalance: number;
    invoiceBalance: number;
    openInvoices: number;
    totalDue: number;
  }[];
};
type Guardian = {
  id: string;
  first_name: string;
  last_name: string | null;
  primary_phone: string;
  alternate_phone: string | null;
  email: string | null;
  occupation: string | null;
  relationship: string;
  is_primary: number;
  lives_with_student: number;
  legal_guardian: number;
  pickup_authorized: number;
  receives_academic: number;
  receives_financial: number;
  family_code: string | null;
  family_name: string | null;
  linked_children: string | null;
  national_id?: string|null;
  details_json?: string|null;
};
type Profile = {
  familyContact?: {phone:string|null; email:string|null; home_address:string|null} | null;
  student: StudentRow & Record<string, string | null>;
  enrollments: {
    id: string;
    academic_year_id: string;
    campus_id: string;
    class_id: string | null;
    section_id: string | null;
    academic_year: string;
    campus_name: string;
    grade_level_name: string | null;
    class_name: string | null;
    section_name: string | null;
    roll_number: string | null;
    status: string;
    enrolled_on: string | null;
  }[];
  enrollmentEvents: {
    id: string;
    event_type: string;
    effective_on: string;
    reason: string | null;
    notes: string | null;
    from_campus: string | null;
    to_campus: string | null;
    from_class: string | null;
    to_class: string | null;
    performed_by: string | null;
  }[];
  documents: {
    id: string;
    document_type: string;
    title: string;
    notes: string | null;
    issued_on: string | null;
    expires_on: string | null;
    status: string;
    verification_status: string;
    is_required: number;
    version: number;
    verified_at: number | null;
    verified_by_name: string | null;
    asset_id: string;
    original_name: string;
    content_type: string;
    size_bytes: number;
  }[];
  activity: {
    id: string;
    action: string;
    outcome: string;
    created_at: number;
    actor_name: string | null;
  }[];
  guardians: Guardian[];
  availableGuardians: {
    id: string;
    first_name: string;
    last_name: string | null;
    primary_phone: string;
    family_name: string | null;
  }[];
};
export type StudentDirectoryData = {
  students: StudentRow[];
  campuses: { id: string; name: string }[];
  transferPlacement?: {classes: StudentDirectoryData["classes"]; sections: StudentDirectoryData["sections"]};
  campusSummary?: { campus_id: string; name: string; total: number; active: number; applicants: number; archived: number }[];
  classes: {
    id: string;
    name: string;
    campus_id: string | null;
    grade_level_name: string | null;
  }[];
  sections: { id: string; name: string; campus_id: string; class_id: string }[];
  academicYears: {
    id: string;
    name: string;
    is_current: number;
    status: string;
  }[];
  summary: {
    total: number;
    active: number;
    applicants: number;
    archived: number;
  };
  page: number;
  pageSize: number;
  activeCampusId: string | null;
  organizationWide: boolean;
};
const initials = (first: string, last: string | null) =>
  (first[0] + (last?.[0] ?? "")).toUpperCase();
const classLabel = (schoolClass: {
  name: string;
  grade_level_name?: string | null;
}) =>
  schoolClass.grade_level_name
    ? `${schoolClass.grade_level_name} — ${schoolClass.name}`
    : schoolClass.name;
const placementLabel = (student: {
  class_name: string | null;
  grade_level_name?: string | null;
}) =>
  student.class_name
    ? classLabel({
        name: student.class_name,
        grade_level_name: student.grade_level_name,
      })
    : "Not assigned";

export default function StudentDirectoryPanel({
  data,
}: {
  data: StudentDirectoryData;
}) {
  const dialogs=useAppDialogs();
  const directoryCampuses = data.activeCampusId ? data.campuses.filter(campus => campus.id === data.activeCampusId) : data.campuses;
  const [students, setStudents] = useState<StudentDirectoryData["students"]>([]),
    [total, setTotal] = useState(0),
    [summary, setSummary] = useState(data.summary),
    [page, setPage] = useState(data.page),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [addOpen, setAddOpen] = useState(false),
    [bulkOpen, setBulkOpen] = useState(false),
    [bulkTab, setBulkTab] = useState<"import" | "transfer" | "id-format">("import"),
    [importProgress, setImportProgress] = useState(""),
    [importFile, setImportFile] = useState<File | null>(null),
    [importCampus, setImportCampus] = useState(
      data.activeCampusId ?? data.campuses[0]?.id ?? "",
    ),
    [importResult, setImportResult] = useState<{
      ok: boolean;
      total: number;
      valid: number;
      invalid: number;
      errors: { row: number; field: string; message: string }[];
      warnings?: {row:number;message:string}[];
    } | null>(null),
    [filterQuery, setFilterQuery] = useState("directory=current"),
    [searchInput, setSearchInput] = useState(""),
    [directoryView, setDirectoryView] = useState<"current" | "archived" | "unsectioned">(
      "current",
    ),
    [directoryCampusFilter, setDirectoryCampusFilter] = useState(
      data.activeCampusId ?? "",
    ),
    [profile, setProfile] = useState<Profile | null>(null),
    [profileMessage, setProfileMessage] = useState<{
      type: "success" | "error";
      text: string;
    } | null>(null),
    [tab, setTab] = useState("overview"),
    [guardianSearch,setGuardianSearch]=useState(""),
    [guardianResults,setGuardianResults]=useState<Profile["availableGuardians"]>([]),
    [editing, setEditing] = useState(false),
    [statusAction, setStatusAction] = useState<StudentStatusAction | null>(
      null,
    ),
    [enrollmentCampus, setEnrollmentCampus] = useState(""),
    [enrollmentClass, setEnrollmentClass] = useState(""),
    [transferSourceCampus, setTransferSourceCampus] = useState(data.activeCampusId ?? ""),
    [transferDestinationCampus, setTransferDestinationCampus] = useState(""),
    [transferClass, setTransferClass] = useState(""),
    [transferSection, setTransferSection] = useState(""),
    [transferPreview, setTransferPreview] =
      useState<BulkTransferPreview | null>(null),
    [numberCorrectionPreview, setNumberCorrectionPreview] = useState<{
      candidateCount: number;
      collisionCount: number;
      collisions: { name: string; current: string; target: string }[];
      examples: { name: string; current: string; target: string; status: string }[];
    } | null>(null),
    [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]),
    [bulkEnrollmentOpen, setBulkEnrollmentOpen] = useState(false),
    [bulkEnrollmentError, setBulkEnrollmentError] = useState(""),
    [bulkEnrollmentCampus, setBulkEnrollmentCampus] = useState(
      data.activeCampusId ?? data.campuses[0]?.id ?? "",
    ),
    [bulkEnrollmentClass, setBulkEnrollmentClass] = useState(""),
    [bulkEnrollmentSection, setBulkEnrollmentSection] = useState("");
  const initialCampusId =
    data.activeCampusId ??
    (data.campuses.length === 1 ? data.campuses[0].id : "");
  const [browsing,setBrowsing]=useState(false);
  const appliedCampusId=data.activeCampusId || new URLSearchParams(filterQuery).get("campusId");
  const directoryCampusName=data.campuses.find(campus=>campus.id===appliedCampusId)?.name;
  const searchValue=useRef("");
  const searchVersion=useRef(0);
  const [resultsFor,setResultsFor]=useState("");
  const filterFormRef = useRef<HTMLFormElement>(null),
    searchInitialized = useRef(false);
  useEffect(() => {
    let active = true,
      inFlight = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (!active || inFlight || document.visibilityState === "hidden") return;
      if(!new URLSearchParams(filterQuery).get("search")?.trim())return;
      inFlight = true;
      const query = new URLSearchParams(filterQuery);
      query.set("page", String(page));
      query.set("refresh", String(Date.now()));
      try {
        const response = await fetch(`/api/students?${query}`, {
            cache: "no-store",
            headers: { "cache-control": "no-cache" },
            signal: controller.signal,
          }),
          result = await response.json().catch(() => ({}));
        if (!active || !response.ok || !Array.isArray(result.students) || query.get("search")?.trim()!==searchValue.current) return;
        setResultsFor(searchValue.current);
        setStudents(result.students);
        setTotal(result.total);
        if (result.summary) setSummary(result.summary);
        setMessage("");
      } catch (error) {
        if ((error as Error).name !== "AbortError" && active)
          setMessage("Student records could not be refreshed automatically.");
      } finally {
        inFlight = false;
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [filterQuery, page]);
  useEffect(() => {
    if (!searchInitialized.current) {
      searchInitialized.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      filterFormRef.current?.requestSubmit();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);
  useEffect(() => {
    const term=guardianSearch.trim();
    if(!profile||tab!=="guardians"||term.length<2){setGuardianResults([]);return;}
    const controller=new AbortController();
    const timer=window.setTimeout(()=>{void fetch(`/api/students/${profile.student.id}/guardians?search=${encodeURIComponent(term)}`,{cache:"no-store",signal:controller.signal}).then(async response=>response.ok?response.json():null).then(result=>{if(result&&Array.isArray(result.available))setGuardianResults(result.available);}).catch(error=>{if((error as Error).name!=="AbortError")setGuardianResults([]);});},250);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[guardianSearch,profile?.student.id,tab]);
  useEffect(() => {
    if (!profile && !statusAction && !bulkEnrollmentOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (statusAction) setStatusAction(null);
      else if (profile) setProfile(null);
      else if (bulkEnrollmentOpen) setBulkEnrollmentOpen(false);
      else setAddOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", close);
    };
  }, [profile, statusAction, bulkEnrollmentOpen]);
  async function load(query: URLSearchParams) {
    const version=++searchVersion.current;
    const term=query.get("search")?.trim()||"";
    if(!term && !(query.get("directory")==="unsectioned" ? query.get("classId") : query.has("browse"))){setBusy(false);setStudents([]);setTotal(0);setResultsFor("");setSelectedStudentIds([]);return;}

    setResultsFor(`__loading__${term}`);
    setStudents([]);
    setTotal(0);
    setSelectedStudentIds([]);
    setBusy(true);
    setMessage("");
    query.set("refresh", String(Date.now()));
    try {
    const response = await fetch(`/api/students?${query}`, {
        cache: "no-store",
      }),
      result = await response.json().catch(() => ({}));
    if(term!==searchValue.current || version!==searchVersion.current)return;
    if (!response.ok) {
      setStudents([]);setTotal(0);setResultsFor(term);
      setMessage(result.error ?? "Could not load students.");
      return;
    }
    setResultsFor(term);
    setStudents(result.students);
    setTotal(result.total);
    setPage(result.page);
    if (result.summary) setSummary(result.summary);
    }catch{if(version===searchVersion.current){setMessage("Student search could not load. Try again.");setStudents([]);setResultsFor(term);setTotal(0);}}finally{if(version===searchVersion.current)setBusy(false);}
  }
  async function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = new URLSearchParams(
      new FormData(event.currentTarget) as never,
    );
    if(data.activeCampusId) query.set("campusId",data.activeCampusId);
    query.delete("page");
    if(directoryView!=="unsectioned"){query.set("browse","1");setBrowsing(true);}
    setFilterQuery(query.toString());
    query.set("page", "1");
    await load(query);
  }
  async function leaveAdmission(view:"current"|"archived"|"unsectioned") {
    if(addOpen&&!await dialogs.confirm("Leave the admission tab? Unsaved admission details will be discarded."))return;
    setAddOpen(false);await switchDirectory(view);
  }
  async function switchDirectory(view: "current" | "archived" | "unsectioned") {
    searchVersion.current++;setResultsFor("");setBrowsing(false);
    setDirectoryView(view);
    setSelectedStudentIds([]);
    setPage(1);
    if (view === "unsectioned") {
      searchValue.current = "";
      setSearchInput("");
    }
    const query = new URLSearchParams();
    query.set("directory", view);
    const campusId = view === "unsectioned"
      ? directoryCampusFilter || bulkEnrollmentCampus
      : directoryCampusFilter;
    if (view === "unsectioned") {
      setBulkEnrollmentClass("");
      setBulkEnrollmentSection("");
      if (campusId) setBulkEnrollmentCampus(campusId);
    }
    if (campusId) query.set("campusId", campusId);
    if(view !== "unsectioned" && searchInput.trim())query.set("search",searchInput.trim());
    setFilterQuery(query.toString());
    await load(query);
  }
  async function change(studentId: string, action: "archive" | "restore") {
    setBusy(true);
    const response = await fetch("/api/students", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ studentId, action }),
      }),
      result = await response.json().catch(() => ({}));
    if (!response.ok) {
      setMessage(result.error ?? "Student status could not be changed.");
      setBusy(false);
      setStatusAction(null);
      return;
    }
    window.location.reload();
  }
  async function openProfile(
    id: string,
    edit = false,
    initialTab = "overview",
  ) {
    setGuardianSearch("");
    setGuardianResults([]);
    setBusy(true);
    setProfileMessage(null);
    const [response, familyResponse] = await Promise.all([
        fetch(`/api/students/${id}`, { cache: "no-store" }),
        fetch(`/api/students/${id}/guardians`, { cache: "no-store" }),
      ]),
      result = await response.json().catch(() => ({})),
      family = await familyResponse
        .json()
        .catch(() => ({ guardians: [], available: [] }));
    setBusy(false);
    if (!response.ok) {
      setMessage(result.error ?? "Profile could not be loaded.");
      return;
    }
    const activeEnrollment =
      (result.enrollments ?? []).find(
        (item: { status: string }) => item.status === "active",
      ) ?? result.enrollments?.[0];
    setEnrollmentCampus(
      activeEnrollment?.campus_id ??
        data.campuses.find((c) => c.name === result.student?.campus_name)?.id ??
        initialCampusId,
    );
    setEnrollmentClass(activeEnrollment?.class_id ?? "");
    setProfile({
      ...result,
      guardians: familyResponse.ok ? family.guardians : [],
      availableGuardians: familyResponse.ok ? family.available : [],
    });
    setTab(initialTab);
    setEditing(edit);
  }
  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    setBusy(true);
    const response = await fetch(`/api/students/${profile.student.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          Object.fromEntries(new FormData(event.currentTarget).entries()),
        ),
      }),
      result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setMessage(result.error ?? "Profile could not be saved.");
      return;
    }
    await openProfile(profile.student.id);
    await load(new URLSearchParams(filterQuery));
  }
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    const form = event.currentTarget,
      studentId = profile.student.id;
    setBusy(true);
    setProfileMessage(null);
    try {
      const response = await fetch(`/api/students/${studentId}/assets`, {
          method: "POST",
          body: new FormData(form),
        }),
        result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setProfileMessage({
          type: "error",
          text: result.error ?? "File could not be uploaded. Please try again.",
        });
        return;
      }
      form.reset();
      await openProfile(studentId);
      setTab("documents");
      setProfileMessage({
        type: "success",
        text: result.message ?? "Student document uploaded successfully.",
      });
    } catch {
      setProfileMessage({
        type: "error",
        text: "The upload could not reach secure storage. Check your connection and try again.",
      });
    } finally {
      setBusy(false);
    }
  }
  async function addGuardian(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    setBusy(true);
    const form = new FormData(event.currentTarget),
      payload = Object.fromEntries(form.entries()),
      response = await fetch(`/api/students/${profile.student.id}/guardians`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setMessage(result.error ?? "Guardian could not be saved.");
      return;
    }
    await openProfile(profile.student.id);
    setTab("guardians");
  }
  async function unlinkGuardian(guardianId: string) {
    if (!profile || !confirm("Remove this guardian from the student profile?"))
      return;
    setBusy(true);
    const response = await fetch(
        `/api/students/${profile.student.id}/guardians`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ guardianId, action: "unlink" }),
        },
      ),
      result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setMessage(result.error ?? "Guardian could not be unlinked.");
      return;
    }
    await openProfile(profile.student.id);
    setTab("guardians");
  }
  async function documentAction(
    documentId: string,
    action: "verify" | "reject" | "archive" | "restore",
  ) {
    if (!profile) return;
    setBusy(true);
    const response = await fetch(
        `/api/students/${profile.student.id}/documents/${documentId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action }),
        },
      ),
      result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setMessage(result.error ?? "Document could not be updated.");
      return;
    }
    await openProfile(profile.student.id);
    setTab("documents");
  }
  async function enrollmentAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    setBusy(true);
    setProfileMessage(null);
    const form = new FormData(event.currentTarget),
      response = await fetch(
        `/api/students/${profile.student.id}/enrollments`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(Object.fromEntries(form.entries())),
        },
      ),
      result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setProfileMessage({
        type: "error",
        text: result.error ?? "Enrollment could not be updated.",
      });
      return;
    }
    await openProfile(profile.student.id, false, "enrollment");
    await load(new URLSearchParams(filterQuery));
    setProfileMessage({
      type: "success",
      text: "Enrollment updated. Attendance and class modules now use this placement.",
    });
  }
  async function bulkImport(mode: "validate" | "commit") {
    if (!importFile || !importCampus) return;
    const file=importFile,campus=importCampus;
    setBusy(true);setMessage("");setImportProgress("");let completed=0;
    try {
      const parsed=parseCsv(await file.text()),versioned=isAdmissionCsv(parsed),count=parsed.length-1;
      if(file.size>2*1024*1024)throw Error("CSV must be 2 MB or smaller.");
      if(versioned&&(count<1||count>400))throw Error("Include between 1 and 400 students.");
      const chunks:{file:File;offset:number}[]=versioned?Array.from({length:Math.ceil(count/20)},(_,i)=>({file:new File([encodeAdmissionCsv([parsed[0],...parsed.slice(1+i*20,1+(i+1)*20)])],"admissions.csv",{type:"text/csv"}),offset:i*20})):[{file,offset:0}];
      async function send(chunk:typeof chunks[number],operation:string){const form=new FormData();form.set("file",chunk.file);form.set("campusId",campus);form.set("mode",operation);form.set("rowOffset",String(chunk.offset));const response=await fetch("/api/students/import",{method:"POST",body:form}),result=await response.json();if(!response.ok)throw Error(result.error||"Import request failed.");return result;}
      const preview={ok:true,total:0,valid:0,invalid:0,errors:[] as {row:number;field:string;message:string}[],warnings:[] as {row:number;message:string}[]};
      for(let i=0;i<chunks.length;i++){setImportProgress(`Validating batch ${i+1} of ${chunks.length}…`);const result=await send(chunks[i],"validate");preview.ok=preview.ok&&result.ok;preview.total+=result.total;preview.valid+=result.valid;preview.invalid+=result.invalid;preview.errors.push(...result.errors);preview.warnings.push(...(result.warnings||[]));}
      setImportResult(preview);
      if(mode!=="commit"||!preview.ok)return;
      if(!await dialogs.confirm(`Import ${preview.total} student admissions into the selected campus? Review guardians, enrollment, fees and discounts before confirming. Sample rows are fictional.`))return;
      let created=0,replayed=0;
      for(let i=0;i<chunks.length;i++){setImportProgress(`Importing batch ${i+1} of ${chunks.length}…`);const result=await send(chunks[i],"commit");if(!result.ok)throw Error(result.errors?.map((e:{row:number;message:string})=>`Row ${e.row}: ${e.message}`).join("; ")||"Import validation changed. Validate again.");created+=result.imported||0;replayed+=result.replayed||0;completed=created+replayed;}
      setImportResult(null);await load(new URLSearchParams());
      const response=await fetch("/api/students?search=",{cache:"no-store"}),latest=await response.json();if(response.ok&&latest.summary)setSummary(latest.summary);
      setMessage(`Imported ${created} student records. ${replayed} previously imported rows were safely skipped.`);
    }catch(error){setMessage(`${(error as Error).message}${completed?` ${completed} rows were already processed. Retry the unchanged file to resume safely.`:""}`);}finally{setBusy(false);setImportProgress("");}
  }
  function resetTransferPreview() {
    setTransferPreview(null);
  }
  async function bulkTransfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      submitter = (event.nativeEvent as SubmitEvent)
        .submitter as HTMLButtonElement | null,
      mode: "preview" | "commit" =
        submitter?.value === "commit" ? "commit" : "preview",
      payload = Object.fromEntries(new FormData(form).entries());
    if (
      mode === "commit" &&
      (!transferPreview ||
        !window.confirm(
          `Transfer ${transferPreview.eligible} students from ${transferPreview.sourceCampusName} to ${transferPreview.destinationCampusName}? Their enrollment history will remain in the audit timeline.`,
        ))
    )
      return;
    setBusy(true);
    setMessage("");
    const response = await fetch("/api/students/bulk-transfer", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload, mode }),
      }),
      result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setMessage(result.error ?? "Campus transfer could not be processed.");
      return;
    }
    if (mode === "preview") {
      setTransferPreview(result);
      return;
    }
    setTransferPreview(null);
    setMessage(
      `Transferred ${result.transferred} students from ${result.sourceCampusName} to ${result.destinationCampusName}.`,
    );
    await load(new URLSearchParams(filterQuery));
  }
  async function correctAdmissionNumberFormat(mode: "preview" | "commit") {
    if (mode === "commit") {
      if (!numberCorrectionPreview || numberCorrectionPreview.collisionCount > 0) return;
      if (!await dialogs.confirm(
        `Update ${numberCorrectionPreview.candidateCount} admission numbers from TMS-… to TMS-MAIN-…? Student records, fee ledgers, enrollment links and history stay attached. Previous IDs will be retained for reference.`,
      )) return;
    }
    setBusy(true);
    setMessage("");
    const response = await fetch("/api/students/normalize-admission-numbers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode }),
    });
    const result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setMessage(result.error ?? "Student number correction could not be completed.");
      if (mode === "preview") setNumberCorrectionPreview(null);
      return;
    }
    if (mode === "preview") {
      setNumberCorrectionPreview(result);
      return;
    }
    setNumberCorrectionPreview(null);
    setMessage(`${result.corrected} admission numbers corrected to the TMS-MAIN format. Previous IDs were retained for reference.`);
    window.location.reload();
  }
  function toggleStudentSelection(studentId: string) {
    setSelectedStudentIds((current) =>
      current.includes(studentId)
        ? current.filter((id) => id !== studentId)
        : [...current, studentId],
    );
  }
  function toggleVisibleSelection() {
    const visible = students
      .filter((student) => student.enrollment_status !== "archived")
      .map((student) => student.id);
    const allSelected = visible.every((id) => selectedStudentIds.includes(id));
    setSelectedStudentIds((current) =>
      allSelected
        ? current.filter((id) => !visible.includes(id))
        : Array.from(new Set([...current, ...visible])),
    );
  }
  async function bulkEnroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedStudentIds.length) return;
    if (!bulkEnrollmentSection) {
      setBulkEnrollmentError("Choose a section before enrolling the selected students.");
      return;
    }
    const formData = new FormData(event.currentTarget),
      payload = {
      ...Object.fromEntries(formData.entries()),
      studentIds: selectedStudentIds,
    };
    const targetClass = data.classes.find((schoolClass) => schoolClass.id === bulkEnrollmentClass),
      targetSection = data.sections.find((section) => section.id === bulkEnrollmentSection),
      targetYear = data.academicYears.find((year) => year.id === String(formData.get("academicYearId")));
    if (!await dialogs.confirm(
      `Enroll ${selectedStudentIds.length} selected students in ${targetClass ? classLabel(targetClass) : "the selected class"}${targetSection ? ` / ${targetSection.name}` : ""}${targetYear ? ` for ${targetYear.name}` : ""}? This same placement will be applied to every selected student. Existing placement for that academic year will be updated.`,
    )) return;
    setBusy(true);
    setMessage("");
    setBulkEnrollmentError("");
    const response = await fetch("/api/students/bulk-enroll", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      const error = result.error ?? "Selected students could not be enrolled.";
      setMessage(error);
      setBulkEnrollmentError(error);
      return;
    }
    setSelectedStudentIds([]);
    setBulkEnrollmentOpen(false);
    setMessage(
      `${result.enrolled} students enrolled in ${result.classLabel}${result.sectionName ? ` / ${result.sectionName}` : ""}.`,
    );
    await load(new URLSearchParams(filterQuery));
  }
  const pages = Math.max(1, Math.ceil(total / data.pageSize)),
    s = profile?.student;
  const input = (name: string, label: string, wide = false) => {
    const db = name.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
    return (
      <label className={wide ? "profile-wide" : ""}>
        {label}
        <input name={name} defaultValue={s?.[db] ?? ""} />
      </label>
    );
  };
  return (
    <div className={cn("students-page", moduleSurface)}>
      <div className="access-heading">
        <div>
          <h1>Student Directory & Profiles</h1>
          <p>
            Directory scope: {directoryCampusName || "All campuses"}.
          </p>
          <small className="student-enrollment-help">
            Attendance requires an active class enrollment. Use the 🎓 action
            beside a student to place, promote or transfer them.
          </small>
        </div>
        <div className="student-heading-actions">
          <button
            className="student-secondary"
            onClick={() => setBulkOpen((v) => !v)}
          >
            ⇅ Bulk tools
          </button>
          <button className="student-add" onClick={() => {setAddOpen(true);setBulkOpen(false);}}>
            ＋ Add student
          </button>
        </div>
      </div>
      <div className="student-stats">
        <article>
          <span>🎓</span>
          <strong>{summary.total}</strong>
          <small>Total students</small>
        </article>
        <article>
          <span>✅</span>
          <strong>{summary.active}</strong>
          <small>Active</small>
        </article>
        <article>
          <span>📝</span>
          <strong>{summary.applicants}</strong>
          <small>Applicants</small>
        </article>
        <article>
          <span>📦</span>
          <strong>{summary.archived}</strong>
          <small>Archived</small>
        </article>
      </div>
      {message && <p className="access-message">{message}</p>}
        <nav className="student-directory-tabs" aria-label="Student directory">
          <button type="button" className={addOpen?"active":""} aria-pressed={addOpen} onClick={()=>{setAddOpen(true);setBulkOpen(false);}}>＋ Add student / admission</button>
          <button
            type="button"
            className={!addOpen && directoryView === "current" ? "active" : ""}
            aria-pressed={!addOpen && directoryView === "current"}
            onClick={() => void leaveAdmission("current")}
          >
            <span>🎓</span>
            Non-archived students
            <b>{summary.total - summary.archived}</b>
          </button>
          <button
            type="button"
            className={!addOpen && directoryView === "archived" ? "active" : ""}
            aria-pressed={!addOpen && directoryView === "archived"}
            onClick={() => void leaveAdmission("archived")}
          >
            <span>📦</span>
            Archived students
            <b>{summary.archived}</b>
          </button>
          <button
            type="button"
            className={!addOpen && directoryView === "unsectioned" ? "active" : ""}
            aria-pressed={!addOpen && directoryView === "unsectioned"}
            onClick={() => void leaveAdmission("unsectioned")}
          >
            <span>🎓</span>
            Bulk enrollment
          </button>
        </nav>
      {!addOpen && directoryView === "unsectioned" && (
        <section className="student-enrollment-help-card" role="note">
          <strong>Find students in a class who still need a section</strong>
          <p>Choose a campus and class to load its currently enrolled students with no section. Select the students, choose their section, and place them together.</p>
        </section>
      )}
      {bulkOpen && (
        <section className="bulk-card">
          <div className="bulk-intro">
            <span>📊</span>
            <div>
              <h2>Bulk student tools</h2>
              <p>
                Import records or transfer an eligible campus group with a
                preview and complete audit history.
              </p>
            </div>
            {bulkTab === "import" && (
              <>
                <a href={`/api/students/import?template=sample&campusId=${encodeURIComponent(importCampus)}`} download>
                  Sample CSV
                </a>
                <a href={`/api/students/import?template=blank&campusId=${encodeURIComponent(importCampus)}`} download>
                  Blank CSV
                </a>
                <a href={appliedCampusId ? `/api/students/export?campusId=${encodeURIComponent(appliedCampusId)}` : "/api/students/export"}>Export students</a>
              </>
            )}
          </div>
          <nav className="bulk-tabs" aria-label="Bulk student tools">
            <button
              type="button"
              className={bulkTab === "import" ? "active" : ""}
              onClick={() => setBulkTab("import")}
            >
              ⇩ Import / export
            </button>
            <button
              type="button"
              className={bulkTab === "transfer" ? "active" : ""}
              onClick={() => setBulkTab("transfer")}
            >
              ⇄ Transfer campus
            </button>
            <button
              type="button"
              className={bulkTab === "id-format" ? "active" : ""}
              onClick={() => {
                setBulkTab("id-format");
                setNumberCorrectionPreview(null);
              }}
            >
              Admission number format
            </button>
          </nav>
          {bulkTab === "import" ? (
            <div className="bulk-workspace">
              <div className="bulk-upload">
                <label>
                  Import into campus
                  <select
                    value={importCampus}
                    disabled={busy}
                    onChange={(event) => {
                      setImportCampus(event.target.value);
                      setImportResult(null);
                    }}
                    required
                  >
                    <option value="">Select campus</option>
                    {directoryCampuses.map((campus) => (
                      <option value={campus.id} key={campus.id}>
                        {campus.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Student CSV file
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    disabled={busy}
                    onChange={(event) => {
                      setImportFile(event.target.files?.[0] ?? null);
                      setImportResult(null);
                    }}
                  />
                </label>
                <div>
                  <button
                    type="button"
                    disabled={!importFile || !importCampus || busy}
                    onClick={() => bulkImport("validate")}
                  >
                    {busy ? "Checking…" : "1. Validate file"}
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={!importResult?.ok || !importCampus || busy}
                    onClick={() => bulkImport("commit")}
                  >
                    2. Import validated rows
                  </button>
                </div>
                <small>
                  Download the admission_v2 template for this campus. It includes personal and academic details, two guardians, fee package and three discounts. Keep headings; use configured IDs, codes or exact names for year, class and fee package. Use yes/no and YYYY-MM-DD dates. Keep CNIC and phone columns as text, with whole PKR amounts. Up to 400 students are processed in batches of 20 after validation. Discounts require approval; photos are attached afterward from the profile. The previous 12-column CSV and HTML-table exports remain supported.
                </small>
              </div>
              <div className="bulk-result">
                {importProgress&&<p role="status">{importProgress}</p>}
                {importResult ? (
                  <>
                    <header>
                      <strong>
                        {importResult.ok
                          ? "Ready to import"
                          : "Corrections required"}
                      </strong>
                      <b className={importResult.ok ? "ready" : "invalid"}>
                        {importResult.valid} valid · {importResult.invalid}{" "}
                        invalid
                      </b>
                    </header>
                    {importResult.warnings?.map((warning,index)=><p key={`warning-${index}`}>Row {warning.row}: {warning.message}</p>)}
                    {importResult.errors.length ? (
                      <div className="validation-errors">
                        {importResult.errors
                          .slice(0, 12)
                          .map((error, index) => (
                            <p key={`${error.row}-${error.field}-${index}`}>
                              <b>Row {error.row}</b>
                              <span>{error.field}</span>
                              {error.message}
                            </p>
                          ))}
                      </div>
                    ) : (
                      <p className="validation-success">
                        ✓ All {importResult.total} rows passed validation.
                      </p>
                    )}
                  </>
                ) : (
                  <div className="bulk-empty">
                    <span>🛡️</span>
                    <p>Validation results will appear here before import.</p>
                  </div>
                )}
              </div>
            </div>
          ) : bulkTab === "transfer" ? (
            <form
              className="bulk-transfer-workspace"
              onSubmit={bulkTransfer}
              onChange={resetTransferPreview}
            >
              <div className="bulk-transfer-fields">
                <label>
                  From campus
                  <select
                    name="sourceCampusId"
                    value={transferSourceCampus}
                    onChange={(event) =>
                      setTransferSourceCampus(event.target.value)
                    }
                    required
                  >
                    <option value="">Select source campus</option>
                    {directoryCampuses.map((campus) => (
                      <option value={campus.id} key={campus.id}>
                        {campus.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  To campus
                  <select
                    name="destinationCampusId"
                    value={transferDestinationCampus}
                    onChange={(event) => {
                      setTransferDestinationCampus(event.target.value);
                      setTransferClass("");
                      setTransferSection("");
                    }}
                    required
                  >
                    <option value="">Select destination campus</option>
                    {data.campuses
                      .filter((campus) => campus.id !== transferSourceCampus)
                      .map((campus) => (
                        <option value={campus.id} key={campus.id}>
                          {campus.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Academic year
                  <select
                    name="academicYearId"
                    defaultValue={
                      data.academicYears.find((year) => year.is_current)?.id ??
                      ""
                    }
                    required
                  >
                    <option value="">Select academic year</option>
                    {data.academicYears.map((year) => (
                      <option value={year.id} key={year.id}>
                        {year.name}
                        {year.is_current ? " · Current" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Destination class
                  <select
                    name="classId"
                    value={transferClass}
                    onChange={(event) => {
                      setTransferClass(event.target.value);
                      setTransferSection("");
                    }}
                  >
                    <option value="">Keep each student&apos;s class</option>
                    {(data.transferPlacement?.classes ?? data.classes)
                      .filter(
                        (schoolClass) =>
                          !schoolClass.campus_id ||
                          schoolClass.campus_id === transferDestinationCampus,
                      )
                      .map((schoolClass) => (
                        <option value={schoolClass.id} key={schoolClass.id}>
                          {classLabel(schoolClass)}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Destination section
                  <select
                    name="sectionId"
                    value={transferSection}
                    onChange={(event) => setTransferSection(event.target.value)}
                    disabled={!transferClass}
                  >
                    <option value="">No section</option>
                    {(data.transferPlacement?.sections ?? data.sections)
                      .filter(
                        (section) =>
                          section.campus_id === transferDestinationCampus &&
                          section.class_id === transferClass,
                      )
                      .map((section) => (
                        <option value={section.id} key={section.id}>
                          {section.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Effective date
                  <input
                    name="effectiveOn"
                    type="date"
                    defaultValue={new Date().toISOString().slice(0, 10)}
                    required
                  />
                </label>
                <label className="wide">
                  Transfer reason
                  <input
                    name="reason"
                    placeholder="Required for the audit history"
                    required
                    maxLength={300}
                  />
                </label>
                <label className="wide">
                  Notes
                  <textarea name="notes" rows={2} maxLength={1000} />
                </label>
              </div>
              <aside className="bulk-transfer-preview">
                {transferPreview ? (
                  <>
                    <span>
                      {transferPreview.blockedByDues
                        ? "Financial clearance required"
                        : "Ready to transfer"}
                    </span>
                    <strong>
                      {transferPreview.blockedByDues
                        ? transferPreview.blockedByDues
                        : transferPreview.eligible}
                    </strong>
                    <h3>
                      {transferPreview.blockedByDues
                        ? "students blocked by dues"
                        : "financially cleared students"}
                    </h3>
                    <p>
                      {transferPreview.sourceCampusName} →{" "}
                      {transferPreview.destinationCampusName}
                    </p>
                    {transferPreview.blockedByDues ? (
                      <div className="transfer-dues-list">
                        <b>
                          Outstanding: Rs. {transferPreview.outstandingDues.toLocaleString("en-PK")}
                        </b>
                        {transferPreview.duesStudents.slice(0, 8).map((student) => (
                          <small key={student.studentId}>
                            {student.admissionNumber} · {student.studentName} · Rs. {student.totalDue.toLocaleString("en-PK")}
                          </small>
                        ))}
                        {transferPreview.duesStudents.length > 8 && (
                          <small>
                            +{transferPreview.duesStudents.length - 8} more students
                          </small>
                        )}
                      </div>
                    ) : (
                      <div>
                        {transferPreview.classSummary.map((item) => (
                          <small key={item.class_name}>
                            <b>{item.students}</b> {item.class_name}
                          </small>
                        ))}
                      </div>
                    )}
                    <button
                      type="submit"
                      name="transferMode"
                      value="commit"
                      className="primary danger-confirm"
                      disabled={
                        busy ||
                        transferPreview.eligible < 1 ||
                        transferPreview.blockedByDues > 0
                      }
                    >
                      {busy
                        ? "Transferring…"
                        : transferPreview.blockedByDues
                          ? "Clear all dues before transfer"
                          : "Confirm campus transfer"}
                    </button>
                  </>
                ) : (
                  <>
                    <span>Safe preview</span>
                    <strong>⇄</strong>
                    <h3>No records changed yet</h3>
                    <p>
                      Preview shows the exact eligible count and class breakdown
                      plus mandatory fee clearance before confirmation.
                    </p>
                    <button
                      type="submit"
                      name="transferMode"
                      value="preview"
                      disabled={busy}
                    >
                      {busy ? "Checking…" : "Preview transfer"}
                    </button>
                  </>
                )}
              </aside>
            </form>
          ) : (
            <div className="bulk-workspace">
              <div className="bulk-upload">
                <h3>Standardize Main Campus admission numbers</h3>
                <p>Changes only IDs that match <strong>TMS-</strong> followed by digits. Each becomes <strong>TMS-MAIN-</strong> plus the same digits. Already standardized IDs and other formats are left untouched.</p>
                <small>Student IDs are stored with each student record, so enrollment, fee ledgers, statements and historical links remain attached. The previous admission number is retained for reference and every change is audited. Collisions block the entire batch.</small>
                <div>
                  <button type="button" disabled={busy} onClick={() => void correctAdmissionNumberFormat("preview")}>
                    {busy ? "Checking…" : "1. Preview corrections"}
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !numberCorrectionPreview || numberCorrectionPreview.candidateCount === 0 || numberCorrectionPreview.collisionCount > 0}
                    onClick={() => void correctAdmissionNumberFormat("commit")}
                  >
                    {busy ? "Applying…" : "2. Apply correction"}
                  </button>
                </div>
              </div>
              <div className="bulk-result">
                {numberCorrectionPreview ? (
                  <>
                    <header>
                      <strong>{numberCorrectionPreview.collisionCount ? "Resolve collisions first" : "Preview ready"}</strong>
                      <b className={numberCorrectionPreview.collisionCount ? "invalid" : "ready"}>
                        {numberCorrectionPreview.candidateCount} to correct · {numberCorrectionPreview.collisionCount} collisions
                      </b>
                    </header>
                    {numberCorrectionPreview.collisions.length > 0 ? numberCorrectionPreview.collisions.slice(0, 8).map((item, index) => (
                      <p key={`${item.current}-${index}`}>{item.name}: {item.current} → {item.target} is already in use.</p>
                    )) : numberCorrectionPreview.examples.map((item) => (
                      <p key={item.current}>{item.name} · {item.status}: {item.current} → {item.target}</p>
                    ))}
                    {numberCorrectionPreview.candidateCount > numberCorrectionPreview.examples.length && (
                      <p>…plus {numberCorrectionPreview.candidateCount - numberCorrectionPreview.examples.length} more matching student records.</p>
                    )}
                    {!numberCorrectionPreview.collisionCount && numberCorrectionPreview.candidateCount > 0 && (
                      <p className="validation-success">No duplicate target IDs. Apply will update the full matching set.</p>
                    )}
                  </>
                ) : (
                  <div className="bulk-empty">
                    <span>🛡️</span>
                    <p>Run a preview first. No admission numbers change until you apply the collision-checked correction.</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}
      {addOpen && <StudentAdmissionForm data={{...data,campuses:directoryCampuses}} onCancel={()=>setAddOpen(false)} onSaved={async(admissionNumber,stay)=>{
        if(stay){const response=await fetch(`/api/students?search=${encodeURIComponent(admissionNumber)}`,{cache:"no-store"});const result=await response.json();if(response.ok)setSummary(result.summary);return;}
        setAddOpen(false);setDirectoryView("current");setSearchInput(admissionNumber);
        setMessage(`Admission saved: ${admissionNumber}. Fee services and discounts are available in Fees.`);
        const query=new URLSearchParams({directory:"current",search:admissionNumber});setFilterQuery(query.toString());await load(query);
      }}/>}
      {!addOpen && <section className="student-card">


        <form ref={filterFormRef} className="student-filters" onSubmit={filter}>
          <input type="hidden" name="directory" value={directoryView} />
          <label className="student-search">
            🔎
            <input
              name="search"
              value={searchInput}
              onFocus={()=>{if(!browsing&&directoryView!=="unsectioned")filterFormRef.current?.requestSubmit();}}
              onChange={(event) => {searchVersion.current++;searchValue.current=event.target.value.trim();setResultsFor("__loading__");setSelectedStudentIds([]);setSearchInput(event.target.value);}}
              placeholder="Search name or admission number"
              aria-label="Search students by name or admission number"
            />
          </label>
          <select
            name="campusId"
            aria-label="Directory campus"
            disabled={Boolean(data.activeCampusId)}
            value={directoryView === "unsectioned" ? bulkEnrollmentCampus : directoryCampusFilter}
            onChange={(event) => {
              const campusId = event.target.value;
              setDirectoryCampusFilter(campusId);
              if (directoryView === "unsectioned") {
                setBulkEnrollmentCampus(campusId);
                setBulkEnrollmentClass("");
                setBulkEnrollmentSection("");
                setSelectedStudentIds([]);
                setStudents([]);
                setTotal(0);
              }
            }}
          >
            {!data.activeCampusId && data.organizationWide && <option value="">All campuses</option>}
            {directoryCampuses.map((c) => (
              <option value={c.id} key={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {directoryView === "unsectioned" ? (
            <select
              name="classId"
              value={bulkEnrollmentClass}
              aria-label="Choose class to find students without a section"
              onChange={(event) => {
                const classId = event.target.value;
                setBulkEnrollmentClass(classId);
                const availableSections = data.sections.filter((section) =>
                  section.campus_id === bulkEnrollmentCampus && section.class_id === classId,
                );
                const sectionA = availableSections.find((section) =>
                  section.name.trim().toLowerCase() === "a" ||
                  /(?:^|[\s—-])section\s+a$/i.test(section.name.trim()),
                );
                setBulkEnrollmentSection((sectionA ?? availableSections[0])?.id ?? "");
                setSelectedStudentIds([]);
                setStudents([]);
                setTotal(0);
                const query = new URLSearchParams({directory: "unsectioned", campusId: bulkEnrollmentCampus, classId});
                if (searchInput.trim()) query.set("search", searchInput.trim());
                setFilterQuery(query.toString());
                setPage(1);
                void load(query);
              }}
            >
              <option value="">Choose class</option>
              {data.classes.filter((c) => !c.campus_id || c.campus_id === bulkEnrollmentCampus).map((c) => (
                <option value={c.id} key={c.id}>{classLabel(c)}</option>
              ))}
            </select>
          ) : <select name="classId">
            <option value="">All classes</option>
            {data.classes.map((c) => (
              <option value={c.id} key={c.id}>
                {classLabel(c)}
              </option>
            ))}
          </select>}
          {directoryView === "unsectioned" && (
            <select
              value={bulkEnrollmentSection}
              aria-label="Choose section for selected students"
              disabled={!bulkEnrollmentClass}
              onChange={(event) => setBulkEnrollmentSection(event.target.value)}
            >
              <option value="">Choose section</option>
              {data.sections.filter((section) =>
                section.campus_id === bulkEnrollmentCampus && section.class_id === bulkEnrollmentClass,
              ).map((section) => <option value={section.id} key={section.id}>{section.name}</option>)}
            </select>
          )}
          {directoryView === "current" ? (
            <select name="status" aria-label="Student status">
              <option value="">All record statuses</option>
              <option value="active">Active</option>
              <option value="applicant">Applicant</option>
              <option value="withdrawn">Withdrawn</option>
              <option value="transferred">Transferred</option>
              <option value="graduated">Graduated</option>
            </select>
          ) : (
            <input type="hidden" name="status" value={directoryView === "archived" ? "archived" : "active"} />
          )}
          <select name="gender" aria-label="Student gender">
            <option value="">All genders</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
            <option value="other">Other</option>
          </select>
          <button disabled={busy}>{busy ? "Searching…" : "Search"}</button>
        </form>
        {selectedStudentIds.length > 0 && (
          <div className="student-selection-toolbar" role="status">
            <div>
              <strong>{selectedStudentIds.length} selected</strong>
              <small>Selections remain while you move between pages.</small>
            </div>
            <button type="button" onClick={() => setSelectedStudentIds([])}>
              Clear selection
            </button>
            <a
              className="student-print-id"
              target="_blank"
              rel="noreferrer"
              href={`/api/students/id-cards?ids=${encodeURIComponent(selectedStudentIds.join(","))}`}
            >
              🪪 Print ID cards
            </a>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setBulkEnrollmentError("");
                setBulkEnrollmentOpen(true);
              }}
            >
              🎓 Enrol selected
            </button>
          </div>
        )}
        {directoryView === "unsectioned" && !bulkEnrollmentClass ? (
          <div className="directory-search-empty" role="status"><h3>Choose a class</h3><p>Select a class above to list its currently enrolled students who have no section assigned.</p></div>
        ) : directoryView !== "unsectioned" && !browsing && !searchInput.trim() ? (
          <div className="directory-search-empty" role="status"><h3>Search for a student</h3><p>Click the search box to browse students, or type a name or admission number.</p></div>
        ) : resultsFor !== searchInput.trim() ? (
          <p className="directory-search-empty" role="status">{busy ? "Loading students…" : "Choose Search to load students."}</p>
        ) : <><div className="student-table">
          <div className="student-row student-head">
            <span className="student-select-cell">
              <input
                type="checkbox"
                aria-label="Select all visible students"
                checked={
                  students.some((s) => s.enrollment_status !== "archived") &&
                  students
                    .filter((s) => s.enrollment_status !== "archived")
                    .every((s) => selectedStudentIds.includes(s.id))
                }
                onChange={toggleVisibleSelection}
              />
            </span>
            <span>Student</span>
            <span>Admission no.</span>
            <span>Campus</span>
            <span>Class / Section</span>
            <span>Status</span>
            <span>Actions</span>
          </div>
          {students.length ? (
            students.map((student) => (
              <div className="student-row" key={student.id}>
                <span className="student-select-cell">
                  <input
                    type="checkbox"
                    aria-label={`Select ${student.first_name} ${student.last_name ?? ""}`.trim()}
                    checked={selectedStudentIds.includes(student.id)}
                    disabled={student.enrollment_status === "archived"}
                    onChange={() => toggleStudentSelection(student.id)}
                  />
                </span>
                <span className="student-person">
                  <b>
                    {student.photo_asset_id ? (
                      <img
                        src={`/api/assets/${student.photo_asset_id}?preview=1`}
                        alt={`${student.first_name} ${student.last_name ?? ""}`.trim()}
                      />
                    ) : (
                      initials(student.first_name, student.last_name)
                    )}
                  </b>
                  <span>
                    <strong>
                      {student.first_name} {student.last_name ?? ""}
                    </strong>
                    <small>
                      {student.gender ?? "Not specified"}
                      {student.date_of_birth
                        ? ` · ${student.date_of_birth}`
                        : ""}
                    </small>
                  </span>
                </span>
                <span>
                  <strong>{student.admission_number}</strong>
                  <small>
                    {student.admitted_on
                      ? `Admitted ${student.admitted_on}`
                      : "Admission date pending"}
                  </small>
                </span>
                <span>{student.campus_name}</span>
                <span>
                  <strong>{placementLabel(student)}</strong>
                  <small>{student.section_name ?? "No section"}</small>
                </span>
                <b className={`student-status ${student.enrollment_status}`}>
                  {student.enrollment_status}
                </b>
                <span className="student-actions">
                  <button
                    type="button"
                    title="View student"
                    aria-label={`View ${student.first_name}`}
                    onClick={() => openProfile(student.id)}
                  >
                    👁️
                  </button>
                  <button
                    type="button"
                    title="Manage class enrollment"
                    aria-label={`Manage enrollment for ${student.first_name}`}
                    onClick={() => openProfile(student.id, false, "enrollment")}
                  >
                    🎓
                  </button>
                  <button
                    type="button"
                    title="Edit student"
                    aria-label={`Edit ${student.first_name}`}
                    onClick={() => openProfile(student.id, true)}
                  >
                    ✏️
                  </button>
                  {student.enrollment_status !== "archived" && (
                    <a
                      className="student-action-link"
                      title="Print student ID card"
                      aria-label={`Print ID card for ${student.first_name}`}
                      target="_blank"
                      rel="noreferrer"
                      href={`/api/students/id-cards?ids=${encodeURIComponent(student.id)}`}
                    >
                      🪪
                    </a>
                  )}
                  {student.enrollment_status === "archived" ? (
                    <button
                      type="button"
                      title="Restore student"
                      aria-label={`Restore ${student.first_name}`}
                      disabled={busy}
                      onClick={() =>
                        setStatusAction({
                          studentId: student.id,
                          studentName:
                            `${student.first_name} ${student.last_name ?? ""}`.trim(),
                          action: "restore",
                        })
                      }
                    >
                      ↩️
                    </button>
                  ) : (
                    <button
                      type="button"
                      title="Archive student"
                      aria-label={`Archive ${student.first_name}`}
                      disabled={busy}
                      onClick={() =>
                        setStatusAction({
                          studentId: student.id,
                          studentName:
                            `${student.first_name} ${student.last_name ?? ""}`.trim(),
                          action: "archive",
                        })
                      }
                    >
                      📦
                    </button>
                  )}
                </span>
              </div>
            ))
          ) : (
            <div className="student-empty">
              <span>🎓</span>
              <h3>
              {directoryView === "archived"
                  ? "No archived students"
                  : directoryView === "unsectioned"
                    ? "No students in this class are waiting for a section"
                  : "No matching non-archived students"}
              </h3>
              <p>
                {directoryView === "archived"
                  ? "Archived students will appear here and can be restored."
                  : directoryView === "unsectioned"
                    ? "Choose another class or adjust the search."
                  : "Adjust filters or add the first student."}
              </p>
            </div>
          )}
        </div>
        <footer className="student-pagination">
          <span>
            Showing {students.length} of {total} students
          </span>
          <div>
            <button
              disabled={page <= 1 || busy}
              onClick={() => {
                const q = new URLSearchParams(filterQuery);
                q.set("page", String(page - 1));
                load(q);
              }}
            >
              Previous
            </button>
            <b>
              Page {page} of {pages}
            </b>
            <button
              disabled={page >= pages || busy}
              onClick={() => {
                const q = new URLSearchParams(filterQuery);
                q.set("page", String(page + 1));
                load(q);
              }}
            >
              Next
            </button>
          </div>
        </footer></>}
      </section>}
      {bulkEnrollmentOpen && (
        <div
          className="student-modal-overlay"
          role="presentation"
          onMouseDown={() => setBulkEnrollmentOpen(false)}
        >
          <form
            className="student-modal bulk-enrollment-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-enrollment-title"
            onSubmit={bulkEnroll}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <input type="hidden" name="campusId" value={bulkEnrollmentCampus} />
            <input type="hidden" name="classId" value={bulkEnrollmentClass} />
            <input type="hidden" name="sectionId" value={bulkEnrollmentSection} />
            <header className="student-modal-header">
              <div>
                <span className="student-modal-kicker">Bulk placement</span>
                <h2 id="bulk-enrollment-title">Enrol selected students</h2>
                <p>{selectedStudentIds.length} student records selected</p>
              </div>
              <button
                type="button"
                className="student-modal-close"
                aria-label="Close bulk enrollment"
                onClick={() => setBulkEnrollmentOpen(false)}
              >
                ×
              </button>
            </header>
            <div className="student-modal-scroll bulk-enrollment-fields">
              <p className="bulk-enrollment-note">
                Placement target: {data.campuses.find((campus) => campus.id === bulkEnrollmentCampus)?.name ?? "Campus"} · {data.classes.find((schoolClass) => schoolClass.id === bulkEnrollmentClass) ? classLabel(data.classes.find((schoolClass) => schoolClass.id === bulkEnrollmentClass)!) : "Class"} · {data.sections.find((section) => section.id === bulkEnrollmentSection)?.name ?? "No section"}.
                This immediately makes the students available to attendance, timetable, examinations, fees and promotions.
              </p>
              {bulkEnrollmentError && (
                <p className="profile-feedback error wide" role="alert">
                  ! {bulkEnrollmentError}
                </p>
              )}
              <label>
                Academic year
                <select
                  name="academicYearId"
                  defaultValue={
                    data.academicYears.find((year) => year.is_current)?.id ?? ""
                  }
                  required
                >
                  <option value="">Select academic year</option>
                  {data.academicYears.map((year) => (
                    <option value={year.id} key={year.id}>
                      {year.name}{year.is_current ? " · Current" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Effective date
                <input
                  name="effectiveOn"
                  type="date"
                  defaultValue={new Date().toISOString().slice(0, 10)}
                  required
                />
              </label>
              <label className="wide">
                Reason
                <input
                  name="reason"
                  defaultValue="Bulk class enrollment"
                  maxLength={300}
                  required
                />
              </label>
              <label className="wide">
                Notes (optional)
                <textarea name="notes" rows={3} maxLength={1000} />
              </label>
            </div>
            <footer className="student-create-actions">
              <button type="button" onClick={() => setBulkEnrollmentOpen(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="primary"
                disabled={busy || !bulkEnrollmentClass || !bulkEnrollmentSection}
              >
                {busy ? "Enrolling…" : `Enrol ${selectedStudentIds.length} students`}
              </button>
            </footer>
          </form>
        </div>
      )}
      {statusAction && (
        <div
          className="student-modal-overlay"
          role="presentation"
          onMouseDown={() => setStatusAction(null)}
        >
          <section
            className="student-modal student-confirm-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="student-status-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header className="student-modal-header">
              <div>
                <span className="student-modal-kicker">Confirm change</span>
                <h2 id="student-status-title">
                  {statusAction.action === "archive"
                    ? "Archive student"
                    : "Restore student"}
                </h2>
              </div>
              <button
                type="button"
                className="student-modal-close"
                aria-label="Close confirmation window"
                onClick={() => setStatusAction(null)}
              >
                ×
              </button>
            </header>
            <div className="student-confirm-body">
              <span>{statusAction.action === "archive" ? "📦" : "↩️"}</span>
              <div>
                <strong>{statusAction.studentName}</strong>
                <p>
                  {statusAction.action === "archive"
                    ? "This removes the student from active lists while keeping all historical information."
                    : "This returns the student to the active directory."}
                </p>
              </div>
            </div>
            <footer className="student-create-actions">
              <button type="button" onClick={() => setStatusAction(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() =>
                  change(statusAction.studentId, statusAction.action)
                }
              >
                {busy
                  ? "Updating…"
                  : statusAction.action === "archive"
                    ? "Archive student"
                    : "Restore student"}
              </button>
            </footer>
          </section>
        </div>
      )}
      {profile && s && (
        <div
          className="profile-overlay"
          role="presentation"
          onMouseDown={() => setProfile(null)}
        >
          <section
            className="profile-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="student-profile-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header className="profile-hero">
              <div className="profile-avatar">
                {s.photo_asset_id ? (
                  <img
                    src={`/api/assets/${s.photo_asset_id}?preview=1`}
                    alt={`${s.first_name} ${s.last_name ?? ""}`.trim()}
                  />
                ) : (
                  initials(s.first_name, s.last_name)
                )}
              </div>
              <div>
                <span>{s.admission_number}</span>
                <h2 id="student-profile-title">
                  {editing ? "Edit student" : "Student profile"} ·{" "}
                  {s.first_name} {s.last_name ?? ""}
                </h2>
                <p>
                  {s.campus_name} ·{" "}
                  {profile.enrollments[0]
                    ? placementLabel(profile.enrollments[0])
                    : "Class not assigned"} ·{" "}
                  {s.enrollment_status}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close student profile"
                onClick={() => setProfile(null)}
              >
                ×
              </button>
            </header>
            <nav className="profile-tabs" aria-label="Student profile sections">
              {[
                ["overview", "Overview"],
                ["guardians", "Guardians & family"],
                ["enrollment", "Enrollment"],
                ["documents", "Documents"],
                ["activity", "Activity"],
                ["imported", "Imported history"],
              ].map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  className={tab === key ? "active" : ""}
                  aria-pressed={tab === key}
                  onClick={() => {
                    setTab(key);
                    setProfileMessage(null);
                  }}
                >
                  {label}
                </button>
              ))}
            </nav>
            {profileMessage && (
              <p
                className={`profile-feedback ${profileMessage.type}`}
                role={profileMessage.type === "error" ? "alert" : "status"}
              >
                {profileMessage.type === "success" ? "✓" : "!"}{" "}
                {profileMessage.text}
              </p>
            )}
            <div className="profile-scroll-area" key={tab}>
              {tab === "imported" && <HistoricalRecordsPanel kind="student" personId={profile.student.id}/>}
              {tab === "overview" && profile.familyContact && <details className="student-admission-details"><summary>Parent-provided contact details</summary><p>These details were supplied by a linked guardian and are separate from the official school record.</p><dl><div><dt>Mobile number</dt><dd>{profile.familyContact.phone || "Not provided"}</dd></div><div><dt>Email</dt><dd>{profile.familyContact.email || "Not provided"}</dd></div><div><dt>Home address</dt><dd style={{whiteSpace:"pre-wrap"}}>{profile.familyContact.home_address || "Not provided"}</dd></div></dl></details>}
              {tab === "overview" && s?.admission_details_json && <details className="student-admission-details"><summary>Admission registration details</summary><dl>{Object.entries(JSON.parse(s.admission_details_json || "{}")).filter(([,value])=>value).map(([key,value])=><div key={key}><dt>{key.replace(/([A-Z])/g," $1")}</dt><dd>{String(value)}</dd></div>)}</dl></details>}
              {tab === "overview" && (
                <form className="profile-form" onSubmit={saveProfile}>
                  <div className="profile-section-title">
                    <div>
                      <h3>Personal, demographic and contact information</h3>
                      <p>School-isolated data protected by role permissions.</p>
                    </div>
                    <button type="button" onClick={() => setEditing((v) => !v)}>
                      {editing ? "Cancel editing" : "✏️ Edit profile"}
                    </button>
                  </div>
                  <fieldset disabled={!editing}>
                    <div className="profile-fields">
                      {input("admissionNumber", "Admission number")}
                      <p className="profile-wide">Changing this number keeps the student’s enrollment, fees and account links. Existing login usernames remain unchanged.</p>
                      {input("preferredName", "Preferred name")}
                      {input("nationality", "Nationality")}
                      {input("religion", "Religion")}
                      {input("bloodGroup", "Blood group")}
                      {input("nationalId", "National ID / B-Form")}
                      {input("placeOfBirth", "Place of birth")}
                      {input("motherTongue", "Mother tongue")}
                      {input("motherOccupation", "Mother occupation")}
                      {input("domicileDistrict", "Domicile district")}
                      {input("identityMark", "Identification mark", true)}
                      {input("phone", "Student phone")}
                      {input("email", "Student email")}
                      {input("addressLine1", "Address", true)}
                      {input("addressLine2", "Address line 2", true)}
                      {input("city", "City")}
                      {input("province", "Province")}
                      {input("postalCode", "Postal code")}
                    </div>
                    <h3>Emergency, health and accessibility</h3>
                    <div className="profile-fields">
                      {input("emergencyContactName", "Emergency contact")}
                      {input("emergencyContactRelation", "Relationship")}
                      {input("emergencyContactPhone", "Emergency phone")}
                      {input("doctorName", "Doctor name")}
                      {input("doctorPhone", "Doctor phone")}
                      {input("allergies", "Allergies", true)}
                      {input(
                        "dietaryRequirements",
                        "Dietary requirements",
                        true,
                      )}
                      {input("specialNeeds", "Special educational needs", true)}
                      {input(
                        "accessibilityNotes",
                        "Accessibility support",
                        true,
                      )}
                      {input("vaccinationNotes", "Vaccination notes", true)}
                      {input("medicalNotes", "Medical notes", true)}
                    </div>
                    <h3>Admission, fees, previous school and internal notes</h3>
                    <div className="profile-fields">
                      {input("admissionCategory", "Admission category")}
                      {input("admissionSource", "Admission source")}
                      {input(
                        "previousAdmissionNumber",
                        "Previous admission number",
                      )}
                      {s?.fee_managed_by_package?<label>Monthly fee (from active fee package)<input readOnly value={s.monthly_fee||"0"}/><small>Change services or concessions in Fees.</small></label>:input("monthlyFee", "Monthly fee (Rs.)")}
                      {admissionExtraFields.map(key=><label key={key}>{key.replace(/([A-Z])/g," $1")}<input name={"admission_"+key} defaultValue={JSON.parse(s?.admission_details_json||"{}")[key]||""}/></label>)}
                      {input("openingBalanceDue", "Opening balance due (Rs.)")}
                      {input("previousSchool", "Previous school", true)}
                      {input("previousClass", "Previous class")}
                      {input("profileNotes", "Profile notes", true)}
                    </div>
                  </fieldset>
                  {editing && (
                    <div className="profile-actions">
                      <button disabled={busy}>
                        {busy ? "Saving…" : "Save profile"}
                      </button>
                    </div>
                  )}
                </form>
              )}
              {tab === "enrollment" && (
                <div className="profile-content enrollment-layout">
                  <div>
                    <div className="profile-section-title">
                      <div>
                        <h3>Academic enrollment history</h3>
                        <p>
                          Active placement feeds attendance, timetable,
                          examinations, fees and promotions.
                        </p>
                      </div>
                    </div>
                    <div className="profile-list">
                      {profile.enrollments.map((e) => (
                        <article key={e.id}>
                          <span>🎓</span>
                          <div>
                            <strong>
                              {e.academic_year} · {placementLabel(e)}
                              {e.section_name ? ` / ${e.section_name}` : ""}
                            </strong>
                            <small>
                              {e.campus_name} · Roll no. {e.roll_number ?? "—"}{" "}
                              · {e.enrolled_on ?? "Date pending"}
                            </small>
                          </div>
                          <b>{e.status}</b>
                        </article>
                      ))}
                    </div>
                    <h3 className="timeline-title">Lifecycle events</h3>
                    <div className="enrollment-timeline">
                      {profile.enrollmentEvents.length ? (
                        profile.enrollmentEvents.map((e) => (
                          <article key={e.id}>
                            <i />
                            <div>
                              <strong>{e.event_type}</strong>
                              <small>
                                {e.effective_on} · {e.performed_by ?? "System"}
                              </small>
                              <p>
                                {e.from_class || e.from_campus
                                  ? `${e.from_class ?? ""} ${e.from_campus ?? ""} → `
                                  : ""}
                                {e.to_class ?? ""} {e.to_campus ?? ""}
                              </p>
                              {e.reason ? <em>{e.reason}</em> : null}
                            </div>
                          </article>
                        ))
                      ) : (
                        <p className="profile-empty">
                          No lifecycle events recorded yet.
                        </p>
                      )}
                    </div>
                  </div>
                  <form className="enrollment-form" onSubmit={enrollmentAction}>
                    <h3>Place or update enrollment</h3>
                    <label>
                      Action
                      <select name="action" required>
                        <option value="place">Place / enroll</option>
                        <option value="promote">Promote</option>
                        <option value="transfer">
                          Transfer campus or class
                        </option>
                        <option value="withdraw">Withdraw</option>
                        <option value="graduate">Graduate</option>
                      </select>
                    </label>
                    <label>
                      Academic year
                      <select
                        name="academicYearId"
                        defaultValue={
                          profile.enrollments.find((e) => e.status === "active")
                            ?.academic_year_id ??
                          data.academicYears.find((y) => y.is_current)?.id ??
                          ""
                        }
                        required
                      >
                        <option value="">Select year</option>
                        {data.academicYears.map((y) => (
                          <option value={y.id} key={y.id}>
                            {y.name}
                            {y.is_current ? " · Current" : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Campus
                      <select
                        name="campusId"
                        value={enrollmentCampus}
                        onChange={(event) => {
                          setEnrollmentCampus(event.target.value);
                          setEnrollmentClass("");
                        }}
                        required
                      >
                        <option value="">Select campus</option>
                        {data.campuses.map((c) => (
                          <option value={c.id} key={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Class
                      <select
                        name="classId"
                        value={enrollmentClass}
                        onChange={(event) =>
                          setEnrollmentClass(event.target.value)
                        }
                        required
                      >
                        <option value="">Select class</option>
                        {(data.transferPlacement?.classes ?? data.classes)
                          .filter(
                            (c) =>
                              !c.campus_id || c.campus_id === enrollmentCampus,
                          )
                          .map((c) => (
                            <option value={c.id} key={c.id}>
                              {classLabel(c)}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Section
                      <select
                        name="sectionId"
                        defaultValue={
                          profile.enrollments.find((e) => e.status === "active")
                            ?.section_id ?? ""
                        }
                      >
                        <option value="">No section</option>
                        {(data.transferPlacement?.sections ?? data.sections)
                          .filter(
                            (section) =>
                              section.campus_id === enrollmentCampus &&
                              section.class_id === enrollmentClass,
                          )
                          .map((section) => (
                            <option value={section.id} key={section.id}>
                              {section.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Roll number
                      <input
                        name="rollNumber"
                        defaultValue={
                          profile.enrollments.find((e) => e.status === "active")
                            ?.roll_number ?? ""
                        }
                      />
                    </label>
                    <label>
                      Effective date
                      <input
                        name="effectiveOn"
                        type="date"
                        required
                        defaultValue={new Date().toISOString().slice(0, 10)}
                      />
                    </label>
                    <label>
                      Reason
                      <input
                        name="reason"
                        placeholder="Reason for this change"
                      />
                    </label>
                    <label>
                      Notes
                      <textarea name="notes" rows={3} />
                    </label>
                    <button disabled={busy}>
                      {busy ? "Saving…" : "Save enrollment"}
                    </button>
                    <small>
                      Once saved, this student is immediately available to class
                      attendance and all class-based modules. Withdrawal and
                      graduation close the active placement.
                    </small>
                  </form>
                </div>
              )}
              {tab === "guardians" && (
                <div className="profile-content guardian-layout">
                  <div className="guardian-list">
                    <div className="profile-section-title">
                      <div>
                        <h3>Guardians and family account</h3>
                        <p>
                          One guardian can be connected to multiple children in
                          the same school.
                        </p>
                      </div>
                    </div>
                    {profile.guardians.length ? (
                      profile.guardians.map((g) => (
                        <article className="guardian-card" key={g.id}>
                          <span className="guardian-avatar">
                            {initials(g.first_name, g.last_name)}
                          </span>
                          <div className="guardian-main">
                            <header>
                              <div>
                                <strong>
                                  {g.first_name} {g.last_name ?? ""}
                                </strong>
                                <small>
                                  {g.relationship}
                                  {g.is_primary ? " · Primary guardian" : ""}
                                </small>
                              </div>
                              <button
                                type="button"
                                onClick={() => unlinkGuardian(g.id)}
                              >
                                Unlink
                              </button>
                            </header>
                            <div className="guardian-contact">
                              {g.primary_phone && <span>📱 {g.primary_phone}</span>}
                              {g.national_id && <span>CNIC: {g.national_id}</span>}
                              {g.email && <span>✉️ {g.email}</span>}
                            </div>
                            {g.details_json && (
                              <details>
                                <summary>Additional guardian details</summary>
                                {Object.entries(JSON.parse(g.details_json)).filter(([, value]) => value).map(([key, value]) => (
                                  <p key={key}>{key.replace(/([A-Z])/g, " $1")}: {String(value)}</p>
                                ))}
                              </details>
                            )}
                            <p>
                              👨‍👩‍👧‍👦 {g.family_name ?? "Family account pending"}
                              {g.family_code ? ` · ${g.family_code}` : ""}
                            </p>
                            <p>
                              Children:{" "}
                              {g.linked_children ??
                                `${s.first_name} ${s.last_name ?? ""}`}
                            </p>
                            <div className="guardian-tags">
                              {g.legal_guardian ? <b>Legal guardian</b> : null}
                              {g.pickup_authorized ? (
                                <b>Pickup allowed</b>
                              ) : null}
                              {g.receives_academic ? (
                                <b>Academic notices</b>
                              ) : null}
                              {g.receives_financial ? <b>Fee notices</b> : null}
                            </div>
                          </div>
                        </article>
                      ))
                    ) : (
                      <p className="profile-empty">No guardians linked yet.</p>
                    )}
                  </div>
                  <form className="guardian-form" onSubmit={addGuardian}>
                    <h3>Add or link guardian</h3>
                    <label>
                      Find an existing guardian
                      <input type="search" value={guardianSearch} onChange={event=>setGuardianSearch(event.target.value)} placeholder="Search by name, CNIC or phone" />
                    </label>
                    {(guardianSearch.trim().length>=2?guardianResults:profile.availableGuardians).length ? (
                      <label>
                        Link an existing guardian
                        <select name="guardianId">
                          <option value="">Create a new guardian</option>
                          {(guardianSearch.trim().length>=2?guardianResults:profile.availableGuardians).map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.first_name} {g.last_name ?? ""} ·{" "}
                              {g.primary_phone}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : guardianSearch.trim().length>=2?<p className="profile-empty">No matching unlinked guardian was found.</p>:null}
                    <div className="guardian-new-fields">
                      <label>
                        First name
                        <input name="firstName" />
                      </label>
                      <label>
                        Last name
                        <input name="lastName" />
                      </label>
                      <label>
                        Primary phone
                        <input name="primaryPhone" />
                      </label>
                      <label>
                        Email
                        <input name="email" type="email" />
                      </label>
                      <label>
                        Occupation
                        <input name="occupation" />
                      </label>
                      <label>
                        Family name
                        <input
                          name="familyName"
                          placeholder="e.g. Hussain Family"
                        />
                      </label>
                    </div>
                    <label>
                      Relationship
                      <select name="relationship" required>
                        <option value="">Select</option>
                        <option>Father</option>
                        <option>Mother</option>
                        <option>Guardian</option>
                        <option>Grandparent</option>
                        <option>Sibling</option>
                        <option>Other</option>
                      </select>
                    </label>
                    <div className="guardian-checks">
                      <label>
                        <input type="checkbox" name="isPrimary" /> Primary
                        guardian
                      </label>
                      <label>
                        <input type="checkbox" name="legalGuardian" /> Legal
                        guardian
                      </label>
                      <label>
                        <input type="checkbox" name="livesWithStudent" /> Lives
                        with student
                      </label>
                      <label>
                        <input type="checkbox" name="pickupAuthorized" /> Pickup
                        authorized
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          name="receivesAcademic"
                          defaultChecked
                        />{" "}
                        Academic notices
                      </label>
                      <label>
                        <input type="checkbox" name="receivesFinancial" /> Fee
                        notices
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          name="communicationOptIn"
                          defaultChecked
                        />{" "}
                        Communication consent
                      </label>
                    </div>
                    <button disabled={busy}>
                      {busy ? "Saving…" : "Save guardian"}
                    </button>
                  </form>
                </div>
              )}
              {tab === "documents" && (
                <div className="profile-content profile-doc-grid">
                  <form className="profile-upload" onSubmit={upload}>
                    <h3>Upload student file</h3>
                    <label>
                      File type
                      <select name="kind">
                        <option value="document">
                          Document or certificate
                        </option>
                        <option value="photo">Student photograph</option>
                      </select>
                    </label>
                    <label>
                      Category
                      <select name="documentType">
                        <option value="admission_form">Admission form</option>
                        <option value="birth_certificate">
                          Birth certificate
                        </option>
                        <option value="previous_result">Previous result</option>
                        <option value="transfer_certificate">
                          Transfer certificate
                        </option>
                        <option value="medical">Medical record</option>
                        <option value="signed_disclaimer">Signed disclaimer</option>
                        <option value="permission_slip">Permission slip</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                    <label>
                      Title
                      <input
                        name="title"
                        placeholder="Uses the file name when blank"
                      />
                    </label>
                    <div className="document-dates">
                      <label>
                        Issued on
                        <input name="issuedOn" type="date" />
                      </label>
                      <label>
                        Expires on
                        <input name="expiresOn" type="date" />
                      </label>
                    </div>
                    <label className="document-required">
                      <input name="isRequired" type="checkbox" /> Required
                      admission document
                    </label>
                    <label>
                      File
                      <input
                        name="file"
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,application/pdf,image/png,image/jpeg,image/webp,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                        required
                      />
                    </label>
                    <small className="upload-help">
                      PDF, PNG, JPG, WebP, DOC or DOCX · Maximum 10 MB
                    </small>
                    <button disabled={busy}>
                      {busy ? "Uploading securely…" : "Upload securely"}
                    </button>
                  </form>
                  <div className="document-list">
                    <h3>Document register</h3>
                    {profile.documents.length ? (
                      profile.documents.map((d) => {
                        const expired =
                          d.expires_on &&
                          d.expires_on < new Date().toISOString().slice(0, 10);
                        return (
                          <article
                            className={`document-card ${d.status}`}
                            key={d.id}
                          >
                            <span>
                              {d.content_type === "application/pdf"
                                ? "📄"
                                : d.content_type.startsWith("image/")
                                  ? "🖼️"
                                  : "📝"}
                            </span>
                            <div>
                              <header>
                                <strong>{d.title}</strong>
                                <b
                                  className={`document-state ${expired ? "expired" : d.verification_status}`}
                                >
                                  {expired ? "Expired" : d.verification_status}
                                </b>
                              </header>
                              <small>
                                {d.document_type.replaceAll("_", " ")} ·{" "}
                                {Math.ceil(d.size_bytes / 1024)} KB · Version{" "}
                                {d.version}
                                {d.is_required ? " · Required" : ""}
                              </small>
                              <p>
                                {d.issued_on
                                  ? `Issued ${d.issued_on}`
                                  : "Issue date not set"}
                                {d.expires_on
                                  ? ` · Expires ${d.expires_on}`
                                  : ""}
                              </p>
                              <div className="document-actions">
                                <a href={`/api/assets/${d.asset_id}`}>
                                  Download
                                </a>
                                {d.status === "active" &&
                                d.verification_status !== "verified" ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      documentAction(d.id, "verify")
                                    }
                                  >
                                    Verify
                                  </button>
                                ) : null}
                                {d.status === "active" &&
                                d.verification_status !== "rejected" ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      documentAction(d.id, "reject")
                                    }
                                  >
                                    Reject
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() =>
                                    documentAction(
                                      d.id,
                                      d.status === "archived"
                                        ? "restore"
                                        : "archive",
                                    )
                                  }
                                >
                                  {d.status === "archived"
                                    ? "Restore"
                                    : "Archive"}
                                </button>
                              </div>
                            </div>
                          </article>
                        );
                      })
                    ) : (
                      <p className="profile-empty">No documents uploaded.</p>
                    )}
                  </div>
                </div>
              )}
              {tab === "activity" && (
                <ProfileList
                  title="Student profile activity"
                  empty="No profile activity yet."
                >
                  {profile.activity.map((a) => (
                    <article key={a.id}>
                      <span>🛡️</span>
                      <div>
                        <strong>{a.action.replaceAll(".", " ")}</strong>
                        <small>
                          {a.actor_name ?? "System"} ·{" "}
                          {new Date(a.created_at).toLocaleString()}
                        </small>
                      </div>
                      <b>{a.outcome}</b>
                    </article>
                  ))}
                </ProfileList>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function ProfileList({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: ReactNode[];
}) {
  return (
    <div className="profile-content">
      <div className="profile-section-title">
        <div>
          <h3>{title}</h3>
          <p>Protected history for this student record.</p>
        </div>
      </div>
      <div className="profile-list">
        {children.length ? children : <p className="profile-empty">{empty}</p>}
      </div>
    </div>
  );
}
