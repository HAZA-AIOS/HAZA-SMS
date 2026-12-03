import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import {accessSearchMatches,possibleAccessNameMatch} from '../lib/access-search.ts';
test('live account search supports full-name tokens, spelling variants and formatted identifiers',()=>{
 const record=['Ahmad Mussawar','TMS-MAIN-000001'];
 for(const query of ['Ahmad Mussawar','ahmad','Mussawar Ahmad','Ahmed','TMS-MAIN-000001','tmsmain000001','000001'])assert.equal(accessSearchMatches(query,record),true,query);
 assert.equal(accessSearchMatches('Ahmad other',record),false);assert.equal(accessSearchMatches('',record),false);
 assert.equal(possibleAccessNameMatch('Ahmed Musab','Ahmad Mussawar'),true);assert.equal(possibleAccessNameMatch('Saira Irshad','Sajida Perveen'),false);
});
test('the default Accounts page has one search, no creation form and no populated records',()=>{
 const source=readFileSync(new URL('../app/AccessControlPanel.tsx',import.meta.url),'utf8');
 const deps={'next/navigation':{useRouter:()=>({refresh(){}})},'react':React,'react/jsx-runtime':jsx,'./SearchFirstList':{default:()=>null},'./BulkManagedAccounts':{default:()=>null},'./BulkFirstPasswords':{default:()=>null},'./AppDialogs':{useAppDialogs:()=>({confirm:async()=>false})},'./ui/TailwindPrimitives':{cn:(...v)=>v.join(' '),moduleSurface:''},'../lib/access-search':{accessSearchMatches,possibleAccessNameMatch}};
 const exports={};new Function('require','exports',ts.transpile(source,{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}))(n=>{assert.ok(deps[n],n);return deps[n]},exports);
 const html=renderToStaticMarkup(React.createElement(exports.default,{data:{canIssueFirstPasswords:true,users:[{name:'Fictional Existing Account',membership_id:'member',role_key:'student'}],roles:[],permissions:[],campuses:[],students:[{id:'new',name:'Fictional Student',reference:'TMS-1',kind:'student',detail:''}],guardians:[],staff:[],schoolCode:'TEST'}}));
 assert.match(html,/>First-time passwords<\/button>/);
 assert.equal((html.match(/<input /g)||[]).length,1);assert.match(html,/Search accounts and school records/);assert.doesNotMatch(html,/<h2>Create school account<\/h2>/);assert.doesNotMatch(html,/Linked record<select/);assert.doesNotMatch(html,/Fictional Existing Account/);assert.doesNotMatch(html,/Fictional Student/);assert.match(html,/Click the search box to browse accounts/);
});
