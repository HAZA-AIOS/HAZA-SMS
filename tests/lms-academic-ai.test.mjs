import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
function load(source,deps={}){const exports={};new Function('require','exports',ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(name=>deps[name],exports);return exports}
const helpers=load(read('lib/academic-ai.ts'));
function route({auth=true,origin=null,limit=true,upstream=200}={}){
 const audits=[];let calls=0;
 const mod=load(read('app/api/learning/ai/route.ts').replace('await fetch(', 'await globalThis.__academicAiFetch('),{
 'cloudflare:workers':{env:{OPENAI_API_KEY:'test-only',DB:{prepare:()=>({bind:(...args)=>({run:async()=>audits.push(args)})})}}},
 '../../../../lib/authorization':{authorize:async()=>auth?{organizationId:'school-a',userId:'teacher-a',activeCampusId:'campus-a'}:null},
 '../../../../lib/security':{requireSameOrigin:()=>origin,enforceRateLimit:async()=>limit,safeMetadata:JSON.stringify},
 '../../../../lib/public-forms':{boundedBody:async req=>new Uint8Array(await req.arrayBuffer()),PublicFormError:class extends Error{}},
 '../../../../lib/academic-ai':helpers});
 globalThis.__academicAiFetch=async(_url,options)=>{calls++;const body=JSON.parse(options.body);assert.equal(body.store,false);assert.equal(body.input.includes('school-a'),false);return Response.json({output:[{content:[{type:'output_text',text:'Draft lesson'}]}]},{status:upstream})};
 return {...mod,audits,calls:()=>calls};
}
const request=body=>new Request('https://school.test/api/learning/ai',{method:'POST',body:JSON.stringify(body)});
const valid={task:'lesson',topic:'Cells',grade:'Grade 6',subject:'Science',privacyConfirmed:true};
test('academic AI denies missing planning permission before provider calls',async()=>{const r=route({auth:false});assert.equal((await r.POST(request(valid))).status,403);assert.equal(r.calls(),0)});
test('academic AI enforces same-origin, rate and privacy controls',async()=>{
 let r=route({origin:new Response(null,{status:403})});assert.equal((await r.POST(request(valid))).status,403);
 r=route({limit:false});assert.equal((await r.POST(request(valid))).status,429);assert.equal(r.calls(),0);
 r=route();assert.equal((await r.POST(request({...valid,privacyConfirmed:false}))).status,400);assert.equal(r.calls(),0);
 assert.equal((await r.POST(request({...valid,task:'toString'}))).status,400);
});
test('generation returns a review-only draft and audits metadata without teaching content',async()=>{const r=route();const response=await r.POST(request(valid));assert.equal(response.status,200);const body=await response.json();assert.equal(body.draft,'Draft lesson');assert.equal(body.requiresReview,true);assert.equal(r.audits.length,1);assert.equal(JSON.stringify(r.audits).includes('Cells'),false)});
test('upstream failures never return fabricated teaching content',async()=>{const r=route({upstream:429});const response=await r.POST(request(valid));assert.equal(response.status,503);assert.equal((await response.json()).draft,undefined);assert.equal(r.audits.length,0)});
test('response extraction excludes tool content',()=>{assert.equal(helpers.responseText({output:[{content:[{type:'tool',text:'secret'},{type:'output_text',text:'lesson'}]}]}),'lesson')});
