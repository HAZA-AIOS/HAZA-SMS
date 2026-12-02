import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");

test("v1.0.0 has one consistent production release identity",()=>{
  const manifest=JSON.parse(read("release/certification.json")),pkg=JSON.parse(read("package.json")),release=read("lib/release.ts"),health=read("app/api/health/route.ts"),monitoring=read("app/ProductionReadinessPanel.tsx");
  assert.equal(manifest.version,"1.0.0");assert.equal(manifest.certificationStatus,"certified-for-production");assert.equal(pkg.version,manifest.version);
  assert.match(release,/RELEASE_VERSION = "1\.0\.0"/);assert.match(health,/release: RELEASE_VERSION/);assert.match(health,/channel: RELEASE_CHANNEL/);assert.match(monitoring,/CORE BASELINE/);assert.match(monitoring,/LMS_ACCEPTANCE_LABEL/);assert.match(monitoring,/RELEASE_LABEL/);
});

test("roadmap closure distinguishes completed software from deferred external activation",()=>{
  const readme=read("README.md"),closure=read("docs/ROADMAP_CLOSURE.md"),certificate=read("docs/FINAL_RELEASE_CERTIFICATION.md"),manifest=JSON.parse(read("release/certification.json"));
  assert.match(readme,/Final Release Certification & Roadmap Closure/);assert.doesNotMatch(readme,/authenticated verification pending|operational verification pending/);
  assert.match(closure,/Phases 0–20/);assert.match(certificate,/HAZA-SMS v1\.0\.0/);assert.equal(manifest.deferredActivations.length,1);assert.match(manifest.deferredActivations[0].item,/OpenAI-powered/);
});

// Later LMS increments must never inherit the historical core sign-off implicitly.
test("LMS acceptance remains explicit and agrees with the runtime health status",()=>{
 const acceptance=JSON.parse(read("release/lms-acceptance.json")),release=read("lib/release.ts"),health=read("app/api/health/route.ts");
 assert.ok(["pending-school-acceptance","accepted"].includes(acceptance.status));
 assert.match(release,new RegExp(`LMS_ACCEPTANCE_STATUS = "${acceptance.status}"`));
 assert.match(health,/lmsAcceptance: LMS_ACCEPTANCE_STATUS/);
 if(acceptance.status==="accepted")assert.deepEqual(acceptance.pendingChecks,[]);
 else assert.ok(acceptance.pendingChecks.length>0);
});
