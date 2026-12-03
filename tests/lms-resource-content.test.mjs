import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
const root=new URL('..',import.meta.url),read=p=>readFileSync(new URL(p,root),'utf8');
function load(source,deps){const exports={};new Function('require','exports',ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(name=>{assert.ok(deps[name],`Missing dependency ${name}`);return deps[name]},exports);return exports;}
const content=load(read('lib/resource-content.ts'),{});
const long='Lesson plan\n'+'Cell structure. خلیہ۔\n'.repeat(230)+'END OF FULL LESSON';
function setup(){
 const sql=new DatabaseSync(':memory:');
 for(const file of readdirSync(new URL('drizzle',root)).filter(x=>/^\d{4}_.+\.sql$/.test(x)).sort())sql.exec(read('drizzle/'+file));
 sql.exec('PRAGMA foreign_keys=OFF');
 let writes=0,uploads=0;
 const prepare=query=>({bind:(...values)=>{
   const order=[];const text=query.replace(/\?(\d+)/g,(_,n)=>{order.push(values[Number(n)-1]);return '?'});
   return {run:async()=>{writes++;return sql.prepare(text).run(...order)},first:async()=>sql.prepare(text).get(...order)||null,all:async()=>({results:sql.prepare(text).all(...order)})};
 }});
 const env={DB:{prepare,batch:async statements=>{sql.exec('BEGIN');try{const out=[];for(const st of statements)out.push(await st.run());sql.exec('COMMIT');return out}catch(error){sql.exec('ROLLBACK');throw error}}},BUCKET:{put:async()=>{uploads++},delete:async()=>{}}};
 const auth={organizationId:'test-org',userId:'test-user',activeCampusId:'test-campus',organizationWide:true,allowedCampusIds:new Set(['test-campus']),campuses:[],permissions:new Set(['resources.manage']),linkedStudentId:null,linkedGuardianId:null,linkedStaffId:null};
 const common={'cloudflare:workers':{env},authorization:{authorize:async()=>auth,canAccessCampus:(_a,c)=>c==='test-campus'},security:{requireSameOrigin:()=>null,enforceRateLimit:async()=>true,safeMetadata:JSON.stringify},content};
 function module(path,depth){return load(read(path),{'cloudflare:workers':common['cloudflare:workers'],[depth+'lib/demo-school']:{demoSourceSchoolId:'source-school'},[depth+'lib/authorization']:common.authorization,[depth+'lib/security']:common.security,[depth+'lib/resource-content']:content});}
 return {sql,legacy:module('app/api/learning/route.ts','../../../'),resources:module('app/api/learning/resources/route.ts','../../../../'),writes:()=>writes,uploads:()=>uploads};
}
const request=(body,method='POST')=>new Request('https://school.test/api/learning',{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
test('long AI draft is saved, reloaded and edited without losing its ending',async()=>{
 const t=setup();assert.ok(long.length>4749);
 const r=await t.legacy.POST(request({kind:'resource',title:'Cells',description:long,status:'draft',campusId:'test-campus'}));assert.equal(r.status,200);const {id}=await r.json();
 assert.equal(t.sql.prepare('SELECT description FROM learning_resources WHERE id=?').get(id).description,long);
 const list=await t.resources.GET();assert.equal(list.status,200);const saved=(await list.json()).resources.find(x=>x.id===id);assert.equal(saved.description,long);assert.equal(saved.status,'draft');
 const edited=long+'\nTeacher reviewed.';const updated=await t.resources.PATCH(request({entity:'resource',id,title:'Cells reviewed',description:edited,audience:'teachers'},'PATCH'));assert.equal(updated.status,200);assert.equal(t.sql.prepare('SELECT description FROM learning_resources WHERE id=?').get(id).description,edited);t.sql.close();
});
test('shared resource boundary accepts 20,000 characters and rejects 20,001 without writing',async()=>{
 const t=setup();const exact='x'.repeat(content.RESOURCE_TEXT_LIMIT);
 assert.equal((await t.legacy.POST(request({kind:'resource',title:'Boundary',description:exact}))).status,200);
 assert.equal(t.sql.prepare('SELECT length(description) size FROM learning_resources').get().size,20000);
 const before=t.writes();const response=await t.legacy.POST(request({kind:'resource',title:'Too long',description:exact+'x'}));assert.equal(response.status,400);assert.match((await response.json()).error,/20,000/);assert.equal(t.writes(),before);t.sql.close();
});
test('link resources and initial versions preserve long content; oversize edits leave saved content intact',async()=>{
 const t=setup();const r=await t.resources.POST(request({action:'create_resource',title:'Full lesson',description:long,externalUrl:'https://example.org/lesson'}));assert.equal(r.status,200);const {id}=await r.json();
 assert.equal(t.sql.prepare('SELECT description FROM learning_resource_versions WHERE resource_id=?').get(id).description,long);
 const before=t.writes();assert.equal((await t.resources.PATCH(request({entity:'resource',id,title:'Bad edit',description:'x'.repeat(20001)},'PATCH'))).status,400);assert.equal(t.writes(),before);assert.equal(t.sql.prepare('SELECT description FROM learning_resources WHERE id=?').get(id).description,long);t.sql.close();
});
test('file and version uploads preserve complete content and reject excessive notes before storage',async()=>{
 const t=setup();const form=new FormData();form.set('file',new File(['Teaching notes'],'lesson.txt',{type:'text/plain'}));form.set('title','File lesson');form.set('description',long);
 const r=await t.resources.POST(new Request('https://school.test/api/learning/resources',{method:'POST',body:form}));assert.equal(r.status,200);const {id}=await r.json();assert.equal(t.sql.prepare('SELECT description FROM learning_resources WHERE id=?').get(id).description.replaceAll('\r\n','\n'),long);
 const version=new FormData();version.set('file',new File(['Updated notes'],'lesson2.txt',{type:'text/plain'}));version.set('resourceId',id);version.set('title','Updated file');
 assert.equal((await t.resources.POST(new Request('https://school.test/api/learning/resources',{method:'POST',body:version}))).status,200);assert.equal(t.sql.prepare('SELECT description FROM learning_resource_versions WHERE resource_id=? ORDER BY version_no DESC LIMIT 1').get(id).description.replaceAll('\r\n','\n'),long);
 const bad=new FormData();bad.set('file',new File(['Test'],'bad.txt',{type:'text/plain'}));bad.set('description','x'.repeat(20001));const before=t.uploads();assert.equal((await t.resources.POST(new Request('https://school.test/api/learning/resources',{method:'POST',body:bad}))).status,400);assert.equal(t.uploads(),before);t.sql.close();
});
