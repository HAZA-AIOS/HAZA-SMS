export const SLO_DEFAULTS=[
  {key:"platform_availability",name:"Platform availability",description:"Dashboard and protected services respond successfully.",indicator:"application_availability",target:99.5,window:30,threshold:null},
  {key:"database_availability",name:"Database availability",description:"School records remain available during service checks.",indicator:"database_availability",target:99.5,window:30,threshold:null},
  {key:"storage_availability",name:"File storage availability",description:"Uploads, receipts and recovery files remain available.",indicator:"storage_availability",target:99.0,window:30,threshold:null},
  {key:"api_success",name:"API request success",description:"Measured dashboard requests complete without an error response.",indicator:"api_success",target:98.0,window:30,threshold:null},
  {key:"api_latency",name:"Responsive dashboard",description:"Measured dashboard requests complete within the latency threshold.",indicator:"api_latency",target:95.0,window:30,threshold:1000},
  {key:"backup_recovery",name:"Recovery snapshot readiness",description:"The latest verified recovery snapshot is no older than 24 hours.",indicator:"backup_recovery",target:100,window:1,threshold:24},
  {key:"recovery_drills",name:"Recovery drill readiness",description:"Required resilience exercises remain current and successful.",indicator:"recovery_readiness",target:80,window:90,threshold:null},
] as const;

export const CONTINUITY_ROLES=[
  {code:"incident_commander",label:"Incident commander"},
  {code:"recovery_lead",label:"Recovery lead"},
  {code:"communications_lead",label:"Communications lead"},
  {code:"data_custodian",label:"Data custodian"},
  {code:"executive_approver",label:"Executive approver"},
] as const;

export function calculateSloEvaluation(total:number,good:number,targetPercent:number){
  const sampleCount=Math.max(0,Math.round(total)),goodCount=Math.max(0,Math.min(sampleCount,Math.round(good)));
  if(!sampleCount)return{observedPercent:null,sampleCount,goodCount,targetMet:false,errorBudgetRemainingPercent:null,status:"insufficient" as const};
  const observedPercent=Math.round(goodCount/sampleCount*10000)/100,allowedBad=sampleCount*(1-targetPercent/100),actualBad=sampleCount-goodCount;
  const errorBudgetRemainingPercent=allowedBad<=0?(actualBad?0:100):Math.max(0,Math.round((1-actualBad/allowedBad)*1000)/10);
  const targetMet=observedPercent>=targetPercent,status=targetMet?(errorBudgetRemainingPercent<50?"warning":"healthy"):"breached";
  return{observedPercent,sampleCount,goodCount,targetMet,errorBudgetRemainingPercent,status};
}

export function calculateGovernanceScore(evaluations:{observed_percent:number|null;target_percent:number}[],assignedRoles:number,totalRoles=CONTINUITY_ROLES.length){
  const measured=evaluations.filter(item=>item.observed_percent!==null),sloScore=measured.length?measured.reduce((sum,item)=>sum+Math.min(100,(item.observed_percent??0)/Math.max(1,item.target_percent)*100),0)/measured.length:0,roleScore=Math.min(1,assignedRoles/Math.max(1,totalRoles))*100;
  return Math.round(sloScore*.8+roleScore*.2);
}
