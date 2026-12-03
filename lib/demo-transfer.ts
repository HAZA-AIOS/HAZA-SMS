import type {D1Database} from "@cloudflare/workers-types";
import registry from "./demo-relations.json";
import {demoSchoolId, demoActorId, type DemoGroup} from "./demo-school";
import {demoSessionPrefix} from "./demo-session-cleanup";

type Table = {cols:string[]; parents:Record<string,string>; children:Record<string,string[]>};
const schema:Record<string,Table> = registry;
const literal = (v:string) => "'" + v.replaceAll("'", "''") + "'";
const locked = ["lms_badge_events","lms_certificate_events","lms_certificates","lms_badge_awards","lms_mastery_pathway_assessments","lms_mastery_pathways","lms_question_versions","lms_assessment_versions"];
const derived = new Set(["lms_assessment_attempts","lms_assessment_responses","lms_attempt_questions","lms_attempt_adjustments","lms_mastery_voids","families","student_guardians","enrollment_events","managed_accounts","organization_memberships","campus_memberships","membership_roles","managed_account_sessions","lms_badge_awards","lms_badge_events","lms_certificates","lms_certificate_events","assignment_objectives","assignment_rubrics","lms_assessment_questions","lms_mastery_pathway_assessments","lms_mastery_finalizations"]);
const contexts:Record<string,{fields:string[];parents:Record<string,string>}> = {
  sections:{fields:["name","code"],parents:{class_id:"classes",campus_id:"campuses"}},
  classes:{fields:["name","code","sort_order"],parents:{campus_id:"campuses",grade_level_id:"grade_levels",academic_year_id:"academic_years"}},
  grade_levels:{fields:["name","code","stage","sort_order"],parents:{}},
  academic_years:{fields:["name","starts_on","ends_on","is_current"],parents:{}},
  subjects:{fields:["name","code","subject_type"],parents:{campus_id:"campuses"}},
  campuses:{fields:["name","code","is_main"],parents:{}},
  roles:{fields:["name","key","scope"],parents:{}},
  families:{fields:["family_name","family_code"],parents:{}}
};
const org = literal(demoSchoolId);
const actor = literal(demoActorId);
const q = (name:string) => '"'+name.replaceAll('"','""')+'"';
const contextId = (table:string,value:string) => `('haza-demo-context:${table}:' || ${value})`;
const transferBuffer="school_demo_transfer_rows";

