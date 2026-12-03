import {register,sampleIdentity,request,reportDeps} from './support/report-print-fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function load(source,deps={}){const exports={};new Function('require','exports',ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(name=>deps[name],exports);return exports}
const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const definitions=load(read('lib/lms-report-definitions.ts'));
const lib=load(read('lib/lms-reports.ts'),{'./lms-report-definitions':definitions});
const filters={campusId:'',academicYearId:'y1',gradeId:'',classId:'',sectionId:'',subjectId:'',termId:''};
const auth={organizationId:'org-a',userId:'teacher-user',organizationWide:false,allowedCampusIds:new Set(['c1']),linkedStaffId:'teacher'};
const queries={};
function add(name,kind,a=auth,f=filters,term){const q=lib.reportQuery(a,f,term,1792800000000);queries[name]={sql:`${q.cte}, report_rows AS (${q.bodies[kind]}) SELECT * FROM report_rows ORDER BY ${q.orders[kind]}`,values:q.values};}
for(const kind of Object.keys(lib.reportDefinitions))add(kind,kind);
add('leadership','engagement',{...auth,organizationWide:true,linkedStaffId:null});
add('restrictedCampus','engagement',{...auth,linkedStaffId:null});
add('emptyAllowed','engagement',{...auth,allowedCampusIds:new Set(),linkedStaffId:null});
add('emptyTerm','engagement',auth,filters,{starts_on:'2026-09-01',ends_on:'2026-09-30'});
add('section2','engagement',auth,{...filters,sectionId:'s2'});
const fixtures=JSON.parse(execFileSync('python',['tests/fixtures/lms-report-sql.py'],{cwd:new URL('..',import.meta.url),input:JSON.stringify(queries),encoding:'utf8'}));
test('reports execute against real migrated schema and deduplicate submission attempts',()=>{assert.equal(fixtures.engagement.length,1);const r=fixtures.engagement[0];assert.equal(r.student,'stu1');assert.equal(r.assigned,2);assert.equal(r.submitted,1);assert.equal(r.missing,1);assert.equal(r.completion,50);assert.equal(r.average,80)});
test('teacher, section, campus and tenant boundaries survive all-scope queries',()=>{assert.deepEqual(fixtures.emptyAllowed,[]);assert.deepEqual(fixtures.section2,[]);assert.ok(fixtures.restrictedCampus.every(r=>r.campus==='c1'));assert.ok(fixtures.leadership.some(r=>r.campus==='c2'));assert.ok(fixtures.leadership.every(r=>r.campus!=='c3'));assert.ok(fixtures.engagement.every(r=>r.subject==='science'&&r.section==='s1'));assert.deepEqual(fixtures.emptyTerm,[])});
test('published grade trends and objective evidence exclude draft grades',()=>{assert.equal(fixtures.progress[0].grades,1);assert.equal(fixtures.progress[0].average,80);assert.equal(fixtures.objectives[0].activities,2);assert.equal(fixtures.objectives[0].grades,1);assert.equal(fixtures.objectives[0].average,80)});
test('coverage and student evidence retain accurate scoped counts',()=>{assert.equal(fixtures.syllabus[0].planned,2);assert.equal(fixtures.syllabus[0].coverage,50);assert.equal(fixtures.syllabus[0].overdue,1);assert.equal(fixtures.coverage[0].planned,2);assert.equal(fixtures.coverage[0].coverage,50);assert.equal(fixtures.portfolios[0].entries,2);assert.equal(fixtures.interventions.length,1);assert.equal(fixtures.interventions[0].updates,1);assert.equal(fixtures.interventions[0].overdue,'Yes')});
test('CSV neutralizes formulas after whitespace and print output escapes student content',()=>{const csv=lib.reportCsv('engagement',[{student:'  =HYPERLINK("bad")',subject:'safe,quoted'}]);assert.ok(csv.includes("'  =HYPERLINK"));assert.ok(csv.includes('"safe,quoted"'));const definition=lib.reportDefinitions['engagement'];const html=register.registerReport(request,sampleIdentity,definition.title,Object.entries(definition.columns),[{student:'<script>bad</script>'}],[],true);assert.ok(!html.includes('<script>bad'));assert.ok(html.includes('&lt;script&gt;'));assert.ok(html.includes('fileId=test-logo'));assert.ok(html.includes('Example School'))});
function route(overrides={}){return load(read('app/api/learning/reports/route.ts'),{
 'cloudflare:workers':{env:{DB:{prepare:()=>{throw Error('Unauthorized requests must not access data')}}}},
 '../../../../lib/authorization':{authorize:async()=>({...auth,permissions:new Set(['lms.analytics.view']),campuses:[],...overrides}),canAccessCampus:(a,c)=>a.organizationWide||a.allowedCampusIds.has(c)},
 '../../../../lib/security':{enforceRateLimit:async()=>true,safeMetadata:JSON.stringify},'../../../../lib/lms-reports':lib});}
test('report endpoint rejects student and guardian identities and unauthorized campuses',async()=>{for(const extra of[{linkedStudentId:'student'},{linkedGuardianId:'guardian'}])assert.equal((await route(extra).GET(new Request('https://school.test/api/learning/reports'))).status,403);assert.equal((await route().GET(new Request('https://school.test/api/learning/reports?campusId=c2&format=csv'))).status,403);assert.equal((await route().GET(new Request('https://school.test/api/learning/reports?report=toString'))).status,400)});
function dataRoute(total=1){const audits=[];let reads=0;const mod=load(read('app/api/learning/reports/route.ts'),{
 'cloudflare:workers':{env:{DB:{prepare:(sql)=>({bind:(...values)=>({first:async()=>({total,assigned:2,submitted:1,overdue:1,completion:50}),all:async()=>{reads++;return {results:fixtures.engagement}},run:async()=>{audits.push(values)}})})}}},
 '../../../../lib/authorization':{authorize:async()=>({...auth,permissions:new Set(['lms.analytics.view']),campuses:[]}),canAccessCampus:()=>true},
 '../../../../lib/security':{enforceRateLimit:async()=>true,safeMetadata:JSON.stringify},'../../../../lib/lms-reports':lib});return {...mod,audits,reads:()=>reads};}
test('JSON report returns whole-scope totals separately from page data',async()=>{const r=dataRoute(65);const response=await r.GET(new Request('https://school.test/api/learning/reports?campusId=c1'));assert.equal(response.status,200);const body=await response.json();assert.equal(body.total,65);assert.equal(body.pageSize,50);assert.equal(body.summary.completion,50);assert.equal(body.rows[0].average,80);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(r.audits.length,1);assert.equal(JSON.stringify(r.audits).includes('stu1'),false)});
test('CSV exports remain permission-checked, audited and bounded',async()=>{let r=dataRoute(10001);assert.equal((await r.GET(new Request('https://school.test/api/learning/reports?format=csv'))).status,400);assert.equal(r.reads(),0);r=dataRoute();const response=await r.GET(new Request('https://school.test/api/learning/reports?format=csv'));assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/text\/csv/);assert.match(await response.text(),/stu1/);assert.ok(r.audits[0].includes('learning.report.export'))});
