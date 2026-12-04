import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import ts from "typescript";
import { setup, load as loadModule, read } from "./support/assessment-fixture.mjs";
const catalog = loadModule(read("lib/document-template-catalog.ts"));
const {starterTemplates, validateDesign} = loadModule(read("lib/document-template-design.ts"), {"./document-template-catalog":catalog,"./financial-document-design":loadModule(read("lib/financial-document-design.ts"))});
const root = new URL("../", import.meta.url).pathname,
  site = "https://school.test";
function fixture() {
  const f = setup();
  f.admin();
  f.setAuth({
    activeCampusId: "campus",
    userId: "teacher",
    campuses: [
      { id: "campus", name: "Main" },
      { id: "campus2", name: "Second" },
    ],
    allowedCampusIds: new Set(["campus", "campus2"]),
    permissions: new Set([
      "templates.view",
      "templates.manage",
      "templates.issue",
      "students.view",
      "staff.view",
      "examinations.view",
      "result_cards.print",
    ]),
  });
  const files = new Map();
  f.env.BUCKET = {
    put: async (k, data, options) => {
      files.set(k, {
        bytes: new Uint8Array(await new Response(data).arrayBuffer()),
        httpMetadata: options?.httpMetadata,
      });
    },
    get: async (k) => {
      const b = files.get(k);
      return b
        ? {
            size: b.bytes.length,
            body: new Response(b.bytes).body,
            arrayBuffer: async () => b.bytes.slice().buffer,
            httpMetadata: b.httpMetadata,
          }
        : null;
    },
    delete: async (keys) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) files.delete(k);
    },
  };
  const modules = new Map();
  function load(path) {
    if (path.endsWith("/lib/authorization.ts"))
      return {
        authorize: async () => f.getAuth(),
        ensureTemplatesAccess: async () => {},
      };
    if (path.endsWith("/lib/security.ts"))
      return {
        requireSameOrigin: (r) =>
          r.headers.get("origin") === site
            ? null
            : new Response("Forbidden", { status: 403 }),
      };
    if (modules.has(path)) return modules.get(path);
    const out = {};
    modules.set(path, out);
    const source = ts.transpile(readFileSync(path, "utf8"), {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    });
    new Function("require", "exports", source)(
      (name) =>
        name === "cloudflare:workers"
          ? { env: f.env }
          : load(resolve(dirname(path), name + ".ts")),
      out,
    );
    return out;
  }
  const api = (name) =>
    load(resolve(root, "app/api/templates", name, "route.ts"));
  const get = (name, params = {}) =>
    api(name).GET(
      new Request(
        site + "/api/templates/" + name + "?" + new URLSearchParams(params),
      ),
    );
  const post = (name, body, method = "POST") =>
    api(name)[method](
      new Request(site + "/api/templates/" + name, {
        method,
        headers: { origin: site, "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  const save = (design, extra = {}) => {
    const form = new FormData();
    form.set("design", JSON.stringify(design));
    form.set("campusId", "campus");
    for (const [k, v] of Object.entries(extra)) form.set(k, v);
    return api("").POST(
      new Request(site + "/api/templates", {
        method: "POST",
        headers: { origin: site },
        body: form,
      }),
    );
  };
  return { ...f, files, api, get, post, save };
}
const design = () => ({
  ...structuredClone(starterTemplates[0].config),
  title: "School document",
  editableFields: [],
  bundledBackground: undefined,
  body: "{{name}} <script>bad</script> {{remarks}}",
  fields: [],
});
async function data(response) {
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}
test("template catalog covers every proposed category and rejects invalid layout and marker definitions", () => {
  assert.equal(
    new Set(starterTemplates.map((t) => t.id)).size,
    starterTemplates.length,
  );
  for (const t of starterTemplates)
    assert.doesNotThrow(() => validateDesign(t.config));
  assert.ok(starterTemplates.length >= 40);
  assert.throws(() => validateDesign({ ...design(), body: "{{unknown}}" }));
  assert.throws(() =>
    validateDesign({
      ...design(),
      fields: [
        {
          id: "x",
          key: "name",
          label: "Name",
          text: "",
          x: 95,
          y: 10,
          width: 20,
          fontSize: 12,
          align: "left",
          bold: false,
        },
      ],
    }),
  );
});
test("school and campus templates are versioned, archived, duplicated and isolated", async (t) => {
  const f = fixture();
  t.after(() => f.sql.close());
  const a = await data(await f.save(design()));
  assert.equal(a.revision, 1);
  const d2 = { ...design(), title: "Updated" };
  assert.equal((await f.save(d2, { id: a.id, revision: "0" })).status, 409);
  await data(await f.save(d2, { id: a.id, revision: "1" }));
  assert.equal(
    f.sql.prepare("SELECT count(*) n FROM document_template_versions").get().n,
    2,
  );
  await data(
    await f.post("", { id: a.id, action: "archive", revision: 2 }, "PATCH"),
  );
  const list = await data(await f.get("", { q: "Updated" }));
  assert.equal(list.templates.length, 0);
  assert.equal(
    (await data(await f.get("", { archived: "1", q: "Updated" }))).templates
      .length,
    1,
  );
  await data(
    await f.post("", { id: a.id, action: "restore", revision: 2 }, "PATCH"),
  );
  f.setAuth({ activeCampusId: "campus2" });
  assert.equal((await f.get("", { id: a.id })).status, 404);
  assert.equal((await f.get("", { campusId: "campus" })).status, 403);
  f.setAuth({
    activeCampusId: "campus",
    permissions: new Set(["templates.view"]),
  });
  assert.equal((await f.save(design())).status, 403);
  f.setAuth({ personalStudent: true });
  assert.equal((await f.get("")).status, 403);
});
test("issuance is idempotent, campus-bound, escaped and preserved after template edits", async (t) => {
  const f = fixture();
  t.after(() => f.sql.close());
  const saved = await data(await f.save(design()));
  const body = {
    templateId: saved.id,
    revision: 1,
    campusId: "campus",
    recipientIds: ["student", "peer"],
    issueDate: "2026-12-03",
    custom: { remarks: "<img src=x>" },
    requestKey: crypto.randomUUID(),
  };
  const preview = await f.post("generate", {
    ...body,
    preview: true,
    recipientIds: ["student"],
  });
  assert.equal(preview.status, 200, await preview.clone().text());
  const html = await preview.text();
  assert.ok(html.includes("Fictional"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(!html.includes("<img src=x>"));
  const first = await data(await f.post("generate", body));
  assert.equal(first.ids.length, 2);
  const retry = await data(await f.post("generate", body));
  assert.deepEqual(new Set(retry.ids), new Set(first.ids));
  assert.equal(
    f.sql.prepare("SELECT count(*) n FROM issued_documents").get().n,
    2,
  );
  assert.equal(
    (await f.post("generate", { ...body, custom: { remarks: "Changed" } }))
      .status,
    409,
  );
  await data(
    await f.save(
      { ...design(), body: "Changed wording" },
      { id: saved.id, revision: "1" },
    ),
  );
  const print = await f.get("issued", { id: first.ids[0] });
  assert.equal(print.status, 200);
  assert.ok(!(await print.text()).includes("Changed wording"));
  const batch = await f.get(
    "issued",
    new URLSearchParams(first.ids.map((id) => ["ids", id])),
  );
  assert.equal(batch.status, 200);
  f.setAuth({ activeCampusId: "campus2" });
  assert.equal((await f.get("issued", { id: first.ids[0] })).status, 403);
  f.setAuth({ activeCampusId: "campus" });
  await data(
    await f.post(
      "issued",
      { id: first.ids[0], reason: "Replaced wording" },
      "PATCH",
    ),
  );
  assert.equal((await f.get("issued", { id: first.ids[0] })).status, 409);
  const blank = await f.post("generate", {
    ...body,
    revision: 2,
    preview: true,
    blank: true,
    recipientIds: [],
    requestKey: crypto.randomUUID(),
  });
  assert.equal(blank.status, 200);
  assert.ok(!(await blank.text()).includes("Fictional"));
  assert.equal(
    (
      await f.post("generate", {
        ...body,
        revision: 2,
        recipientIds: ["outsider"],
        requestKey: crypto.randomUUID(),
      })
    ).status,
    403,
  );
});
test("backgrounds and original sources survive duplication and never accept outside storage references", async (t) => {
  const f = fixture();
  t.after(() => f.sql.close());
  const file = new File(
    [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])],
    "art.png",
    { type: "image/png" },
  );
  const saved = await data(
    await f.save(design(), { source: file, background: file }),
  );
  const copy = await data(
    await f.save({ ...design(), title: "Copy" }, { copyFrom: saved.id }),
  );
  const background = await f.get("files", {
    templateId: copy.id,
    slot: "background",
  });
  assert.equal(background.status, 200);
  assert.equal((await background.arrayBuffer()).byteLength, 11);
  const forged = await data(
    await f.save({ ...design(), background: "other-school/private.png" }),
  );
  assert.equal(
    (await f.get("files", { templateId: forged.id, slot: "background" }))
      .status,
    404,
  );
  const bad = new File(["<svg></svg>"], "art.svg", { type: "image/svg+xml" });
  assert.equal((await f.save(design(), { background: bad })).status, 400);
});
test("official images are copied into the issued snapshot and remain after source replacement", async (t) => {
  const f = fixture();
  t.after(() => f.sql.close());
  f.sql
    .exec(`INSERT INTO storage_assets(id,organization_id,campus_id,asset_type,r2_key,original_name,content_type,size_bytes,uploaded_by)
 VALUES('sig','org',NULL,'principal_signature','school/sig','sig.png','image/png',11,'teacher');
 INSERT INTO campus_settings(campus_id,use_school_principal_signature) VALUES('campus',1);`);
  await f.env.BUCKET.put(
    "school/sig",
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]),
    { httpMetadata: { contentType: "image/png" } },
  );
  const saved = await data(
    await f.save({ ...design(), signatures: ["principal_signature"] }),
  );
  const issued = await data(
    await f.post("generate", {
      templateId: saved.id,
      revision: 1,
      campusId: "campus",
      recipientIds: ["student"],
      issueDate: "2026-12-03",
      custom: {},
      requestKey: crypto.randomUUID(),
    }),
  );
  f.files.delete("school/sig");
  const image = await f.get("files", {
    issueId: issued.ids[0],
    slot: "principal_signature",
  });
  assert.equal(image.status, 200);
  assert.equal((await image.arrayBuffer()).byteLength, 11);
  f.setAuth({ activeCampusId: "campus2" });
  assert.equal(
    (
      await f.get("files", {
        issueId: issued.ids[0],
        slot: "principal_signature",
      })
    ).status,
    403,
  );
});
test("result templates use only published marks in the selected examination cohort and keep missing marks blank", async (t) => {
  const f = fixture();
  t.after(() => f.sql.close());
  f.sql
    .exec(`INSERT INTO assessments(id,organization_id,campus_id,academic_year_id,class_id,subject_id,title,assessment_date,maximum_marks,status,created_by,examination_type_id)
 VALUES('published','org','campus','year','class','math','Term exam','2026-12-01',100,'published','teacher','type'),
 ('draft','org','campus','year','class','math','Draft exam','2026-12-02',100,'draft','teacher','type');
 INSERT INTO assessment_marks(id,organization_id,assessment_id,student_id,obtained_marks,grade_label,entered_by,campus_id,enrollment_id)
 VALUES('m','org','published','student',85,'A','teacher','campus','en'),('secret','org','draft','student',99,'Secret','teacher','campus','en');`);
  const body = {
    templateId: "starter:result-0",
    revision: 2,
    campusId: "campus",
    recipientIds: ["student"],
    issueDate: "2026-12-03",
    custom: {},
    requestKey: crypto.randomUUID(),
    preview: true,
    assessmentId: "published",
  };
  const res = await f.post("generate", body);
  assert.equal(res.status, 200, await res.clone().text());
  const html = await res.text();
  assert.ok(html.includes("85"));
  assert.ok(!html.includes("Secret"));
  assert.equal(
    (await f.post("generate", { ...body, assessmentId: "draft" })).status,
    400,
  );
  f.setAuth({
    permissions: new Set([
      "templates.view",
      "templates.issue",
      "students.view",
    ]),
  });
  assert.equal((await f.post("generate", body)).status, 403);
});

