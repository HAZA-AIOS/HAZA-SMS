export type PersonKind="student"|"parent"|"staff";
export type BulkPerson={
 id:string;name:string;reference:string|null;kind:PersonKind;role:string;campusId:string;campusIds:string[];
 existing:boolean;held?:string;lastName?:string;identity?:string;preferred?:boolean;
};
export const kinds:PersonKind[]=["student","parent","staff"];
export const nameKey=(s:unknown)=>String(s??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
export function strongNationalId(s:unknown) {
 const digits=String(s??"").replace(/\D/g,"");
 return digits.length===13&&!/^(\d)\1{6}$/.test(digits.slice(5,12))?digits:"";
}
export function isolateDuplicateStaff(staff:BulkPerson[]){
 const groups=new Map<string,BulkPerson[]>();
 for(const p of staff){
  if(!p.identity)continue;
  const group=groups.get(p.identity)??[];group.push(p);groups.set(p.identity,group);
 }
 for(const group of groups.values()){
  if(group.length<2)continue;
  const existing=group.filter(p=>p.existing),preferred=group.filter(p=>p.preferred&&!p.held);
  const chosen=existing.length===1?existing[0]:existing.length===0&&preferred.length===1?preferred[0]:null;
  for(const p of group)if(!p.existing&&p!==chosen)p.held??="Possible duplicate staff record";
 }
 return staff;
}
export function isolateDuplicateParents(parent:BulkPerson[],childIds:Map<string,Set<string>>){
 const groups=new Map<string,BulkPerson[]>();
 for(const p of parent){if(!p.identity)continue;const arr=groups.get(p.identity)??[];arr.push(p);groups.set(p.identity,arr);}
 for(const matches of groups.values()){
  if(matches.length<2)continue;
  const active=matches.filter(p=>!p.held);
  if(active.length<2)continue;
  const account=active.find(p=>p.existing);
  const covers=(left:BulkPerson,right:BulkPerson)=>[...(childIds.get(right.id)??[])].every(id=>childIds.get(left.id)?.has(id));
  const chosen=account??active.find(p=>active.every(other=>covers(p,other)));
  for(const p of active)if(!p.existing&&p!==chosen)p.held=chosen&&covers(chosen,p)?"Duplicate guardian record":"Guardian identity needs review; child links differ";
 }
 return parent;
}
