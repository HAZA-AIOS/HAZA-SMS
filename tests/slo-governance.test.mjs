import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync,readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { calculateGovernanceScore,calculateSloEvaluation,CONTINUITY_ROLES,SLO_DEFAULTS } from "../lib/service-level-objectives.ts";
const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");

test("service objectives calculate compliance and remaining error budget",()=>{
  const healthy=calculateSloEvaluation(1000,998,98),breach=calculateSloEvaluation(100,99,99.5),empty=calculateSloEvaluation(0,0,99.5);
  assert.equal(healthy.status,"healthy");assert.equal(healthy.errorBudgetRemainingPercent,90);assert.equal(breach.status,"breached");assert.equal(breach.errorBudgetRemainingPercent,0);assert.equal(empty.status,"insufficient");
  assert.equal(SLO_DEFAULTS.length,7);assert.equal(CONTINUITY_ROLES.length,5);assert.equal(calculateGovernanceScore([{observed_percent:99.5,target_percent:99.5}],1),84);
});

test("SLO, continuity-role and review records remain tenant isolated",()=>{
  const db=new DatabaseSync(":memory:");for(const file of readdirSync(new URL("../drizzle/",import.meta.url)).filter(file=>file.endsWith(".sql")).sort())db.exec(read(`drizzle/${file}`));
  db.exec("INSERT INTO organizations(id,name,slug) VALUES('org-a','A','a'),('org-b','B','b'); INSERT INTO users(id,email,display_name) VALUES('user-a','a@example.test','A Owner'),('user-b','b@example.test','B Owner');");
  db.prepare("INSERT INTO service_level_objectives(id,organization_id,objective_key,name,description,indicator_type,target_percent,window_days,owner_user_id) VALUES(?,?,?,?,?,?,?,?,?)").run("slo-a","org-a","platform","Platform","Availability","application_availability",99.5,30,"user-a");
  db.prepare("INSERT INTO service_level_objectives(id,organization_id,objective_key,name,description,indicator_type,target_percent,window_days,owner_user_id) VALUES(?,?,?,?,?,?,?,?,?)").run("slo-b","org-b","platform","Platform","Availability","application_availability",99.5,30,"user-b");
  db.prepare("INSERT INTO slo_evaluations(id,organization_id,slo_id,period_start,period_end,observed_percent,sample_count,good_count,target_met,error_budget_remaining_percent,status) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run("eval-a","org-a","slo-a",0,1,100,10,10,1,100,"healthy");
  assert.equal(db.prepare("SELECT count(*) value FROM slo_evaluations WHERE organization_id=?").get("org-a").value,1);assert.equal(db.prepare("SELECT count(*) value FROM slo_evaluations WHERE organization_id=?").get("org-b").value,0);
  assert.match(db.prepare("EXPLAIN QUERY PLAN SELECT * FROM slo_evaluations WHERE organization_id=? AND slo_id=? ORDER BY evaluated_at").get("org-a","slo-a").detail,/slo_evaluations_org_slo_evaluated_idx/);db.close();
});

test("Phase 19 governance is permission protected, audited, reportable and automated",()=>{
  const route=read("app/api/monitoring/governance/route.ts"),automation=read("lib/slo-governance.ts"),heartbeat=read("app/api/monitoring/automation/route.ts"),panel=read("app/SloGovernancePanel.tsx"),shell=read("app/ProductionReadinessPanel.tsx"),backup=read("app/api/security/backups/route.ts");
  assert.match(route,/authorize\("monitoring\.view"\)/);assert.match(route,/authorize\("monitoring\.manage"\)/);assert.match(route,/organization_id=\?1/);assert.match(route,/continuity\.review\.approve/);assert.match(route,/content-disposition/);
  assert.match(automation,/slo\.breach/);assert.match(automation,/continuity\.review\.overdue/);assert.match(automation,/organization_id=\?1/);assert.match(heartbeat,/evaluateServiceLevelObjectives/);assert.match(panel,/Service-level objective register/);assert.match(panel,/Continuity ownership/);assert.match(shell,/SloGovernancePanel/);assert.match(shell,/CORE BASELINE/);
  for(const table of["slo_governance_settings","service_level_objectives","slo_evaluations","continuity_role_assignments","continuity_governance_reviews"])assert.match(backup,new RegExp(table));
});
