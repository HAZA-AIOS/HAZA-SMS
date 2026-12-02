import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,read,load} from './support/assessment-fixture.mjs';
const progression=load(read('lib/mastery-progression.ts'));
const evidence=load(read('lib/mastery-evidence.ts'));
const safety=load(read('lib/assessment-safety.ts'));
const {pathwayProgress}=load(read('lib/mastery-pathways.ts'),{'./mastery-progression':progression,'./mastery-evidence':evidence,'./assessment-safety':safety,'./assessment-builder':{}});

function fixture(){
 const t=setup(),policy={version:1,levels:Array.from({length:5},(_,i)=>({level:i+1,label:`Level ${i+1}`,requiredTopics:['Addition'],minimumTopicPercent:70,minimumQuestionsPerTopic:1,cooldownHours:24}))};
 t.sql.prepare("INSERT INTO lms_mastery_pathways(id,organization_id,campus_id,academic_year_id,class_id,subject_id,policy_json,created_at) VALUES('path','org','campus','year','class','math',?,1)").run(JSON.stringify(policy));
 for(let i=1;i<=5;i++){
  t.sql.prepare("INSERT INTO lms_assessments(id,organization_id,campus_id,academic_year_id,class_id,subject_id,title,status,duration_minutes,max_attempts,show_result,published_version) VALUES(?,'org','campus','year','class','math',?,'published',30,3,1,1)").run(`level${i}`,`Level ${i}`);
  t.sql.prepare("INSERT INTO lms_mastery_pathway_assessments(organization_id,pathway_id,assessment_id,level,published_version) VALUES('org','path',?,?,1)").run(`level${i}`,i);
 }
 return t;
}
test('mastery is recomputed from matching finalized evidence and corrected results relock levels',async()=>{
 const t=fixture(),snap={legacy:false,questions:[{id:'q',question_type:'short_answer',awarded_points:2,metadata_json:JSON.stringify({topic:'Addition'})}]};
 t.sql.prepare("INSERT INTO lms_assessment_attempts(id,organization_id,assessment_id,student_id,started_at,submitted_at,status,state_version,snapshot_json,total_score) VALUES('a','org','level1','student',100,200,'graded',1,?,2)").run(JSON.stringify(snap));
 t.sql.exec("INSERT INTO lms_assessment_responses(id,organization_id,attempt_id,question_id,auto_score) VALUES('r','org','a','q',2); INSERT INTO lms_mastery_finalizations(organization_id,attempt_id,attempt_version,finalized_at) VALUES('org','a',1,201)");
 let p=await pathwayProgress(t.env.DB,'org','path','student',1000);assert.equal(p.progress[0].completed,true);assert.equal(p.progress[1].unlocked,true);assert.equal(p.progress[0].nextAttemptAt,200+24*3600000);
 t.sql.exec("UPDATE lms_assessment_attempts SET state_version=2 WHERE id='a'");p=await pathwayProgress(t.env.DB,'org','path','student',1000);assert.equal(p.progress[0].completed,false);assert.equal(p.progress[1].unlocked,false);assert.equal(p.progress[0].nextAttemptAt,200+24*3600000);
 const other=await pathwayProgress(t.env.DB,'org','path','peer',1000);assert.equal(other.progress[0].completed,false);t.sql.close();
});
test('unreleased and wrong-version evidence does not unlock a pathway',async()=>{
 const t=fixture(),snap={legacy:false,questions:[{id:'q',question_type:'short_answer',awarded_points:2,metadata_json:JSON.stringify({topic:'Addition'})}]};
 t.sql.prepare("INSERT INTO lms_assessment_attempts(id,organization_id,assessment_id,student_id,started_at,submitted_at,status,state_version,snapshot_json,total_score) VALUES('a','org','level1','student',100,200,'graded',1,?,2)").run(JSON.stringify(snap));
 t.sql.exec("INSERT INTO lms_assessment_responses(id,organization_id,attempt_id,question_id,auto_score) VALUES('r','org','a','q',2); INSERT INTO lms_mastery_finalizations(organization_id,attempt_id,attempt_version,finalized_at) VALUES('org','a',1,201); UPDATE lms_assessments SET show_result=0 WHERE id='level1'");
 assert.equal((await pathwayProgress(t.env.DB,'org','path','student',1000)).progress[1].unlocked,false);
 t.sql.exec("UPDATE lms_assessments SET show_result=1,published_version=2 WHERE id='level1'");assert.equal((await pathwayProgress(t.env.DB,'org','path','student',1000)).progress[1].unlocked,false);t.sql.close();
});