export async function transferDemoGroup(db:D1Database,source:string,user:string,membership:string,group:DemoGroup,apply:boolean) {
  if(source===demoSchoolId) throw Error("The demo school cannot be its own source.");
  const src=literal(source), run=literal(crypto.randomUUID()), prefix=await demoSessionPrefix(source);
  const queries:string[]=[];
  const commands=(sql:string)=>queries.push(sql);
  const buffer=(name:string)=>`run=${run} AND entity=${literal(name)}`;
  const ids=(name:string)=>`(SELECT record_id FROM ${transferBuffer} WHERE ${buffer(name)} AND record_id IS NOT NULL)`;
  const rowset=(name:string)=>`(SELECT source_row FROM ${transferBuffer} WHERE ${buffer(name)})`;
  const pattern = group==="learning" ? `s.id GLOB ${literal(prefix+'*')} AND s.id NOT GLOB ${literal(prefix+'curriculum-*')}` : `s.id GLOB ${literal(prefix+'curriculum-g'+group.at(-1)+'-*')}`;
  const json=(cols:string[])=>cols.length?`json_object(${cols.map(c=>literal(c)+',s.'+q(c)).join(',')})`:"NULL";
  function stage(table:string,condition:string) {
    const t=schema[table], cols=locked.includes(table)?t.cols:Object.keys(t.parents).filter(c=>contexts[t.parents[c]]);
    if(table==="lms_rubrics")cols.push("grade_level_id");
    commands(`INSERT INTO ${transferBuffer}(run,entity,source_row,record_id,payload) SELECT ${run},${literal(table)},s.rowid,${t.cols.includes('id')?'s.id':'NULL'},${json(cols)} FROM ${q(table)} s WHERE ${t.cols.includes('organization_id')?'s.organization_id='+src+' AND ':''}(${condition})`);
  }
  for(const table of Object.keys(schema)) if(!derived.has(table))stage(table,pattern);
  const belongs=(col:string,t:string)=>`s.${q(col)} IN ${ids(t)}`;
  // Join rows are fictional only when every participant is fictional.
  for(const [table,links] of Object.entries({
    lms_assessment_attempts:{student_id:"students",assessment_id:"lms_assessments"},
    lms_assessment_responses:{attempt_id:"lms_assessment_attempts",question_id:"lms_questions"},
    lms_attempt_questions:{attempt_id:"lms_assessment_attempts",question_id:"lms_questions"},
    lms_attempt_adjustments:{attempt_id:"lms_assessment_attempts"},
    lms_mastery_voids:{attempt_id:"lms_assessment_attempts"},
    student_guardians:{student_id:"students",guardian_id:"guardians"},assignment_objectives:{assignment_id:"assignments",objective_id:"learning_objectives"},
    assignment_rubrics:{assignment_id:"assignments",rubric_id:"lms_rubrics"},lms_assessment_questions:{assessment_id:"lms_assessments",question_id:"lms_questions"},
    lms_mastery_pathway_assessments:{pathway_id:"lms_mastery_pathways",assessment_id:"lms_assessments"},
    lms_mastery_finalizations:{attempt_id:"lms_assessment_attempts"},lms_badge_awards:{student_id:"students",pathway_id:"lms_mastery_pathways"},
    lms_badge_events:{award_id:"lms_badge_awards"},lms_certificates:{student_id:"students",pathway_id:"lms_mastery_pathways"},
    lms_certificate_events:{certificate_id:"lms_certificates"},enrollment_events:{student_id:"students"}
  }))stage(table,Object.entries(links).map(([c,t])=>belongs(c,t)).join(" AND "));
  stage("families",`s.id IN (SELECT family_id FROM guardians WHERE id IN ${ids("guardians")}) AND (s.id GLOB ${literal(prefix+'*')} OR (lower(s.family_name) LIKE 'demo%' AND NOT EXISTS(SELECT 1 FROM guardians g WHERE g.family_id=s.id AND g.id NOT IN ${ids("guardians")})))`);
  stage("managed_accounts",`(${["student_id","guardian_id","staff_id"].map((c,i)=>belongs(c,["students","guardians","staff"][i])).join(" OR ")}) AND EXISTS(SELECT 1 FROM users u WHERE u.id=s.user_id AND (u.email LIKE '%@managed.haza-sms.invalid' OR u.email LIKE '%@school.invalid')) AND NOT EXISTS(SELECT 1 FROM organization_memberships m WHERE m.user_id=s.user_id AND m.organization_id!=${src})`);
  stage("organization_memberships",`s.user_id IN (SELECT user_id FROM managed_accounts WHERE id IN ${ids("managed_accounts")})`);
  for(const name of ["campus_memberships","membership_roles"])stage(name,belongs("membership_id","organization_memberships"));
  stage("managed_account_sessions",belongs("account_id","managed_accounts"));

  function mappings(table:string) {return table==="lms_rubrics"?{...schema[table].parents,grade_level_id:"grade_levels"}:schema[table].parents;}
  const contextNames=Object.keys(contexts);
  for(const name of contextNames) {
    const references=new Map<string,string[]>();
    for(const [t,s] of [...Object.keys(schema).map(t=>[t,mappings(t)] as const),...contextNames.map(t=>["ctx_"+t,contexts[t].parents] as const)]){
      for(const [col,target] of Object.entries(s)) if(target===name)references.set(col,[...(references.get(col)??[]),t]);
    }
    const reads=[...references].map(([col,tables])=>`SELECT json_extract(payload,'$.${col}') FROM ${transferBuffer} WHERE run=${run} AND entity IN (${tables.map(literal)})`);
    const c=contexts[name];
    commands(`INSERT INTO ${transferBuffer}(run,entity,source_row,record_id,payload) SELECT ${run},'ctx_${name}',s.rowid,s.id,${json(Object.keys(c.parents))} FROM ${q(name)} s WHERE s.organization_id=${src} AND s.id NOT IN ${ids(name)} AND (${reads.map(query=>"s.id IN ("+query+")").join(" OR ")})`);
  }

  // Protect real dependents, including foreign keys declared by modules outside Learning.
  const blockers:{table:string;field:string;sql:string}[]=[];
  for(const [parent,t] of Object.entries(schema)) for(const [child,cols] of Object.entries(t.children))for(const col of cols){
    blockers.push({table:child,field:col,sql:`EXISTS(SELECT 1 FROM ${q(child)} c WHERE c.${q(col)} IN ${ids(parent)} ${schema[child]?'AND c.rowid NOT IN '+rowset(child):''})`});
  }
  for(const [table,t] of Object.entries(schema)) for(const [col,parent] of Object.entries(mappings(table))){
    if(parent==="users"||parent==="organizations")continue;
    const valid=[...(schema[parent]? [ids(parent)] : []),...(contexts[parent]? [ids("ctx_"+parent)] : [])];
    blockers.push({table,field:col,sql:`EXISTS(SELECT 1 FROM ${q(table)} s WHERE s.rowid IN ${rowset(table)} AND s.${q(col)} IS NOT NULL ${valid.map(v=>'AND s.'+q(col)+' NOT IN '+v).join(' ')})`});
  }
  const checkStart=queries.length;
  for(let i=0;i<blockers.length;i+=4)commands(blockers.slice(i,i+4).map(b=>`SELECT ${literal(b.table+'.'+b.field)} AS dependency WHERE ${b.sql}`).join(" UNION ALL "));
  const countAt=queries.length;
  commands(`SELECT entity,COUNT(*) AS n FROM ${transferBuffer} WHERE run=${run} GROUP BY entity`);
  const backupAt=queries.length;
  commands(`SELECT id FROM backup_runs WHERE organization_id=${src} AND status='completed' AND created_at>=unixepoch()*1000-86400000 ORDER BY created_at DESC LIMIT 1`);
  if(apply) {
    // The guards run again inside the same transaction as the transfer, including on retries.
    for(let i=0;i<blockers.length;i+=16)commands(`INSERT INTO ${transferBuffer}(run,entity,source_row) SELECT ${run},'blocked',-1 WHERE ${blockers.slice(i,i+16).map(b=>b.sql).join(' OR ')}`);
    commands(`INSERT INTO organizations(id,name,slug,abbreviation) VALUES(${org},'HAZA Demo School','haza-demo-school','DEMO') ON CONFLICT(id) DO NOTHING`);
    commands(`INSERT INTO users(id,email,display_name,status) VALUES(${actor},'demo-template@system.haza-sms.invalid','Demo school','inactive') ON CONFLICT(id) DO NOTHING`);
    const mapped=(parent:string,v:string)=>`CASE WHEN ${v} IN ${ids('ctx_'+parent)} THEN ${contextId(parent,v)} ELSE ${v} END`;
    for(const name of [...contextNames].reverse()){
      const c=contexts[name], cols=["id","organization_id",...c.fields,...Object.keys(c.parents)];
      const fields=c.fields.map(col=>name==="campuses"&&col==="name"?"CASE WHEN s.is_main=1 THEN 'Demo Main Campus' ELSE 'Demo Branch Campus' END":name==="families"?(col==="family_name"?"'Demo Family'":contextId("families","s.id")):'s.'+q(col));
      commands(`INSERT INTO ${q(name)}(${cols.map(q)}) SELECT ${[contextId(name,"s.id"),org,...fields,...Object.entries(c.parents).map(([col,p])=>mapped(p,'s.'+q(col)))]} FROM ${q(name)} s WHERE s.id IN ${ids('ctx_'+name)} ON CONFLICT(id) DO NOTHING`);
    }
    const needBackup=locked.map(t=>`EXISTS(SELECT 1 FROM ${transferBuffer} WHERE ${buffer(t)})`).join(" OR ");
    commands(`INSERT INTO operational_cleanup_authorizations(organization_id,actor_membership_id,backup_id,expires_at) SELECT ${src},${literal(membership)},(SELECT id FROM backup_runs WHERE organization_id=${src} AND status='completed' AND created_at>=unixepoch()*1000-86400000 ORDER BY created_at DESC LIMIT 1),unixepoch()*1000+60000 WHERE ${needBackup}`);
    for(const t of locked)commands(`DELETE FROM ${q(t)} WHERE rowid IN ${rowset(t)}`);
    function replacement(t:string,col:string,old:string):string {
      const parent=mappings(t)[col];
      if(col==="snapshot_json" && (t==="lms_question_versions" || t==="lms_assessment_versions")){
        const scope:Record<string,string>={campus_id:"campuses",class_id:"classes",grade_level_id:"grade_levels",academic_year_id:"academic_years",section_id:"sections",subject_id:"subjects"};
        const branches=Object.entries(scope).map(([key,table])=>`WHEN j.key=${literal(key)} AND j.value IN ${ids("ctx_"+table)} THEN ${contextId(table,"j.value")}`).join(" ");
        return `(WITH RECURSIVE refs AS (SELECT j.fullkey path, CASE WHEN j.key='organization_id' AND j.value=${src} THEN ${org} ${branches} END v FROM json_tree(${old}) j WHERE j.type='text'), changes AS (SELECT path,v,row_number() OVER (ORDER BY path) n FROM refs WHERE v IS NOT NULL), patched(step,doc) AS (SELECT 0,${old} UNION ALL SELECT step+1,json_set(doc,c.path,c.v) FROM patched JOIN changes c ON c.n=step+1) SELECT doc FROM patched ORDER BY step DESC LIMIT 1)`;
      }
      if(col==="organization_id")return org;
      if(t==="organization_memberships"&&col==="status")return "'suspended'";
      if(contexts[parent])return mapped(parent,old);
      if(parent==="users"&&col!=="user_id")return `CASE WHEN ${old} IS NOT NULL THEN ${actor} END`;
      return old;
    }
    for(const [t,meta] of Object.entries(schema)){
      if(locked.includes(t))continue;
      if(t==="managed_account_sessions"){commands(`DELETE FROM managed_account_sessions WHERE rowid IN ${rowset(t)}`);continue;}
      const changes=meta.cols.map(col=>[col,replacement(t,col,q(col))]).filter(([col,v])=>v!==q(col));
      if(changes.length)commands(`UPDATE ${q(t)} SET ${changes.map(([c,v])=>q(c)+'='+v)} WHERE rowid IN ${rowset(t)}`);
    }
    for(const t of [...locked].reverse()){
      const cols=schema[t].cols;
      commands(`INSERT INTO ${q(t)}(${cols.map(q)}) SELECT ${cols.map(c=>replacement(t,c,`json_extract(b.payload,'$.${c}')`))} FROM ${transferBuffer} b WHERE ${buffer(t)}`);
    }
    commands(`DELETE FROM operational_cleanup_authorizations WHERE organization_id=${src} AND actor_membership_id=${literal(membership)} AND (${needBackup})`);
    commands(`INSERT INTO audit_logs(id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES(${run},${src},${literal(user)},'demo_school.transfer','demo_school',${org},'success',(SELECT json_object('group',${literal(group)},'counts',json_group_object(entity,n)) FROM (SELECT entity,count(*) n FROM ${transferBuffer} WHERE run=${run} GROUP BY entity)))`);
  }
  commands(`DELETE FROM ${transferBuffer} WHERE run=${run}`);
  const result=await db.batch<Record<string,unknown>>(queries.map(sql=>db.prepare(sql)));
  const counts=Object.fromEntries(result[countAt].results.map(r=>[String(r.entity),Number(r.n)]));
  return {group,counts,blockers:[...new Set(result.slice(checkStart,countAt).flatMap(r=>r.results.map(x=>String(x.dependency))))],needsBackup:locked.some(t=>counts[t])&&!result[backupAt].results.length};
}
