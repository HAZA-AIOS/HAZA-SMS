import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync,readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { COMPLIANCE_CONTROLS,evidenceCompleteness,evidenceStatus,executiveRiskScore,riskBand,riskScore } from "../lib/compliance-risk.ts";
const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");

test("compliance evidence and executive risk calculations are deterministic",()=>{
  const now=1_000_000_000;assert.equal(COMPLIANCE_CONTROLS.length,8);assert.equal(evidenceStatus(0,null,30,now),"missing");assert.equal(evidenceStatus(2,now-31*86_400_000,30,now),"stale");assert.equal(evidenceStatus(2,now-2*86_400_000,30,now),"complete");assert.equal(evidenceCompleteness(["complete","complete","stale","missing"]),50);assert.equal(riskScore(4,5),20);assert.equal(riskBand(20),"critical");assert.equal(riskBand(15),"high");assert.equal(executiveRiskScore([{risk_score:20,status:"open"}],80),59);assert.equal(executiveRiskScore([],100),0);
});

test("Phase 20 records and indexes remain tenant isolated",()=>{
  const db=new DatabaseSync(":memory:");for(const file of readdirSync(new URL("../drizzle/",import.meta.url)).filter(file=>file.endsWith(".sql")).sort())db.exec(read(`drizzle/${file}`));db.exec("INSERT INTO organizations(id,name,slug) VALUES('org-a','A','a'),('org-b','B','b'); INSERT INTO users(id,email,display_name) VALUES('user-a','a@example.test','A Owner'),('user-b','b@example.test','B Owner');");
  db.prepare("INSERT INTO compliance_controls(id,organization_id,control_key,category,name,description,source_type,owner_user_id) VALUES(?,?,?,?,?,?,?,?)").run("control-a","org-a","audit","Governance","Audit","Evidence","audit","user-a");db.prepare("INSERT INTO executive_risks(id,organization_id,title,category,likelihood,impact,risk_score,owner_user_id,created_by) VALUES(?,?,?,?,?,?,?,?,?)").run("risk-a","org-a","Continuity gap","Continuity",4,5,20,"user-a","user-a");assert.equal(db.prepare("SELECT count(*) value FROM executive_risks WHERE organization_id=?").get("org-a").value,1);assert.equal(db.prepare("SELECT count(*) value FROM executive_risks WHERE organization_id=?").get("org-b").value,0);assert.match(db.prepare("EXPLAIN QUERY PLAN SELECT * FROM executive_risks WHERE organization_id=? AND status=? ORDER BY risk_score").get("org-a","open").detail,/executive_risks_org_status_score_idx/);db.close();
});

test("Phase 20 is permission protected, audited, automated, reportable and recoverable",()=>{
  const route=read("app/api/monitoring/compliance/route.ts"),automation=read("lib/compliance-automation.ts"),heartbeat=read("app/api/monitoring/automation/route.ts"),panel=read("app/ComplianceRiskPanel.tsx"),shell=read("app/ProductionReadinessPanel.tsx"),backup=read("app/api/security/backups/route.ts");assert.match(route,/authorize\("monitoring\.view"\)/);assert.match(route,/authorize\("monitoring\.manage"\)/);assert.match(route,/organization_id=\?1/);assert.match(route,/compliance\.settings\.update/);assert.match(route,/content-disposition/);assert.match(automation,/compliance\.evidence/);assert.match(automation,/executive\.risk\.high/);assert.match(heartbeat,/collectComplianceEvidence/);assert.match(panel,/Automated evidence register/);assert.match(panel,/Executive risk heat map/);assert.match(shell,/ComplianceRiskPanel/);assert.match(shell,/CORE BASELINE/);for(const table of["compliance_settings","compliance_controls","compliance_collection_runs","compliance_evidence_items","executive_risks","executive_risk_snapshots"])assert.match(backup,new RegExp(table));
});
