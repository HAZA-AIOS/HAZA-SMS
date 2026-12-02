import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const root=resolve(import.meta.dirname,"..");
const read=path=>readFileSync(resolve(root,path),"utf8");
const fail=message=>{throw new Error(`Release certification failed: ${message}`)};
const manifest=JSON.parse(read("release/certification.json")),pkg=JSON.parse(read("package.json"));

if(pkg.version!==manifest.version)fail("package and certification versions differ");
if(manifest.certificationStatus!=="certified-for-production")fail("manifest is not production certified");
const release=read("lib/release.ts"),health=read("app/api/health/route.ts"),readme=read("README.md");
if(!release.includes(`RELEASE_VERSION = "${manifest.version}"`))fail("runtime release constant is stale");
if(!health.includes("RELEASE_VERSION"))fail("health response is not tied to the release constant");
if(!readme.includes(`Final Release Certification & Roadmap Closure`)||!readme.includes(`Complete — v${manifest.version}`))fail("roadmap closure is missing");
for(const stale of["authenticated verification pending","operational verification pending","Next step: Final Release Certification"]){if(readme.includes(stale))fail(`stale roadmap state: ${stale}`)}

const migrationNumbers=readdirSync(resolve(root,"drizzle")).filter(name=>/^\d{4}_.+\.sql$/.test(name)).map(name=>Number(name.slice(0,4))).sort((a,b)=>a-b);
const acceptance=JSON.parse(read("release/lms-acceptance.json"));
if(migrationNumbers.length!==acceptance.migrationCount||migrationNumbers.some((value,index)=>value!==index))fail("database migrations must be continuous and match the LMS acceptance inventory");
if(!["pending-school-acceptance","accepted"].includes(acceptance.status))fail("invalid LMS acceptance status");
if(acceptance.status==="accepted"&&acceptance.pendingChecks.length)fail("LMS acceptance cannot pass with outstanding checks");
if(acceptance.status==="pending-school-acceptance"&&!acceptance.pendingChecks.length)fail("pending LMS acceptance requires explicit outstanding checks");
const tests=readdirSync(resolve(root,"tests")).filter(name=>name.endsWith(".test.mjs")).reduce((total,name)=>total+(read(`tests/${name}`).match(/\btest\s*\(/g)?.length??0),0);
if(tests<94)fail(`regression inventory fell below the certified baseline (${tests}/94)`);
for(const document of["docs/FINAL_RELEASE_CERTIFICATION.md","docs/ROADMAP_CLOSURE.md","docs/PRODUCTION_ROLLOUT.md","docs/PRODUCTION_OPERATIONS.md"]){read(document)}

console.log(`HAZA-SMS v${manifest.version} core baseline and LMS source inventory passed (school acceptance tracked separately): ${migrationNumbers.length} migrations and ${tests} regression tests registered.`);
