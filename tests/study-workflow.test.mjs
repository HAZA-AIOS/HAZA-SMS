import * as zip from "fflate";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { setup } from "./support/assessment-fixture.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const site = "https://school.test";
const studentPage = "%PDF-1.4\nStudent practice: explain one fraction.\n%%EOF";
const teacherPage = "%PDF-1.4\nPrivate model response for the teacher.\n%%EOF";
const solution = "%PDF-1.4\nMy submitted answer.\n%%EOF";
const pdf = (text, name) => new File([text], name, { type: "application/pdf" });
const originHeaders = { origin: site, "sec-fetch-site": "same-origin" };

function multipart(path, fields, headers = originHeaders) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return new Request(site + path, { method: "POST", headers, body });
}
function postJson(path, body) {
  return new Request(site + path, {
    method: "POST",
    headers: { ...originHeaders, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
async function successful(response) {
  assert.ok(response.ok, "HTTP " + response.status + " " + await response.clone().text());
  return response;
}
async function json(response) {
  return (await successful(response)).json();
}
function denied(response) {
  assert.ok([401, 403, 404].includes(response.status), "HTTP " + response.status);
}

function fixture() {
  const t = setup();
  t.sql.exec(`
    INSERT INTO grade_levels(id,organization_id,name,code) VALUES('g3','org','Grade 3','G3');
    UPDATE classes SET grade_level_id='g3',academic_year_id='year' WHERE id='class';
    UPDATE enrollments SET class_id='class' WHERE student_id='peer';
    UPDATE academic_years SET status='active',is_current=1 WHERE id='year';
    INSERT INTO users(id,email,display_name) VALUES
        ('manager','manager@example.test','Manager'),('guardian-user','family@example.test','Guardian'),
        ('student-user','student@example.test','Student'),('peer-user','peer@example.test','Peer');
    INSERT INTO guardians(id,organization_id,first_name,primary_phone,status)
      VALUES('guardian','org','Guardian','000000','active');
    INSERT INTO student_guardians(student_id,guardian_id,relationship,receives_academic,receives_financial)
      VALUES('student','guardian','Parent',1,1),('peer','guardian','Parent',0,1);
  `);
  const bucket = new Map();
  t.env.BUCKET = {
    async put(key, input) { bucket.set(key, new Uint8Array(await new Response(input).arrayBuffer())); },
    async get(key) {
      const bytes = bucket.get(key);
      return bytes ? { body: new Response(bytes).body, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer } : null;
    },
    async delete(key) { bucket.delete(key); },
  };
  // The shared D1 fixture supports numbered parameters. Study queries also bind
  // anonymous parameters, so normalize those before preparing each statement.
  const prepare = t.env.DB.prepare;
  t.env.DB.prepare = (query) => {
    let last = 0;
    return prepare(query.replace(/\?(\d*)/g, (_match, index) => {
      if (index) { last = Math.max(last, Number(index)); return "?" + index; }
      return "?" + (++last);
    }));
  };
  const permissions = {
    manager: ["assignments.view","assignments.manage","learning.view","learning.manage","portal.view","assets.download"],
    teacher: ["assignments.view","assignments.manage","learning.view","portal.view","assets.download"],
    student: ["assignments.view","learning.view","portal.view"],
    guardian: ["assignments.view","learning.view","portal.view"],
  };
  let signedIn = true;
  function act(role, id) {
    signedIn = Boolean(role);
    if (!role) return;
    t.setAuth({
      userId: role === "student" ? id + "-user" : role === "guardian" ? "guardian-user" : role,
      permissions: new Set(permissions[role]), organizationId: "org",
      organizationWide: role === "manager", identityProvider: "managed",
      linkedStudentId: role === "student" ? id : null, linkedGuardianId: role === "guardian" ? "guardian" : null,
      linkedStaffId: role === "teacher" ? "staff" : null, personalStaff: role === "teacher",
      personalParent: role === "guardian", personalStudent: role === "student",
      activeCampusId: "campus", allowedCampusIds: new Set(["campus"]), campuses: [{id:"campus",name:"Main",isMain:1}],
    });
  }
  const modules = new Map();
  const authorization = {
    authorize: async (p) => signedIn && (!p || t.getAuth().permissions.has(p)) ? t.getAuth() : null,
    canAccessCampus: (a, id) => Boolean(id && (a.organizationWide || a.allowedCampusIds.has(id))),
  };
  function load(path) {
    if (path.endsWith("/lib/authorization.ts")) return authorization;
    if (modules.has(path)) return modules.get(path);
    const code = readFileSync(path, "utf8");
    if (path.endsWith(".json")) return JSON.parse(code);
    const result = {};
    modules.set(path, result);
    const js = ts.transpileModule(code, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
    }}).outputText;
    new Function("require", "exports", js)(name => {
      if (name === "cloudflare:workers") return { env: t.env };
      if (name === "fflate") return zip;
      assert.ok(name.startsWith("."), "Unexpected external dependency " + name);
      return load(resolve(dirname(path), /\.(json|ts)$/.test(name) ? name : name + ".ts"));
    }, result);
    return result;
  }
  const route = (name) => load(resolve(root, "app/api/study", name, "route.ts"));
  return { ...t, act, route };
}

const material = (audience = "students") => ({
  title: "Equivalent fractions", course: "Maths", chapter: "Fractions", skill: "Equal parts",
  level: "Independent", language: "English", gradeId: "g3", campusId: "campus", subjectId: "math",
  audience, pageCount: "1", file: pdf(studentPage,"worksheet.pdf"), key: pdf(teacherPage,"answer-key.pdf"),
});
async function publish(t) {
  t.act("manager");
  const result = await json(await t.route("").POST(multipart("/api/study", material())));
  assert.ok(result.id);
  return result.id;
}
const task = (worksheetId, changes = {}) => ({
  worksheetId, campusId: "campus", academicYearId: "year", classId: "class", sectionId: "",
  subjectId: "math", studentIds: ["student"], target: "students", kind: "assignment",
  instructions: "Solve and show your working.", dueAt: "2031-12-12T10:30:00Z", maxPoints: 10,
  requestId: crypto.randomUUID(), ...changes,
});
const file = (t, id, extra = {}) => t.route("file").GET(new Request(site + "/api/study/file?" + new URLSearchParams({id,...extra})));
const assign = (t, fields) => t.route("assign").POST(postJson("/api/study/assign", fields));
const work = (t, fields) => t.route("work").POST(multipart("/api/study/work", fields));
const history = (t, childId) => t.route("work").GET(new Request(site + "/api/study/work?" + new URLSearchParams(childId ? { childId } : {})));

test("private student worksheets, teacher keys and organization scope are enforced at download", async () => {
  const t = fixture();
  try {
    const id = await publish(t);
    const staffCopy = await json(await t.route("").POST(multipart("/api/study", material("teachers"))));
    const crossSite = multipart("/api/study", material(), {origin:"https://unrelated.test","sec-fetch-site":"cross-site"});
    denied(await t.route("").POST(crossSite));
    t.act("teacher");
    denied(await assign(t,task(staffCopy.id)));
    denied(await assign(t,task(id,{classId:"wrong"})));
    const mixed = await assign(t,task(id,{studentIds:["student","outsider"]}));
    assert.equal(mixed.status,400);
    assert.equal(t.sql.prepare("SELECT count(*) n FROM study_tasks").get().n,0);
    assert.equal(await (await successful(await file(t,id,{key:"1"}))).text(),teacherPage);
    assert.equal(await (await successful(await file(t,staffCopy.id))).text(), studentPage);
    t.act("student","student");
    const copy = await successful(await file(t,id));
    assert.match(copy.headers.get("cache-control"), /private|no-store/);
    assert.equal(await copy.text(), studentPage);
    denied(await file(t,id,{key:"1"}));
    denied(await file(t,staffCopy.id));
    t.act("manager"); t.setAuth({organizationId:"other",activeCampusId:"foreign"});
    denied(await file(t,id));
    t.act(null);
    denied(await file(t,id));
  } finally { t.sql.close(); }
});

test("one worksheet assignment reaches exactly the selected students; release reaches their academic guardian", async () => {
  const t = fixture();
  try {
    const sheet = await publish(t);
    t.act("teacher");
    const fields = task(sheet);
    const { id } = await json(await assign(t,fields));
    assert.ok(id);
    const repeat = await assign(t,fields);
    assert.ok(repeat.ok || repeat.status === 409);
    assert.equal(t.sql.prepare("SELECT count(*) n FROM assignments WHERE kind='assignment'").get().n,1);
    assert.deepEqual(t.sql.prepare("SELECT student_id FROM study_recipients WHERE assignment_id=?").all(id).map(r=>r.student_id),["student"]);
    assert.deepEqual(t.sql.prepare("SELECT student_id FROM assignment_targets WHERE assignment_id=?").all(id).map(r=>r.student_id),["student"]);
    t.act("student","peer");
    const peers = await json(await history(t));
    assert.equal(peers.rows.length,0);
    denied(await work(t,{assignmentId:id,studentId:"student",version:"0",action:"submit",file:pdf(solution,"my-work.pdf")}));
    t.act("student","student");
    const assigned = await json(await history(t));
    assert.equal(assigned.rows.length,1);
    assert.equal(await (await successful(await file(t,sheet,{assignmentId:id}))).text(),studentPage);
    const submission = await json(await work(t,{assignmentId:id,studentId:"student",version:"0",action:"submit",file:pdf(solution,"my-work.pdf")}));
    const responseFile = () => t.route("work/file").GET(new Request(site + "/api/study/work/file?submissionId=" + submission.id + "&childId=student"));
    assert.equal(await (await successful(await responseFile())).text(),solution);
    t.act("student","peer");
    denied(await responseFile());
    t.act("guardian");
    const before = await json(await history(t,"student"));
    assert.equal(before.rows.length,1);
    assert.equal(t.sql.prepare("SELECT count(*) n FROM lms_gradebook_entries WHERE status='published'").get().n,0);
    t.act("teacher");
    await successful(await work(t,{assignmentId:id,studentId:"student",version:"1",action:"release",score:"8",feedback:"Clear working."}));
    const entry=t.sql.prepare("SELECT student_id,raw_score,status FROM lms_gradebook_entries WHERE assignment_id=?").get(id);
    assert.deepEqual({...entry},{student_id:"student",raw_score:8,status:"published"});
    const stale = await work(t,{assignmentId:id,studentId:"student",version:"1",action:"release",score:"4",feedback:"Old tab."});
    assert.equal(stale.status,409);
    t.act("guardian");
    const released = await json(await history(t,"student"));
    assert.equal(released.rows.length,1);
    assert.equal(released.rows[0].score,8);
    assert.equal(await (await successful(await responseFile())).text(),solution);
    const family = await json(await t.route("../parent-workspace").GET(new Request(site + "/api/parent-workspace?studentId=student")));
    assert.ok(family.assignments.some(row => row.id === id));
    assert.ok(family.grades.some(row => row.raw_score === 8 && row.max_points === 10));
    assert.match(JSON.stringify(released.rows[0]),/Clear working/);
    denied(await file(t,sheet,{assignmentId:id,childId:"student",key:"1"}));
    const financeOnly=await history(t,"peer");
    if (financeOnly.ok) assert.equal((await financeOnly.json()).rows.length,0);
    else denied(financeOnly);
    denied(await work(t,{assignmentId:id,studentId:"student",version:"2",action:"release",score:"10",feedback:"Changed."}));
    t.act("teacher");
    await successful(await work(t,{assignmentId:id,studentId:"student",version:"2",action:"return",feedback:"Explain the last step."}));
    t.act("student","student");
    const [returned] = (await json(await history(t))).rows;
    assert.equal(returned.status,"returned");
    assert.equal(returned.score,null);
    await successful(await work(t,{assignmentId:id,studentId:"student",version:"3",action:"submit",file:pdf(solution,"corrected.pdf")}));
    t.act("teacher");
    await successful(await work(t,{assignmentId:id,studentId:"student",version:"4",action:"release",score:"9",feedback:"Correction complete."}));
    assert.deepEqual(t.sql.prepare("SELECT attempt_no FROM assignment_submissions WHERE assignment_id=? ORDER BY attempt_no").all(id).map(r=>r.attempt_no),[1,2]);
    assert.deepEqual(t.sql.prepare("SELECT action FROM study_work_events WHERE assignment_id=? ORDER BY revision").all(id).map(r=>r.action),["submit","release","return","submit","release"]);
    assert.equal(t.sql.prepare("SELECT raw_score FROM lms_gradebook_entries WHERE assignment_id=? AND status='published'").get(id).raw_score,9);
    const log=(child)=>t.route("work").GET(new Request(site+"/api/study/work?"+new URLSearchParams({mode:"history",assignmentId:id,studentId:"student",childId:child})));
    t.act("guardian");
    assert.deepEqual((await json(await log("student"))).events.map(e=>e.action),["release","submit","return","release","submit"]);
    denied(await log("peer"));
  } finally { t.sql.close(); }
});

test("a class homework assignment freezes its roster and supports paper hand-in without marks", async () => {
  const t = fixture();
  try {
    const sheet = await publish(t);
    t.act("teacher");
    const fields = task(sheet,{target:"class",kind:"homework",studentIds:[],maxPoints:null});
    const { id } = await json(await assign(t,fields));
    assert.equal(t.sql.prepare("SELECT count(*) n FROM study_recipients WHERE assignment_id=?").get(id).n,2);
    t.sql.exec(`
      INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name)
        VALUES('later','org','campus','S4','Late arrival');
      INSERT INTO enrollments(id,organization_id,student_id,academic_year_id,campus_id,class_id)
        VALUES('e4','org','later','year','campus','class');
    `);
    t.act("student","later");
    assert.equal((await json(await history(t))).rows.length,0);
    t.act("teacher");
    await successful(await work(t,{action:"paper",assignmentId:id,studentId:"peer",version:"0"}));
    assert.equal(t.sql.prepare("SELECT student_id FROM assignment_submissions WHERE assignment_id=?").get(id).student_id,"peer");
    assert.equal(t.sql.prepare("SELECT count(*) n FROM lms_gradebook_entries WHERE assignment_id=?").get(id).n,0);
    t.act("student","peer");
    assert.equal((await json(await history(t))).rows.length,1);
  } finally { t.sql.close(); }
});

test("a shared school worksheet can be assigned independently at a second campus", async () => {
  const t = fixture();
  try {
    t.sql.exec(`
      INSERT INTO users(id,email,display_name) VALUES('teacher-b','teacher-b@example.test','Second campus teacher');
      INSERT INTO classes(id,organization_id,campus_id,academic_year_id,grade_level_id,name,code)
        VALUES('second-class','org','campus2','year','g3','Second Grade 3','S3');
      INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name)
        VALUES('second','org','campus2','B1','Second');
      INSERT INTO enrollments(id,organization_id,student_id,academic_year_id,campus_id,class_id)
        VALUES('second-en','org','second','year','campus2','second-class');
      INSERT INTO teacher_subject_assignments(id,organization_id,academic_year_id,campus_id,staff_id,subject_id,class_id,assigned_by)
        VALUES('tb','org','year','campus2','staff-b','math','second-class','teacher');
    `);
    t.act("manager");
    t.setAuth({activeCampusId:null,campuses:[{id:"campus",name:"North",isMain:1},{id:"campus2",name:"South",isMain:0}]});
    const shared = await json(await t.route("").POST(multipart("/api/study",{...material(),campusId:""})));
    t.act("teacher");
    const secondTask = task(shared.id,{campusId:"campus2",classId:"second-class",studentIds:["second"]});
    denied(await assign(t,secondTask));
    t.setAuth({userId:"teacher-b",linkedStaffId:"staff-b",activeCampusId:"campus2",allowedCampusIds:new Set(["campus2"]),campuses:[{id:"campus2",name:"South",isMain:0}]});
    const { id } = await json(await assign(t,secondTask));
    t.act("student","second");
    t.setAuth({activeCampusId:"campus2",allowedCampusIds:new Set(["campus2"])});
    const mine = await json(await history(t));
    assert.deepEqual(mine.rows.map(row=>row.assignment_id),[id]);
    t.act("student","student");
    assert.equal((await json(await history(t))).rows.length,0);
  } finally { t.sql.close(); }
});

test("catalog opens on an empty search and paginates, filters and strips teacher keys for students", async()=>{
  const t=fixture();
  try{
    t.act("manager");
    const get=params=>t.route("").GET(new Request(site+"/api/study?"+new URLSearchParams({mode:"catalog",...params})));
    const first=await json(await get({})), second=await json(await get({offset:"25"}));
    assert.equal(first.worksheets.length,25);
    assert.equal(second.worksheets.length,11);
    assert.equal(new Set([...first.worksheets,...second.worksheets].map(s=>s.id)).size,36);
    const pack=(ids)=>t.route("pack").GET(new Request(site+"/api/study/pack?"+new URLSearchParams(ids.map(i=>["id",i]))));
    const packed=await successful(await pack(first.worksheets.slice(0,2).map(s=>s.id)));
    assert.equal(Object.keys(zip.unzipSync(new Uint8Array(await packed.arrayBuffer()))).length,2);
    const maths=await json(await get({course:"Mathematics",level:"Independent practice"}));
    assert.equal(maths.worksheets.length,3);
    t.act("student","student");
    denied(await pack([first.worksheets[0].id]));
    const mine=await json(await get({}));
    assert(mine.worksheets.length>0);
    assert(mine.worksheets.every(s=>s.grade==="Grade 3" && !s.has_key && !("answers" in s)));
    const preview=await successful(await file(t,mine.worksheets[0].id));
    assert.equal((await preview.text()).slice(0,5),"%PDF-");
    denied(await file(t,mine.worksheets[0].id,{key:"1"}));
  } finally {t.sql.close();}
});

test("Study accepts large images and office or arbitrary files and preserves download formats",async()=>{
  const t=fixture();
  try{
    t.act("manager");
    for(const [name,type] of [["photo.png","image/png"],["notes.docx","application/vnd.openxmlformats-officedocument.wordprocessingml.document"],["slides.pptx","application/vnd.openxmlformats-officedocument.presentationml.presentation"],["table.xlsx","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],["archive.zip","application/zip"]]){
      const uploaded=new File([new Uint8Array(2*1024*1024)],name,{type});
      const result=await json(await t.route("").POST(multipart("/api/study",{...material(),file:uploaded})));
      const response=await successful(await file(t,result.id));
      assert.equal((await response.arrayBuffer()).byteLength,uploaded.size);
      assert.ok(response.headers.get("content-disposition").endsWith(name.slice(name.lastIndexOf("."))));
      const packed=await successful(await t.route("pack").GET(new Request(site+"/api/study/pack?id="+result.id)));
      const names=Object.keys(zip.unzipSync(new Uint8Array(await packed.arrayBuffer())));
      assert.ok(names[0].endsWith(name.slice(name.lastIndexOf("."))));
    }
    const tooLarge=new File([new Uint8Array(25*1024*1024+1)],"large.pdf",{type:"application/pdf"});
    assert.equal((await t.route("").POST(multipart("/api/study",{...material(),file:tooLarge}))).status,400);
  }finally{t.sql.close();}
});
