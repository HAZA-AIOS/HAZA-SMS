import assert from 'node:assert/strict';
import test from 'node:test';
import {load,read,setup} from './support/assessment-fixture.mjs';
const archive=load(read('lib/learning-archive.ts'),{});
test('active workspaces omit archived and deleted content without mutating retained history',()=>{
 const data={frameworks:[{id:'active',status:'active'},{id:'archived',status:'archived'}],objectives:[{id:'draft',status:'draft'},{id:'approved',status:'approved'},{id:'deleted',status:'deleted'}],entries:[{id:'grade',status:'released'}],attempts:[{id:'old',status:'archived'}],canManage:true};
 const result=archive.activeLearningData(data);
 assert.deepEqual(result.frameworks.map(x=>x.id),['active']);assert.deepEqual(result.objectives.map(x=>x.id),['draft','approved']);assert.equal(result.entries.length,1);assert.equal(result.attempts.length,1);assert.equal(data.frameworks.length,2);assert.equal(result.canManage,true);
});
test('archive register shows retained records of each kind and excludes active rows',()=>{
 const result=archive.archivedLearningRows({frameworks:[{id:'f',name:'Old framework',status:'archived'},{id:'a',status:'active'}],domains:[{id:'f',name:'Old domain',status:'archived'}]}, {frameworks:'Framework',domains:'Domain'});
 assert.equal(result.length,2);assert.equal(new Set(result.map(x=>x.archiveKey)).size,2);assert.deepEqual(result.map(x=>x.archiveKind),['Framework','Domain']);
});
test('syllabus archive query keeps campus and teacher scope; ordinary GET stays active-only',async()=>{
 const t=setup();t.teacher();t.setAuth({permissions:new Set(['learning.view','resources.manage']),campuses:[]});
 const route=load(read('app/api/syllabus/route.ts'),{'cloudflare:workers':{env:t.env},'../../../lib/authorization':{authorize:async p=>t.getAuth().permissions.has(p)?t.getAuth():null,canAccessCampus:(a,id)=>a.organizationWide||a.allowedCampusIds.has(id)},'../../../lib/security':{requireSameOrigin:()=>null,enforceRateLimit:async()=>true,safeMetadata:JSON.stringify}});
 t.sql.exec(`INSERT INTO syllabus_items(id,organization_id,campus_id,academic_year_id,class_id,subject_id,title,status,created_by) VALUES('live','org','campus','year','class','math','Current topic','active','teacher'),('old','org','campus','year','class','math','Old topic','archived','teacher'),('wrong-scope','org','campus','year','wrong','math','Other class','archived','teacher'),('other-campus','org','campus2','year','class','math','Other campus','archived','teacher'),('foreign-old','other','foreign','year','class','math','Other school','archived','teacher');`);
 const current=await route.GET(new Request('https://school.test/api/syllabus'));assert.equal(current.status,200);assert.deepEqual((await current.json()).items.map(x=>x.id),['live']);
 const old=await route.GET(new Request('https://school.test/api/syllabus?view=archived'));assert.equal(old.status,200);assert.deepEqual((await old.json()).items.map(x=>x.id),['old']);
 t.setAuth({linkedStudentId:'student',linkedStaffId:null});assert.equal((await route.GET(new Request('https://school.test/api/syllabus?view=archived'))).status,403);t.sql.close();
});
test('learning confirmation flows use in-screen dialogs rather than native browser APIs',()=>{
 for(const name of ['LearningPanel','CurriculumObjectivesPanel','AcademicPlanningPanel','AdvancedResourceLibraryPanel','LearningActivitiesPanel','LmsGradebookPanel','QuestionBankAssessmentsPanel','StudentPortfoliosPanel','ProgressInterventionsPanel','SyllabusCoveragePanel','AssessmentRunner','AssessmentTimingControls','AssessmentGradebook','MasteryPanel','QuestionBankStudio','AssessmentBuilder']){
  const source=read(`app/${name}.tsx`);assert.doesNotMatch(source,/(?<![\w.])(?:window\.)?(?:confirm|prompt|alert)\(/,name);assert.match(source,/useAppDialogs/,name);
 }
});
