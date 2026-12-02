/** Colour/legibility-only adapters for the legacy dashboard cascade. Dark CSS is never edited. */
import postcss from'postcss';import{readFileSync,writeFileSync,mkdirSync}from'node:fs';
const root='.tms-dashboard[data-dashboard-theme="original-mint"]',token=n=>`var(--dash-${n})`;
const props=/^(color|background|background-color|background-image|border(?:-(?:top|bottom|left|right|inline|block))?(?:-color)?|outline(?:-color)?|box-shadow|text-shadow|fill|stroke|caret-color|accent-color|font-size)$/;
const pattern=/#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})\b|rgba?\([^)]*\)|\b(?:white|black)\b/gi;
const category=s=>/danger|error|absent|overdue|reject|failed|\.fail\b|negative/.test(s)?'danger':/warning|pending|awaiting|\.late\b/.test(s)?'warning':/success|present|completed|\.pass\b|positive|\.good\b/.test(s)?'success':/\.info\b/.test(s)?'info':null;
let out='/* GENERATED: colour and minimum legibility only. No layout values. */\n@media screen {\n';const inventory=[];
for(const path of ['app/globals.css','app/attendance-reports.css']){let count=0;postcss.parse(readFileSync(path,'utf8')).walkRules(rule=>{let ancestors=[];for(let p=rule.parent;p&&p.type!=='root';p=p.parent)if(p.type==='atrule')ancestors.unshift(p);if(ancestors.some(a=>a.name==='keyframes'||a.name==='theme'||/\bprint\b/.test(a.params||'')))return;const selectors=rule.selectors.filter(s=>!/:root|^html\b|^body\b|^\*\b/.test(s));if(!selectors.length)return;
const selector=selectors.map(s=>s.includes('.tms-dashboard')?s.replaceAll('.tms-dashboard',root):s.startsWith('.app-shell')?s.replace(/^\.app-shell/,root):root+' '+s).join(',\n');const semantic=category(rule.selector),decls=[];
for(const d of rule.nodes){if(d.type!=='decl'||!props.test(d.prop)||/url\(/.test(d.value))continue;let v=d.value;if(d.prop==='font-size'){if(!/^\d+(\.\d+)?px$/.test(v)||parseFloat(v)>=12)continue;v='12px';}
else if(d.prop==='box-shadow')v='0 3px 12px rgb(6 59 53 / 5%)';else if(d.prop==='text-shadow')v='none';else if(/gradient\(/.test(v))v=d.prop==='background-image'?'none':token('surface');else v=v.replace(pattern,()=>/border|outline/.test(d.prop)?token('border'):/background/.test(d.prop)?token(semantic?semantic+'-bg':'surface'):d.prop==='color'?token(semantic||'text'):d.prop==='accent-color'?token('active'):token(semantic||'accent'));
if(d.prop==='color')v=v.replace(/var\(--dash-(?:accent(?:-2)?|button-[a-z-]+)(?:,[^)]*)?\)/g,token(semantic||'text'));
if(/background/.test(d.prop))v=v.replace(/var\(--dash-(?:accent(?:-2)?|button-[a-z-]+)(?:,[^)]*)?\)/g,token(semantic?semantic+'-bg':'surface-raised'));
decls.push(d.prop+':'+v+(d.important?'!important':''));}
if(!decls.length)return;const wrappers=ancestors.filter(a=>['media','supports','container'].includes(a.name));for(const a of wrappers)out+=`@${a.name} ${a.params}{\n`;out+=selector+'{'+decls.join(';')+'}\n';for(const a of wrappers)out+='}\n';count++;});inventory.push({source:path,adaptedRules:count});}
out+='}\n';mkdirSync('docs',{recursive:true});writeFileSync('app/styles/dashboard-mint-generated.css',out);writeFileSync('docs/theme-colour-inventory.json',JSON.stringify(inventory,null,2)+'\n');console.log(inventory);
