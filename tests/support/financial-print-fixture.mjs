import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import ts from 'typescript';
const root=new URL('../../',import.meta.url).pathname;
export function financialModules(env,authorization){
 const modules=new Map();
 function load(path){
  if(path.endsWith('/lib/authorization.ts'))return {ensureTemplatesAccess:async()=>{},...authorization};
  if(path.endsWith('/lib/security.ts'))return {requireSameOrigin:r=>r.headers.get('origin')==='https://school.test'?null:new Response('Forbidden',{status:403}),safeMetadata:JSON.stringify};
  if(modules.has(path))return modules.get(path);
  const out={};modules.set(path,out);
  new Function('require','exports',ts.transpile(readFileSync(path,'utf8'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(name=>name==='cloudflare:workers'?{env}:load(resolve(dirname(path),name+'.ts')),out);return out;
 }
 return path=>load(resolve(root,path));
}
