import Link from "next/link";
import {env} from "cloudflare:workers";
import {chatGPTSignInPath,getChatGPTUser} from "../chatgpt-auth";
import AuthVisualShell from "../AuthVisualShell";
import {demoWindow} from "../../lib/demo-access";
import {demoSchoolId,demoSourceSchoolId} from "../../lib/demo-school";
import {curriculumExampleSets} from "../../lib/lms-curriculum-examples";
import {demoSessionPrefix} from "../../lib/demo-session-cleanup";
import Practice from "./Practice";
export const dynamic="force-dynamic";
const action="inline-block rounded-xl bg-violet-600 px-5 py-3 font-bold text-white";
export default async function DemoSchool(){
  const user=await getChatGPTUser();
  const pass=user?await demoWindow(env.DB,user.email):null;
  const title="HAZA Demo School";
  const shell=(body:React.ReactNode)=><AuthVisualShell title={title} wide subtitle="Seven-day school demo" description="Explore classes, meet fictional learners and try a practice assessment.">{body}</AuthVisualShell>;
  if(!user)return shell(<a className={action} href={chatGPTSignInPath("/demo")} target="_top">Sign in to try the demo school</a>);
  if(!pass?.active){
    return shell(pass?.endsAt?<><h2 className="text-2xl font-bold">Your seven-day demo has ended</h2><Link href="/register?plan=monthly" className={action}>View school plans</Link></>:<form action="/api/demo/start" method="post"><button className={action}>Start my seven-day demo</button></form>);
  }
  const prefix=await demoSessionPrefix(demoSourceSchoolId);
  const records=await env.DB.batch<Record<string,unknown>>([
    env.DB.prepare(`SELECT s.admission_number,c.name class_name,cp.name campus_name FROM students s
      JOIN campuses cp ON cp.id=s.home_campus_id AND cp.organization_id=s.organization_id
      LEFT JOIN enrollments e ON e.student_id=s.id AND e.organization_id=s.organization_id AND e.status='active'
      LEFT JOIN classes c ON c.id=e.class_id AND c.organization_id=s.organization_id
      WHERE s.organization_id=?1 AND s.id GLOB ?2 ORDER BY cp.is_main DESC,c.name,s.admission_number`).bind(demoSchoolId,prefix+"*"),
    env.DB.prepare("SELECT id FROM lms_assessments WHERE organization_id=?1 AND id GLOB ?2 AND status='published'").bind(demoSchoolId,prefix+"*"),
    env.DB.prepare("SELECT COUNT(*) AS n FROM staff WHERE organization_id=?1 AND id GLOB ?2").bind(demoSchoolId,prefix+"*"),
  ]);
  const learners=records[0].results,assessments=records[1].results.map(r=>String(r.id));
  const exercises=curriculumExampleSets.filter(x=>assessments.some(id=>id.startsWith(prefix+"curriculum-g"+x.grade+"-"+({English:"en",Mathematics:"math",Science:"sci"}[x.subject]??"")+"-")));
  const totalExercises=exercises.length+Number(assessments.includes(prefix+"open-practice"));
  return shell(<div className="grid gap-6">
    <p className="text-sm">Access through {new Date(pass.endsAt!).toLocaleString("en-PK",{timeZone:"Asia/Karachi",dateStyle:"medium",timeStyle:"short"})} PKT</p>
    <section><h2 className="text-xl font-bold">Classes and learners</h2><p className="my-2">{learners.length} sample learners · {Number(records[2].results[0]?.n??0)} sample staff</p>
    <ul className="grid gap-2">{learners.map((r,i)=><li className="rounded-xl border border-white/20 p-3" key={i}><strong>{String(r.admission_number)==="DEMO-LMS-STUDENT"?"Learning trial learner":"Grade "+(String(r.admission_number).match(/^DEMO-G([1-3])-/)?.[1]??"school")+" learner"}</strong><br/>{String(r.class_name??"Unassigned")} · {String(r.campus_name)}</li>)}</ul></section>
    <section><h2 className="text-xl font-bold">Practice assessments</h2>{!totalExercises&&<p>Sample assessments are being prepared.</p>}
    {exercises.map(x=><details className="my-2 rounded-xl border border-white/20 p-3" key={x.grade+x.subject}><summary>Grade {x.grade} · {x.subject} · {x.topic}</summary><Practice questions={x.items}/></details>)}
    {assessments.includes(prefix+"open-practice")&&<details className="my-2 rounded-xl border border-white/20 p-3"><summary>Learning trial · Addition</summary><Practice questions={[{prompt:"What is 2 + 2?",options:["2","3","4"],answer:2,why:"Two groups of two make four."}]}/></details>}</section>
    <div className="flex flex-wrap gap-4"><Link href="/?portal=dashboard" className="underline">School dashboard</Link><Link href="/register?plan=monthly" className="underline">School subscription</Link></div></div>);
}
