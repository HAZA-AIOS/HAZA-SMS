"use client";
import SearchFirstList from "./SearchFirstList";
import {lazy,Suspense,useEffect,useState} from 'react';
import {StudentProfile,type StudentView} from './StudentRecordPanel';
const PrintPlans=lazy(()=>import('./LessonPlanPrintPanel'));
const Assessments=lazy(()=>import('./QuestionBankAssessmentsPanel'));
const Submissions=lazy(()=>import('./SubmissionsFeedbackPanel'));
const Gradebook=lazy(()=>import('./LmsGradebookPanel'));
const Portfolios=lazy(()=>import('./StudentPortfoliosPanel'));
const Achievements=lazy(()=>import('./BadgeAchievementsPanel'));
export default function StudentLearningPanel(){
 const[data,setData]=useState<StudentView|null>(null),[message,setMessage]=useState(''),[tab,setTab]=useState('resources');
 useEffect(()=>{fetch('/api/student-workspace',{cache:'no-store'}).then(async r=>{const b=await r.json();if(!r.ok)throw new Error(b.error);setData(b)}).catch(e=>setMessage(e.message))},[]);
 if(!data)return <section className="student-record-page">{message||'Loading your learning workspace…'}</section>;
 return <section className="student-record-page student-learning"><header className="phase-heading"><div><h1>My learning</h1><p>Your shared resources, assignments, tests, feedback and achievements.</p></div></header><StudentProfile profile={data.profile}/><button type="button" onClick={()=>setTab('assessments')}>▶ Take a test</button><nav className="student-view-tabs">{[['resources','My resources'],['lesson_plans','Lesson plans / Print'],['submissions','My assignments & feedback'],['assessments','My tests'],['gradebook','My published grades'],['portfolios','My portfolio'],['achievements','My badges & certificates']].map(([key,label])=><button className={tab===key?'active':''} key={key} onClick={()=>setTab(key)}>{label}</button>)}</nav><Suspense fallback={<p>Loading…</p>}>{tab==='lesson_plans'&&<PrintPlans/>}{tab==='resources'&&<SearchFirstList browseOnFocus label="records"><div className="student-resource-list">{data.resources.map(r=><article className="student-record-card" key={r.id}><h2>{r.title}</h2><p>{r.description}</p>{r.external_url&&/^https?:\/\//i.test(r.external_url)&&<a href={r.external_url} target="_blank" rel="noreferrer">Open resource</a>}{r.asset_id&&<a href={'/api/assets/'+encodeURIComponent(r.asset_id)}>Download resource</a>}</article>)}{!data.resources.length&&<p>No resources have been shared with your class yet.</p>}</div></SearchFirstList>}{tab==='submissions'&&<Submissions/>}{tab==='assessments'&&<Assessments/>}{tab==='gradebook'&&<Gradebook/>}{tab==='portfolios'&&<Portfolios/>}{tab==='achievements'&&<Achievements/>}</Suspense></section>
}
