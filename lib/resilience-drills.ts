export const DAY_MS=86_400_000;

export const DRILL_TYPES=["backup_restore","deployment_rollback","incident_response","access_continuity"] as const;
export type DrillType=(typeof DRILL_TYPES)[number];

export const DRILL_TEMPLATES:Record<DrillType,{label:string;description:string;steps:{key:string;title:string;instructions:string;critical:boolean}[]}>= {
  backup_restore:{label:"Backup restore",description:"Prove that a verified snapshot can be recovered into an isolated target.",steps:[
    {key:"verify",title:"Verify latest snapshot",instructions:"Confirm stored size, checksum and integrity status before the exercise.",critical:true},
    {key:"isolate",title:"Name an isolated restore target",instructions:"Document a test target. Never select or overwrite the production database.",critical:true},
    {key:"validate",title:"Validate the recovery manifest",instructions:"Compare expected tables and row counts using the recovery manifest.",critical:true},
    {key:"timing",title:"Record recovery timing",instructions:"Record the estimated recovery time and any dependency discovered.",critical:false},
    {key:"protect",title:"Confirm production remained unchanged",instructions:"Verify that this simulation performed no production restore or destructive write.",critical:true},
  ]},
  deployment_rollback:{label:"Deployment rollback",description:"Rehearse the decision and verification path for a last-known-good release.",steps:[
    {key:"version",title:"Identify last-known-good version",instructions:"Record the approved Site version and release evidence.",critical:true},
    {key:"owner",title:"Assign rollback authority",instructions:"Confirm the operator and approver responsible for a real rollback.",critical:true},
    {key:"simulate",title:"Simulate the rollback decision",instructions:"Walk through the documented command and approval path without changing production.",critical:true},
    {key:"smoke",title:"Review recovery smoke tests",instructions:"Confirm the login, dashboard, database and storage checks that follow a rollback.",critical:true},
  ]},
  incident_response:{label:"Incident response",description:"Tabletop a service failure from detection through communication and recovery.",steps:[
    {key:"detect",title:"Detect and classify",instructions:"State the affected service, severity and initial user impact.",critical:true},
    {key:"ack",title:"Acknowledge and assign",instructions:"Name the incident lead and record the acknowledgement target.",critical:true},
    {key:"communicate",title:"Prepare stakeholder update",instructions:"Draft a concise school-operations status update.",critical:false},
    {key:"recover",title:"Choose a recovery action",instructions:"Select the safest runbook path and define verification checks.",critical:true},
    {key:"learn",title:"Capture lessons",instructions:"Record a prevention or response improvement for follow-up.",critical:false},
  ]},
  access_continuity:{label:"Access continuity",description:"Confirm authorized leadership can operate if a primary administrator is unavailable.",steps:[
    {key:"alternate",title:"Confirm alternate administrator",instructions:"Identify an active, authorized backup administrator.",critical:true},
    {key:"least",title:"Review least privilege",instructions:"Confirm the alternate role has required permissions without unnecessary access.",critical:true},
    {key:"contacts",title:"Verify recovery contacts",instructions:"Review the internal escalation and identity-recovery contacts.",critical:false},
    {key:"revoke",title:"Confirm revocation procedure",instructions:"Walk through removal of temporary access; do not create a test production account.",critical:true},
  ]},
};

export type CompletedDrill={drill_type:string;completed_at:number;result:string};
export function buildReadiness(completed:CompletedDrill[],frequencyDays:number,now=Date.now()){
  const statuses=DRILL_TYPES.map(type=>{
    const latest=completed.filter(item=>item.drill_type===type).sort((a,b)=>b.completed_at-a.completed_at)[0];
    const dueAt=latest?latest.completed_at+frequencyDays*DAY_MS:now;
    const fresh=Boolean(latest&&dueAt>=now),result=latest?.result??null;
    const score=!latest?0:fresh?(result==="passed"?25:result==="partial"?18:8):(result==="passed"?8:4);
    return{type,label:DRILL_TEMPLATES[type].label,lastCompletedAt:latest?.completed_at??null,dueAt,status:!latest?"missing":dueAt<now?"overdue":dueAt-now<=14*DAY_MS?"due":"ready",result,score};
  });
  return{score:statuses.reduce((sum,item)=>sum+item.score,0),overdueCount:statuses.filter(item=>item.status==="overdue"||item.status==="missing").length,statuses};
}

export function drillScore(steps:{status:string;is_critical:number}[],result:string){
  if(!steps.length)return 0;
  const completed=steps.filter(step=>step.status==="completed").length/steps.length;
  const critical=steps.filter(step=>step.is_critical);
  const criticalCompleted=critical.length?critical.filter(step=>step.status==="completed").length/critical.length:1;
  const resultFactor=result==="passed"?1:result==="partial"?.75:.35;
  return Math.round((completed*.45+criticalCompleted*.4+resultFactor*.15)*100);
}
