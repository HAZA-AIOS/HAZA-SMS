import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const moduleURL = source => `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source, { mode: "transform" })).toString("base64")}`;

test("staff CSV validation and commit support Excel BOM and friendly values", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(new URL("../drizzle/", import.meta.url)).filter(name => name.endsWith(".sql")).sort()) db.exec(read(`drizzle/${file}`));
  db.exec("INSERT INTO organizations(id,name,slug) VALUES('org','The Mentor School','mentor'); INSERT INTO users(id,email,display_name,status) VALUES('editor','editor@example.invalid','Editor','active'); INSERT INTO campuses(id,organization_id,name,code,status) VALUES('campus','org','Main Campus','MAIN','active')");
  globalThis.__staffImportEnv = {
    DB: {
      prepare(sql) {
        let values = [];
        return {
          bind(...args) { values = args; return this; },
          async first() { return db.prepare(sql).get(...values); },
          async all() { return { results: db.prepare(sql).all(...values) }; },
          async run() { return db.prepare(sql).run(...values); },
        };
      },
      async batch(statements) {
        db.exec("BEGIN");
        try { for (const statement of statements) await statement.run(); db.exec("COMMIT"); }
        catch (error) { db.exec("ROLLBACK"); throw error; }
      },
    },
  };
  const source = read("app/api/staff/import/route.ts")
    .replace(/import \{staffProfileFields[^\n]+from "[^"]+";/, `import {staffProfileFields,staffFinancialFields,staffProfileValues,staffFinancialValues,staffCsvColumns} from "${moduleURL(read("lib/staff-profile.ts"))}";`)
    .replace(/import \{csvCell\} from "[^"]+";/, `import {csvCell} from "${moduleURL(read("lib/csv.ts"))}";`)
    .replace('import { env } from "cloudflare:workers";', "const env=globalThis.__staffImportEnv;")
    .replace(/import \{ authorize \} from "[^"]+";/, 'const authorize=async()=>({organizationId:"org",userId:"editor",permissions:new Set(["staff.financial"])});')
    .replace(/import \{ parseCsv \} from "[^"]+";/, `const parseCsv=${read("lib/csv.ts").match(/export function parseCsv[\s\S]*?(?=export function csvCell)/)[0].replace("export ","")}`)
    .replace(/import \{ enforceRateLimit, requireSameOrigin \} from "[^"]+";/, "const enforceRateLimit=async()=>true;const requireSameOrigin=()=>null;");
  const api = await import(moduleURL(source));
  const csv = "\uFEFFEmployee No,First Name,Last Name,Phone,Email,Designation,Department,Staff Category,Employment Type,Joining Date,Qualification,Experience,Campus\nEMP-MAIN-0001,Anam,Noor,03001234567,anam@example.com,Teacher,Primary,Teaching,Full Time,2026-09-01,B.Ed,3,MAIN";
  const request = mode => {
    const form = new FormData();
    form.set("mode", mode);
    form.set("file", new Blob([csv], { type: "text/csv" }), "staff.csv");
    return new Request("https://test/api/staff/import", { method: "POST", body: form });
  };

  let response = await api.POST(request("validate"));
  assert.equal(response.status, 200, await response.clone().text());
  let result = await response.json();
  assert.equal(result.ok, true);
  assert.equal(result.valid, 1);

  response = await api.POST(request("commit"));
  assert.equal(response.status, 200, await response.clone().text());
  result = await response.json();
  assert.equal(result.imported, 1);
  const staff = db.prepare("SELECT employee_number,staff_category,employment_type,experience_years FROM staff").get();
  assert.deepEqual({ ...staff }, { employee_number: "EMP-MAIN-0001", staff_category: "teaching", employment_type: "full_time", experience_years: 3 });

  const extendedCsv = "\uFEFFemployee_number,first_name,last_name,gender,date_of_birth,national_id,phone,email,designation,department,staff_category,employment_type,qualification_summary,experience_years,joined_on,confirmed_on,status,campus_code,campus_name,bank_name,bank_account_title,bank_account_number,tax_number,base_salary\nEMP-00047,Ammara,Imtiaz,female,,36603-1006040-0,92-313-6720535,,Teacher,Primary Teaching Staff,teaching,full_time,,,20/02/2026,,active,TMS-MAIN,Main Campus,,,,,12000\nEMP-00048,Mrs.,Sajid,female,,36601-5034349-1,92-304-6523497,,Aaya,Domestic Staff,domestic,full_time,,,13/05/2024,,active,TMS-MAIN,Main Campus,,,,,9000\nEMP-00049,Shagufta,Amir,female,,36603-4673615-4,92-330-7184279,,Coordinator,Administration,administration,full_time,,,13/01/2025,,active,TMS-MAIN,Main Campus,,,,,0";
  const extendedRequest = mode => {
    const form = new FormData();
    form.set("mode", mode);
    form.set("file", new Blob([extendedCsv], { type: "text/csv" }), "Staff_updated.csv");
    return new Request("https://test/api/staff/import", { method: "POST", body: form });
  };
  response = await api.POST(extendedRequest("validate"));
  assert.equal(response.status, 200, await response.clone().text());
  result = await response.json();
  assert.equal(result.ok, true);
  assert.equal(result.valid, 3);
  response = await api.POST(extendedRequest("commit"));
  assert.equal(response.status, 200, await response.clone().text());
  const extended = db.prepare("SELECT gender,national_id,joined_on,status,base_salary,campus_id FROM staff WHERE employee_number='EMP-00047'").get();
  assert.deepEqual({ ...extended }, { gender: "female", national_id: "36603-1006040-0", joined_on: "2026-02-20", status: "active", base_salary: 12000, campus_id: "campus" });
  const aliases = db.prepare("SELECT employee_number,staff_category FROM staff WHERE employee_number IN ('EMP-00048','EMP-00049') ORDER BY employee_number").all();
  assert.deepEqual(aliases.map(row => ({ ...row })), [{ employee_number: "EMP-00048", staff_category: "support" }, { employee_number: "EMP-00049", staff_category: "management" }]);
  const createSource=read("app/api/staff/route.ts")
    .replace(/import \{staffProfileValues[^\n]+;/, `import {staffProfileValues,staffFinancialValues,staffFinancialFields} from "${moduleURL(read("lib/staff-profile.ts"))}";`)
    .replace('import { env } from "cloudflare:workers";', "const env=globalThis.__staffImportEnv;")
    .replace(/import \{ authorize, requireCampusAccess \} from "[^"]+";/, 'const authorize=async()=>({organizationId:"org",userId:"editor",permissions:new Set(["staff.create","staff.financial"])});const requireCampusAccess=async()=>null;')
    .replace(/import \{ enforceRateLimit, requireSameOrigin, safeMetadata \} from "[^"]+";/, 'const enforceRateLimit=async()=>true;const requireSameOrigin=()=>null;const safeMetadata=JSON.stringify;');
  const createApi=await import(moduleURL(createSource));
  const missingIdentity=await createApi.POST(new Request('https://test/api/staff',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({profileVersion:'staff_v2',campusId:'campus',firstName:'Fictional Unknown Identity',phone:'03000000000',designation:'Teacher',joinedOn:'2026-01-01',nationalId:'',fatherName:'',dateOfBirth:'',gender:''})}));
  assert.equal(missingIdentity.status,200,await missingIdentity.clone().text());const missingId=(await missingIdentity.json()).id;
  const blank=db.prepare('SELECT national_id,father_name,date_of_birth,gender FROM staff WHERE id=?').get(missingId);assert.deepEqual({...blank},{national_id:null,father_name:null,date_of_birth:null,gender:null});
  db.close();
});

test("staff import interface keeps validation readable and commits the selected form", () => {
  const panel = read("app/StaffDirectoryPanel.tsx");
  assert.match(panel, /staff-import-result/);
  assert.match(panel, /Import validated rows/);
  assert.match(panel, /importCsv\(form,"commit"\)/);
  assert.doesNotMatch(panel, /JSON\.stringify\(validation/);
});
