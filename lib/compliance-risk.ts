export const COMPLIANCE_CONTROLS=[
  {key:"access_governance",category:"Security",name:"Access governance",description:"Active memberships, role assignments and permission changes are traceable.",source:"access"},
  {key:"audit_accountability",category:"Governance",name:"Audit accountability",description:"Protected changes retain actor, outcome and event evidence.",source:"audit"},
  {key:"backup_integrity",category:"Continuity",name:"Backup integrity",description:"A recent completed recovery snapshot has verified integrity.",source:"backup"},
  {key:"service_reliability",category:"Operations",name:"Service reliability",description:"Service-level evaluations evidence availability and response commitments.",source:"slo"},
  {key:"recovery_exercises",category:"Continuity",name:"Recovery exercises",description:"Guided recovery drills evidence tested operating continuity.",source:"drills"},
  {key:"incident_management",category:"Operations",name:"Incident management",description:"Operational incidents are acknowledged, resolved and retained.",source:"incidents"},
  {key:"data_protection",category:"Privacy",name:"Data protection controls",description:"Tenant-isolated security and backup records evidence data protection.",source:"security"},
  {key:"governance_review",category:"Governance",name:"Executive governance review",description:"Formal continuity decisions and corrective actions are approved and retained.",source:"reviews"},
] as const;

export type EvidenceStatus="complete"|"stale"|"missing";
export function evidenceStatus(recordCount:number,evidenceAsOf:number|null,freshnessDays:number,now=Date.now()):EvidenceStatus{
  if(recordCount<=0||!evidenceAsOf)return"missing";
  return now-evidenceAsOf>freshnessDays*86_400_000?"stale":"complete";
}
export function evidenceCompleteness(statuses:EvidenceStatus[]){return statuses.length?Math.round(statuses.filter(value=>value==="complete").length/statuses.length*100):0}
export function riskScore(likelihood:number,impact:number){return Math.max(1,Math.min(5,Math.round(likelihood)))*Math.max(1,Math.min(5,Math.round(impact)))}
export function riskBand(score:number){return score>=20?"critical":score>=15?"high":score>=8?"moderate":"low"}
export function executiveRiskScore(risks:{risk_score:number;status:string}[],completeness:number){const open=risks.filter(item=>item.status!=="closed"),average=open.length?open.reduce((sum,item)=>sum+item.risk_score,0)/open.length:0;return Math.min(100,Math.max(0,Math.round((100-Math.max(0,Math.min(100,completeness)))*.35+average/25*65)))}
