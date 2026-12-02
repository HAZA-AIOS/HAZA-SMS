import {parseObject,type QuestionRecord as Row} from './question-types';
export const TIMER_MODES=['none','question','assessment','combined','section','practice'] as const;
export const DEFAULT_SECONDS:Record<string,Record<string,number>>={true_false:{easy:30,medium:45,hard:60},single_choice:{easy:45,medium:60,hard:90},multiple_choice:{easy:60,medium:90,hard:120},fill_blank:{easy:45,medium:75,hard:120},short_answer:{easy:45,medium:75,hard:120},numerical:{easy:60,medium:120,hard:180},matching:{easy:90,medium:120,hard:180},ordering:{easy:90,medium:120,hard:180},classification:{easy:90,medium:150,hard:210},hotspot:{easy:60,medium:90,hard:120},diagram_label:{easy:120,medium:180,hard:240},essay:{easy:300,medium:600,hard:900}};
export function timingSettings(value:unknown){
 const raw=parseObject(value),seconds=raw.defaultQuestionSeconds===null||raw.defaultQuestionSeconds===undefined||raw.defaultQuestionSeconds===''?null:Number(raw.defaultQuestionSeconds),sectionSize=Number(raw.sectionSize??5),sectionSeconds=Number(raw.sectionSeconds??600),overrides=parseObject(raw.questionOverrides);
 const valid=(n:number)=>Number.isInteger(n)&&n>=5&&n<=7200;
 if(seconds!==null&&!valid(seconds)||!Number.isInteger(sectionSize)||sectionSize<1||sectionSize>100||!valid(sectionSeconds)||Object.keys(overrides).length>100||Object.values(overrides).some(n=>!valid(Number(n))))throw Error('Invalid question or question-group time allowance.');
 return {defaultQuestionSeconds:seconds,sectionSize,sectionSeconds,questionOverrides:Object.fromEntries(Object.entries(overrides).map(([k,v])=>[k,Number(v)]))};
}
export function resolveAttemptTiming(config:Row,questions:Row[],profiles:Row[],accommodation:Row|null){
 const settings=timingSettings(config.timing_json),multiplier=Number(accommodation?.time_multiplier||1),untimed=!!accommodation?.untimed;
 const ordered=[...profiles].sort((a,b)=>(!!a.grade_level_id?1:0)+(!!a.subject_id?2:0)-(!!b.grade_level_id?1:0)-(!!b.subject_id?2:0));
 const allowances=questions.map(q=>{let seconds=DEFAULT_SECONDS[q.question_type]?.[q.difficulty]||60;for(const profile of ordered){const p=parseObject(profile.settings_json);seconds=p.byType?.[q.question_type]?.[q.difficulty]??p.defaultQuestionSeconds??seconds;}seconds=settings.defaultQuestionSeconds??seconds;seconds=parseObject(q.metadata_json).defaultTimeSeconds??seconds;seconds=settings.questionOverrides[q.id]??seconds;return Math.ceil(Number(seconds)*multiplier);});
 return {...settings,mode:untimed?'none':config.timer_mode,multiplier,untimed,allowances,sectionSeconds:Math.ceil(settings.sectionSeconds*multiplier),closesAt:config.closes_at||null,graceMs:0};
}
export function globalDeadline(config:Row,now:number,timing:Row){
 const candidates:number[]=[];if(config.closes_at)candidates.push(Number(config.closes_at));if(['assessment','combined'].includes(timing.mode))candidates.push(now+Number(config.duration_minutes)*60000*timing.multiplier);return candidates.length?Math.min(...candidates):null;
}
