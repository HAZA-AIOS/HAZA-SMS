import type {D1Database} from '@cloudflare/workers-types';
import {pathwayProgress} from './mastery-pathways';
import type {LevelProgress} from './mastery-progression';
export const BADGE_CATALOG=[{key:'level_1',level:1,title:'Foundation',symbol:'🌱'},{key:'level_2',level:2,title:'Explorer',symbol:'🧭'},{key:'level_3',level:3,title:'Achiever',symbol:'⭐'},{key:'level_4',level:4,title:'Advanced',symbol:'🏅'},{key:'level_5',level:5,title:'Master',symbol:'🏆'},{key:'pathway_complete',level:6,title:'Subject pathway complete',symbol:'🎯'}] as const;
type Row=Record<string,any>;
export function badgeEligibility(progress:LevelProgress[]){return BADGE_CATALOG.map(b=>({...b,eligible:progress.length===5&&(b.level===6?progress.every(l=>l.completed):progress.slice(0,b.level).length===b.level&&progress.slice(0,b.level).every(l=>l.completed))}));}
/** Recompute eligibility rather than trusting a stored award after a result correction. */
export async function badgeView(db:D1Database,org:string,pathwayId:string,studentId:string){
 const result=await pathwayProgress(db,org,pathwayId,studentId,Date.now());
 const records=(await db.prepare('SELECT * FROM lms_badge_awards WHERE organization_id=?1 AND pathway_id=?2 AND student_id=?3').bind(org,pathwayId,studentId).all<Row>()).results;
 const badges=badgeEligibility(result.progress).map(b=>{const record=records.find(r=>r.badge_key===b.key);return {...b,id:record?.id||null,status:record?.status==='revoked'?'revoked':!b.eligible?(record?'ineligible':'locked'):record?(result.pathway.retired_at?'archived':'earned'):'eligible',earnedAt:record?.first_earned_at||null,reason:record?.status==='revoked'?record.revocation_reason:!b.eligible?'Required finalized mastery evidence is not currently satisfied.':null};});
 return {...result,badges};
}
/** Serialized D1 batch with a mastery state guard. Repeated checks cannot duplicate awards or transition events. */
export async function reconcileBadges(db:D1Database,org:string,pathwayId:string,studentId:string,actor:string){
 const view=await badgeView(db,org,pathwayId,studentId),now=Date.now();
 if(view.pathway.retired_at)return {changed:0,archived:true};
 const policy=JSON.parse(view.pathway.policy_json),evidence=JSON.stringify({policyVersion:policy.version,pathwayStateVersion:view.pathway.state_version,attempts:view.evidenceRefs,levels:view.progress.map(l=>({level:l.level,completed:l.completed,topics:l.topics,objectives:l.objectives}))});
 const guard='EXISTS(SELECT 1 FROM lms_mastery_pathways WHERE organization_id=?1 AND id=?2 AND state_version=?3 AND retired_at IS NULL)';
 const statements=[];
 for(const b of view.badges){
  if(b.status==='revoked')continue;
  const id=b.id||crypto.randomUUID(),status=b.eligible?'active':'ineligible';
  if(!b.id&&!b.eligible)continue;
  const base=[org,pathwayId,view.pathway.state_version,studentId,b.key];
  statements.push(db.prepare(`INSERT INTO lms_badge_events(id,organization_id,award_id,action,actor_user_id,evidence_json,created_at) SELECT ?6,?1,id,?7,?8,?9,?10 FROM lms_badge_awards WHERE organization_id=?1 AND pathway_id=?2 AND student_id=?4 AND badge_key=?5 AND status!=?11 AND status!='revoked' AND ${guard}`).bind(...base,crypto.randomUUID(),b.eligible?'restored':'ineligible',actor,evidence,now,status));
  statements.push(db.prepare(`UPDATE lms_badge_awards SET status=?6,evidence_json=?7,updated_at=?8 WHERE organization_id=?1 AND pathway_id=?2 AND student_id=?4 AND badge_key=?5 AND status!='revoked' AND ${guard}`).bind(...base,status,evidence,now));
  if(b.eligible){
   statements.push(db.prepare(`INSERT OR IGNORE INTO lms_badge_awards(id,organization_id,pathway_id,student_id,badge_key,level,policy_version,evidence_json,status,first_earned_at,updated_at) SELECT ?6,?1,?2,?4,?5,?7,?8,?9,'active',?10,?10 WHERE ${guard}`).bind(...base,id,b.level,policy.version,evidence,now));
   statements.push(db.prepare("INSERT OR IGNORE INTO lms_badge_events(id,organization_id,award_id,action,actor_user_id,evidence_json,created_at) SELECT ?1,?2,id,'earned',?3,?4,?5 FROM lms_badge_awards WHERE id=?6 AND organization_id=?2").bind(`earned:${id}`,org,actor,evidence,now,id));
  }
 }
 const outcome=statements.length?await db.batch(statements):[];
 const current=await db.prepare('SELECT state_version FROM lms_mastery_pathways WHERE organization_id=?1 AND id=?2').bind(org,pathwayId).first<Row>();
 if(current?.state_version!==view.pathway.state_version)throw new Error('Mastery evidence changed. Recheck awards.');
 return {changed:outcome.reduce((n,r)=>n+Number(r.meta.changes||0),0)};
}
