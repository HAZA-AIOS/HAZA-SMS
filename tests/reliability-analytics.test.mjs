import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { buildReliabilityRecommendations, calculateReliabilityScore, forecastCapacity, startOfUtcDay } from "../lib/reliability-analytics.ts";

const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");

test("capacity forecasting projects configured warning and limit dates",()=>{
  const day=86400000,start=Date.UTC(2026,0,1),forecast=forecastCapacity([
    {at:start,value:100},{at:start+day,value:200},{at:start+2*day,value:300},{at:start+3*day,value:400},{at:start+4*day,value:500},{at:start+5*day,value:600},
  ],1000,80);
  assert.equal(forecast.trend,"growing");
  assert.equal(forecast.growthPerDay,100);
  assert.equal(forecast.daysToLimit,4);
  assert.equal(forecast.predictedWarningAt,start+7*day);
  assert.equal(startOfUtcDay(start+day+1234),start+day);
});

test("reliability scoring and recommendations surface operational risk",()=>{
  const score=calculateReliabilityScore({uptimePercent:97,activeCritical:1,activeHigh:0,averageAcknowledgeMinutes:30,averageResolveMinutes:360,failureRatePercent:4,p95Ms:1800,slowThresholdMs:1000});
  assert.ok(score!==null&&score<90);
  const recommendations=buildReliabilityRecommendations({uptimePercent:97,activeCritical:1,activeHigh:0,averageAcknowledgeMinutes:30,averageResolveMinutes:360,failureRatePercent:4,p95Ms:1800,slowThresholdMs:1000,checksTotal:50,performanceSamples:100,recentP95Ms:1800,previousP95Ms:1000,databaseDaysToLimit:70,storageDaysToLimit:null});
  assert.equal(recommendations[0].priority,"critical");
  assert.ok(recommendations.some(item=>item.area==="Capacity"));
  assert.ok(recommendations.some(item=>item.title.includes("regression")));
});

test("long-term performance aggregates remain tenant isolated",()=>{
  const db=new DatabaseSync(":memory:");
  for(const file of readdirSync(new URL("../drizzle/",import.meta.url)).filter(file=>file.endsWith(".sql")).sort())db.exec(read(`drizzle/${file}`));
  db.exec("INSERT INTO organizations(id,name,slug) VALUES('org-a','A','a'),('org-b','B','b');");
  db.prepare("INSERT INTO performance_daily_aggregates(id,organization_id,day_start,sample_count,response_ms_total,response_ms_max,failed_count,slow_count) VALUES(?,?,?,?,?,?,?,?)").run("daily-a","org-a",startOfUtcDay(),5,1500,600,1,2);
  db.prepare("INSERT INTO performance_daily_aggregates (id,organization_id,day_start,sample_count,response_ms_total,response_ms_max,failed_count,slow_count) VALUES (?,?,?,1,?,?,?,?) ON CONFLICT(organization_id,day_start) DO UPDATE SET sample_count=sample_count+1,response_ms_total=response_ms_total+excluded.response_ms_total,response_ms_max=max(response_ms_max,excluded.response_ms_max),failed_count=failed_count+excluded.failed_count,slow_count=slow_count+excluded.slow_count,updated_at=unixepoch()*1000").run("daily-b","org-a",startOfUtcDay(),900,900,1,1);
  const aggregate=db.prepare("SELECT sample_count,response_ms_total,response_ms_max,failed_count,slow_count FROM performance_daily_aggregates WHERE organization_id=?").get("org-a");
  assert.equal(aggregate.sample_count,6);assert.equal(aggregate.response_ms_total,2400);assert.equal(aggregate.response_ms_max,900);assert.equal(aggregate.failed_count,2);assert.equal(aggregate.slow_count,3);
  assert.equal(db.prepare("SELECT count(*) value FROM performance_daily_aggregates WHERE organization_id=?").get("org-b").value,0);
  assert.match(db.prepare("EXPLAIN QUERY PLAN SELECT * FROM performance_daily_aggregates WHERE organization_id=? AND day_start>=?").get("org-a",0).detail,/performance_daily_aggregates_org_day_uq/);
  db.close();
});

test("Phase 17 analytics API and dashboard are permission protected and reportable",()=>{
  const route=read("app/api/monitoring/analytics/route.ts"),performance=read("app/api/monitoring/performance/route.ts"),panel=read("app/ReliabilityAnalyticsPanel.tsx"),monitoring=read("app/ProductionReadinessPanel.tsx"),backup=read("app/api/security/backups/route.ts");
  assert.match(route,/authorize\("monitoring\.view"\)/);
  assert.match(route,/organizationWide/);
  assert.match(route,/organization_id=\?1/);
  assert.match(route,/format.*csv/);
  assert.match(route,/content-disposition/);
  assert.match(performance,/performance_daily_aggregates/);
  assert.match(backup,/performance_daily_aggregates/);
  assert.match(panel,/Reliability analytics/);
  assert.match(panel,/Export CSV/);
  assert.match(panel,/Print \/ Save PDF/);
  assert.match(panel,/Recommended actions/);
  assert.match(monitoring,/ReliabilityAnalyticsPanel/);
});
