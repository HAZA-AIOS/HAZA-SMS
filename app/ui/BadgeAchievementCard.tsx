'use client';
export type AchievementBadge={key:string;level:number;title:string;symbol:string;status:string;earnedAt:number|null;reason:string|null;id:string|null};
const labels:Record<string,string>={earned:'Earned',eligible:'Ready to record',locked:'Not earned yet',ineligible:'Evidence no longer qualifies',revoked:'Revoked',archived:'Historical award'};
export default function BadgeAchievementCard({badge,canRevoke,onRevoke}:{badge:AchievementBadge;canRevoke:boolean;onRevoke:(id:string)=>void}){
 const earned=['earned','archived'].includes(badge.status);
 return <article className="lms-panel" style={{padding:'1.1rem',opacity:earned?1:.8,borderColor:earned?'#a78bfa':undefined}}><span aria-hidden="true" style={{fontSize:'2rem'}}>{badge.symbol}</span><h3>{badge.title}</h3><p>{badge.level===6?'Complete all five subject mastery levels.':`Complete subject mastery level ${badge.level} and its prerequisites.`}</p><strong>{labels[badge.status]||badge.status}</strong>{badge.earnedAt&&<p>First earned: {new Date(badge.earnedAt).toLocaleDateString()}</p>}{badge.reason&&<p>{badge.reason}</p>}{canRevoke&&badge.id&&badge.status!=='revoked'&&<button type="button" onClick={()=>onRevoke(badge.id!)}>Revoke award</button>}</article>;
}
