import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");
const route=read("app/api/learning/objectives/route.ts"),panel=read("app/CurriculumObjectivesPanel.tsx"),migration=read("drizzle/0070_lms_curriculum_objectives.sql"),backup=read("app/api/security/backups/route.ts"),learning=read("app/LearningPanel.tsx");

test("curriculum objectives workspace is active with complete management",()=>{
 assert.match(learning,/CurriculumObjectivesPanel/);
 for(const label of ["Learning objectives","Frameworks & domains","Curriculum alignment","New objective","Success criteria","Cognitive level","Expected periods"])assert.match(panel,new RegExp(label));
 for(const method of ["GET","POST","PATCH","DELETE"])assert.match(route,new RegExp(`export async function ${method}`));
 assert.match(panel,/title="Edit"/); assert.match(panel,/title="Archive"/); assert.match(panel,/role="dialog"/);
});

test("curriculum objective persistence is tenant scoped, approved and auditable",()=>{
 assert.match(route,/authorize\("learning\.view"\)/); assert.match(route,/authorize\("curriculum\.manage"\)/); assert.match(route,/auth\.permissions\.has\("lms\.review"\)/); assert.match(route,/organization_id=\?1/); assert.match(route,/requireSameOrigin/); assert.match(route,/audit_logs/);
 for(const table of ["curriculum_frameworks","curriculum_domains","learning_objectives","objective_curriculum_alignments"]){assert.ok(migration.includes(`CREATE TABLE \`${table}\``));assert.match(backup,new RegExp(`"${table}"`));}
});

test("objectives align to existing academic curriculum without duplicate structures",()=>{
 assert.match(migration,/REFERENCES `curriculum_mappings`/); assert.match(migration,/objective_alignment_scope_uq/); assert.match(route,/FROM curriculum_mappings/); assert.match(route,/academic_terms/);
});
