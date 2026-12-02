import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { buildReadiness, drillScore, DRILL_TEMPLATES, DRILL_TYPES } from "../lib/resilience-drills.ts";

const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");

test("Phase 18 templates are explicitly non-destructive and cover four recovery risks",()=>{
  assert.deepEqual(DRILL_TYPES,["backup_restore","deployment_rollback","incident_response","access_continuity"]);
  const text=Object.values(DRILL_TEMPLATES).flatMap(template=>template.steps.map(step=>`${step.title} ${step.instructions}`)).join(" ");
  assert.match(text,/Never select or overwrite the production database/i);
  assert.match(text,/without changing production/i);
  assert.ok(Object.values(DRILL_TEMPLATES).every(template=>template.steps.some(step=>step.critical)));
});

test("readiness scoring distinguishes fresh, overdue and missing exercises",()=>{
  const now=Date.UTC(2026,8,28),day=86400000,result=buildReadiness([
    {drill_type:"backup_restore",completed_at:now-10*day,result:"passed"},
    {drill_type:"deployment_rollback",completed_at:now-100*day,result:"passed"},
    {drill_type:"incident_response",completed_at:now-10*day,result:"partial"},
  ],90,now);
  assert.equal(result.statuses.find(item=>item.type==="backup_restore").status,"ready");
  assert.equal(result.statuses.find(item=>item.type==="deployment_rollback").status,"overdue");
  assert.equal(result.statuses.find(item=>item.type==="access_continuity").status,"missing");
  assert.equal(result.overdueCount,2);
  assert.ok(result.score>0&&result.score<100);
  assert.equal(drillScore([{status:"completed",is_critical:1},{status:"blocked",is_critical:1}],"partial"),54);
});

test("resilience drill records remain tenant isolated and indexed",()=>{
  const db=new DatabaseSync(":memory:");
  for(const file of readdirSync(new URL("../drizzle/",import.meta.url)).filter(file=>file.endsWith(".sql")).sort())db.exec(read(`drizzle/${file}`));
  db.exec("INSERT INTO organizations(id,name,slug) VALUES('org-a','A','a'),('org-b','B','b'); INSERT INTO users(id,email,display_name) VALUES('user-a','a@example.test','Operator A'),('user-b','b@example.test','Operator B');");
  db.prepare("INSERT INTO resilience_drills(id,organization_id,drill_type,title,scenario,scheduled_for,coordinator_user_id,created_by) VALUES(?,?,?,?,?,?,?,?)").run("drill-a","org-a","backup_restore","A restore test","Simulation only",Date.now(),"user-a","user-a");
  db.prepare("INSERT INTO resilience_drills(id,organization_id,drill_type,title,scenario,scheduled_for,coordinator_user_id,created_by) VALUES(?,?,?,?,?,?,?,?)").run("drill-b","org-b","incident_response","B incident test","Tabletop only",Date.now(),"user-b","user-b");
  assert.equal(db.prepare("SELECT count(*) value FROM resilience_drills WHERE organization_id=?").get("org-a").value,1);
  assert.equal(db.prepare("SELECT title FROM resilience_drills WHERE organization_id=?").get("org-b").title,"B incident test");
  assert.match(db.prepare("EXPLAIN QUERY PLAN SELECT * FROM resilience_drills WHERE organization_id=? AND status=? ORDER BY scheduled_for").get("org-a","planned").detail,/resilience_drills_org_status_scheduled_idx/);
  db.close();
});

test("Phase 18 routes enforce authorization, audit changes and deliver reminders",()=>{
  const route=read("app/api/monitoring/drills/route.ts"),automation=read("lib/resilience-automation.ts"),heartbeat=read("app/api/monitoring/automation/route.ts"),panel=read("app/ResilienceDrillsPanel.tsx"),monitoring=read("app/ProductionReadinessPanel.tsx"),backup=read("app/api/security/backups/route.ts");
  assert.match(route,/authorize\("monitoring\.view"\)/);assert.match(route,/authorize\("monitoring\.manage"\)/);assert.match(route,/organization_id=\?1/);assert.match(route,/resilience\.drill\.complete/);assert.match(route,/format/);assert.match(route,/content-disposition/);
  assert.match(automation,/monitoring\.view/);assert.match(automation,/resilience\.drill\.due/);assert.match(heartbeat,/evaluateResilienceReadiness/);
  assert.match(panel,/Simulation safeguard/);assert.match(panel,/Complete &amp; score drill/);assert.match(monitoring,/ResilienceDrillsPanel/);
  assert.match(backup,/resilience_drill_policies/);assert.match(backup,/resilience_drill_steps/);
});
