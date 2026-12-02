import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const moduleURL = (source) => `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source, { mode: "transform" })).toString("base64")}`;

test("student document uploads persist exact bytes and return actionable failures", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(new URL("../drizzle/", import.meta.url)).filter((name) => name.endsWith(".sql")).sort()) db.exec(read(`drizzle/${file}`));
  db.exec("INSERT INTO organizations(id,name,slug) VALUES('org','The Mentor School','mentor'); INSERT INTO users(id,email,display_name,status) VALUES('editor','editor@example.invalid','Editor','active'); INSERT INTO campuses(id,organization_id,name,code) VALUES('campus','org','Main Campus','MAIN'); INSERT INTO students(id,organization_id,home_campus_id,admission_number,first_name) VALUES('student','org','campus','TMS-1','Aamna')");
  const objects = new Map();
  let storageAvailable = true;
  globalThis.__studentUploadEnv = {
    DB: {
      prepare(sql) {
        let values = [];
        return {
          bind(...args) { values = args; return this; },
          async first() { return db.prepare(sql).get(...values); },
          async run() { return db.prepare(sql).run(...values); },
        };
      },
      async batch(statements) {
        db.exec("BEGIN");
        try { for (const statement of statements) await statement.run(); db.exec("COMMIT"); }
        catch (error) { db.exec("ROLLBACK"); throw error; }
      },
    },
    BUCKET: {
      async put(key, value) { if (!storageAvailable) throw new Error("offline"); objects.set(key, new Uint8Array(value)); },
      async delete(key) { objects.delete(key); },
    },
  };
  const source = read("app/api/students/[id]/assets/route.ts")
    .replace('import { env } from "cloudflare:workers";', "const env=globalThis.__studentUploadEnv;")
    .replace(/import \{ authorize, requireCampusAccess \} from "[^"]+";/, 'const authorize=async()=>({organizationId:"org",userId:"editor"});const requireCampusAccess=async()=>null;')
    .replace(/import \{ enforceRateLimit, requireSameOrigin \} from "[^"]+";/, "const enforceRateLimit=async()=>true;const requireSameOrigin=()=>null;");
  const api = await import(moduleURL(source));
  const request = (blob, name, kind = "document") => {
    const form = new FormData();
    form.set("kind", kind);
    form.set("documentType", "admission_form");
    form.set("title", "Admission form");
    form.set("file", blob, name);
    return new Request("https://test/api/students/student/assets", { method: "POST", body: form });
  };

  const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
  let response = await api.POST(request(new Blob([bytes], { type: "application/pdf" }), "admission.pdf"), { params: Promise.resolve({ id: "student" }) });
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(db.prepare("SELECT count(*) count FROM student_documents").get().count, 1);
  const asset = db.prepare("SELECT r2_key,content_type,size_bytes FROM storage_assets").get();
  assert.equal(asset.content_type, "application/pdf");
  assert.equal(asset.size_bytes, bytes.length);
  assert.deepEqual([...objects.get(asset.r2_key)], [...bytes]);

  response = await api.POST(request(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" }), "student.png", "photo"), { params: Promise.resolve({ id: "student" }) });
  assert.equal(response.status, 200, await response.clone().text());
  const studentPhoto = db.prepare("SELECT photo_asset_id FROM students WHERE id='student'").get();
  assert.ok(studentPhoto.photo_asset_id);
  assert.equal(db.prepare("SELECT asset_type FROM storage_assets WHERE id=?").get(studentPhoto.photo_asset_id).asset_type, "student_photo");

  response = await api.POST(request(new Blob(["text"], { type: "text/plain" }), "notes.txt"), { params: Promise.resolve({ id: "student" }) });
  assert.equal(response.status, 400);
  storageAvailable = false;
  response = await api.POST(request(new Blob([bytes], { type: "application/pdf" }), "second.pdf"), { params: Promise.resolve({ id: "student" }) });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /storage is temporarily unavailable/i);
  db.close();
});

test("student photos render in the profile and directory through protected inline previews", () => {
  const panel = read("app/StudentDirectoryPanel.tsx");
  const listApi = read("app/api/students/route.ts");
  const initialLoader = read("app/page.tsx");
  const assetApi = read("app/api/assets/[id]/route.ts");
  assert.match(panel, /student\.photo_asset_id[\s\S]*\?preview=1/);
  assert.match(panel, /s\.photo_asset_id[\s\S]*\?preview=1/);
  assert.match(listApi, /s\.photo_asset_id/);
  assert.match(initialLoader, /s\.photo_asset_id/);
  assert.match(assetApi, /content-type[\s\S]*content-disposition/);
  assert.match(assetApi, /preview\?"inline":"attachment"/);
});