test("concurrent conflicting issuance requests cannot append partial or extra documents", async (t) => {
  const f = fixture();
  t.after(() => f.sql.close());
  const saved = await data(await f.save(design()));
  const body = {
    templateId: saved.id,
    revision: 1,
    campusId: "campus",
    issueDate: "2026-12-03",
    custom: {},
    requestKey: crypto.randomUUID(),
  };
  const results = await Promise.all([
    f.post("generate", { ...body, recipientIds: ["student"] }),
    f.post("generate", { ...body, recipientIds: ["peer"] }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    f.sql.prepare("SELECT count(*) n FROM issued_documents").get().n,
    1,
  );
});

test("default school leaving artwork and editable wording remain reusable after saving a campus copy", async (t) => {
  const f = fixture(); t.after(() => f.sql.close());
  const starter = starterTemplates.find(t => t.id === 'starter:student-0');
  const saved = await data(await f.save(starter.config));
  const params = {templateId:saved.id,revision:1,campusId:'campus',recipientIds:['student'],issueDate:'2026-12-03',custom:{conduct:'Good',dues:'Nil',name:'Certificate-only name'},requestKey:crypto.randomUUID(),preview:true};
  const response = await f.post('generate',params);
  assert.equal(response.status,200,await response.clone().text());
  const html=await response.text();
  assert.ok(html.includes('https://school.test/template-artwork/school-leaving-green-gold-v1.png'));
  assert.ok(html.includes('Certificate-only name'));
  assert.ok(html.includes('Good'));
  assert.ok(html.includes('Nil'));
  assert.ok(!html.includes('THE MENTOR SCHOOL'));
  assert.ok(!html.includes('{{'));
  assert.ok(!html.includes('Reason '));
  assert.ok(html.includes('color:#ffffff'));
  assert.ok(!f.sql.prepare('SELECT first_name FROM students WHERE id=?').get('student').first_name.includes('Certificate-only'));
  assert.equal((await f.post('generate',{...params,recipientIds:['student','peer']})).status,400);
  assert.equal((await f.post('generate',{...params,preview:false,custom:{}})).status,400);
});

test("leaving certificate rejects forged bundled assets and unsafe field styles", () => {
  const d=structuredClone(starterTemplates[0].config);
  assert.throws(()=>validateDesign({...d,bundledBackground:'https://outside.test/private'}));
  assert.throws(()=>validateDesign({...d,editableFields:['school']}));
  d.fields[0].color='red;position:fixed';
  assert.throws(()=>validateDesign(d));
});

test("leaving certificate dues follow statement carry-forward rules and fee permission", async (t) => {
  const f=fixture();t.after(()=>f.sql.close());
  f.setAuth({permissions:new Set(['templates.view','templates.issue','students.view','fees.print'])});
  const base={templateId:'starter:student-0',revision:2,campusId:'campus',recipientIds:['student'],issueDate:'2026-12-03',custom:{conduct:'Good'},requestKey:crypto.randomUUID(),preview:true};
  const res=await f.post('generate',base);
  assert.equal(res.status,200,await res.clone().text());
  assert.ok((await res.text()).includes('arrears are Nil'));
  f.sql.prepare('UPDATE students SET opening_balance_due=1250 WHERE id=?').run('student');
  const owing=await f.post('generate',base);
  assert.equal(owing.status,200,await owing.clone().text());
  assert.ok((await owing.text()).includes('1,250'));
  f.setAuth({permissions:new Set(['templates.view','templates.issue','students.view'])});
  const hidden=await f.post('generate',base);
  assert.ok(!(await hidden.text()).includes('1,250'));
});

test('all twenty uploaded designs are uniquely mapped, editable, available across schools and have bundled artwork', async (t) => {
 const uploaded=starterTemplates.filter(t=>t.id.startsWith('starter:uploaded-'));
 assert.equal(uploaded.length,20);
 assert.equal(new Set(uploaded.map(t=>t.config.originName)).size,20);
 assert.equal(uploaded.filter(t=>t.config.audience==='staff').length,10);
 assert.equal(uploaded.filter(t=>t.config.category==='Results and progress').length,4);
 assert.equal(uploaded.filter(t=>t.config.orientation==='landscape').length,3);
 const f=fixture(); t.after(()=>f.sql.close());
 for(const row of uploaded){
  assert.doesNotThrow(()=>validateDesign(row.config),row.config.title);
  assert.ok(readFileSync(resolve(root,'public'+row.config.bundledBackground)).length>1000);
  const res=await f.post('generate',{templateId:row.id,revision:row.revision,campusId:'campus',recipientIds:[],issueDate:'2026-12-04',custom:{},requestKey:crypto.randomUUID(),preview:true,blank:true});
  assert.equal(res.status,200,row.config.title+': '+await res.clone().text());
  const html=await res.text();
  assert.ok(html.includes('https://school.test'+row.config.bundledBackground));
  assert.ok(!/Sajida|Perveen|Muhammad Ayan|Muhammad Abdullah|01 December 2026|TMS-MAIN-000035/.test(html),row.config.title);
  assert.ok(!html.includes('{{'));
 }
 const saved=await data(await f.save(uploaded.find(t=>t.config.originName==='Experience Letter 4.png').config));
 const copy=(await data(await f.get('',{id:saved.id}))).template.config;
 assert.equal(copy.originName,'Experience Letter 4.png');
 assert.equal(copy.bundledBackground,uploaded.find(t=>t.config.originName==='Experience Letter 4.png').config.bundledBackground);
 assert.ok(copy.editableFields.includes('joined'));
});

test('staff experience design resolves recorded father name and service dates without changing the employee',async(t)=>{
 const f=fixture();t.after(()=>f.sql.close());
 f.sql.exec(`INSERT INTO staff(id,organization_id,campus_id,employee_number,first_name,phone,father_name,joined_on,left_on,designation,department,created_by) VALUES('employee','org','campus','E-1','Fictional Employee','00000000000','Fictional Father','2020-01-01','2026-12-01','Teacher','Academics','teacher');`);
 const row=starterTemplates.find(t=>t.config.originName==='Experience Letter 1.png');
 const body={templateId:row.id,revision:row.revision,campusId:'campus',recipientIds:['employee'],issueDate:'2026-12-04',custom:{},requestKey:crypto.randomUUID(),preview:true};
 const r=await f.post('generate',body);assert.equal(r.status,200,await r.clone().text());const html=await r.text();
 for(const value of ['Fictional Father','2020-01-01','2026-12-01','Teacher']) assert.ok(html.includes(value));
 const edit=await f.post('generate',{...body,custom:{guardian:'Document-only guardian',joined:'2021-01-01'}});
 assert.ok((await edit.text()).includes('Document-only guardian'));
 assert.equal(f.sql.prepare("SELECT joined_on FROM staff WHERE id='employee'").get().joined_on,'2020-01-01');
});

test('result summary includes all subject maxima and leaves percentage blank when marks are missing',async(t)=>{
 const f=fixture();t.after(()=>f.sql.close());
 f.sql.exec(`INSERT INTO subjects(id,organization_id,name,code) VALUES('english','org','English','ENG');
 INSERT INTO assessments(id,organization_id,campus_id,academic_year_id,class_id,subject_id,title,assessment_date,maximum_marks,status,created_by,examination_type_id) VALUES('exam-math','org','campus','year','class','math','Term exam','2026-12-01',100,'published','teacher','type'),('exam-english','org','campus','year','class','english','Term exam','2026-12-01',50,'published','teacher','type');
 INSERT INTO assessment_marks(id,organization_id,campus_id,assessment_id,student_id,obtained_marks,entered_by,enrollment_id) VALUES('complete','org','campus','exam-math','student',80,'teacher','en'),('missing','org','campus','exam-english','student',NULL,'teacher','en');`);
 const row=starterTemplates.find(t=>t.config.originName==='result card 1.png');
 const r=await f.post('generate',{templateId:row.id,revision:row.revision,campusId:'campus',recipientIds:['student'],issueDate:'2026-12-04',assessmentId:'exam-math',custom:{},requestKey:crypto.randomUUID(),preview:true});
 assert.equal(r.status,200,await r.clone().text());const html=await r.text();
 assert.ok(html.includes('150'));assert.ok(html.includes('80'));assert.ok(!html.includes('80%'));assert.ok(html.includes('Term exam'));
});


test('main template entries open supplied artwork and filenames find visible designs on the first page',async(t)=>{
 const f=fixture();t.after(()=>f.sql.close());
 const expected={"Character certificate":"Student Character Certificate.png","Teacher appreciation certificate":"APPRICIATION CERTIFICATE 1.png","Student of the year":"STUDENT OF THE YEAR.png","Experience letter":"Experience Letter 1.png","Welcome letter":"New Admission Welcome Letter.png","Term result card":"result card 1.png","Annual result card":"result card 1.png"};
 for(const [title,file] of Object.entries(expected)){
  const row=starterTemplates.find(t=>t.config.title===title);
  assert.ok(row, title);assert.equal(row.config.originName,file);assert.ok(row.config.fields.length>0);assert.ok(row.config.bundledBackground);assert.equal(row.revision,2);
  const fetched=(await data(await f.get('',{id:row.id}))).template;
  assert.equal(fetched.config.bundledBackground,row.config.bundledBackground);
 }
 const first=await data(await f.get(''));
 assert.equal(first.templates[0].id,'starter:student-0');
 assert.equal(first.templates.filter(t=>t.id.startsWith('starter:uploaded-')).length,20);
 assert.equal((await data(await f.get('',{q:'Experience Letter 4.png'}))).templates[0].config.originName,'Experience Letter 4.png');
 assert.equal(starterTemplates[0].config.bundledBackground,'/template-artwork/school-leaving-green-gold-v1.png');
});
