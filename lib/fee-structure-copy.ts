export type CopyClass = {id:string; campus_id:string|null; code:string; name:string; grade_level_id:string|null; academic_year_id:string|null};
export type CopyFeeItem = {categoryId:string; name:string; frequency:string; amount:number; mandatory:number};
export type CopyStructure = {id:string; campus_id:string|null; class_id:string|null; code:string; name:string; effective_from:string; due_day:number; status:string; items:CopyFeeItem[]};

const key = (value:string) => value.trim().toLowerCase();
const itemSignature = (items:CopyFeeItem[]) => JSON.stringify(items.map(i=>[i.categoryId,i.amount,i.mandatory]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));

export function planCampusFeeCopy(sourceCampus:string, targetCampus:string, yearId:string, classes:CopyClass[], structures:CopyStructure[]) {
  const classById = new Map(classes.map(row=>[row.id,row]));
  return structures.filter(row=>row.status==="active" && row.items.length>0 && (row.campus_id===sourceCampus || row.campus_id===null))
    .map(source=>{
      const cls=source.class_id ? classById.get(source.class_id) : undefined;
      const candidates=cls && cls.campus_id!==null && cls.campus_id!==targetCampus
        ? classes.filter(row=>(row.campus_id===targetCampus||row.campus_id===null) && (row.academic_year_id===yearId||!row.academic_year_id))
        : [];
      const same=(row:CopyClass)=>key(row.code)===key(cls!.code) ||
        (key(row.name)===key(cls!.name) && row.grade_level_id===cls!.grade_level_id);
      const selectMatches=(scope:string|null)=>{
        const matches=candidates.filter(row=>row.campus_id===scope && same(row));
        const forYear=matches.filter(row=>row.academic_year_id===yearId);
        return forYear.length ? forYear : matches;
      };
      const exact=selectMatches(targetCampus);
      const shared=selectMatches(null);
      const options=exact.length ? exact : shared;
      const targetClassId=cls && (cls.campus_id===null||cls.campus_id===targetCampus) ? cls.id : options.length===1 ? options[0].id : null;
      const className=cls?.name ?? (source.class_id?"Unavailable class":"All classes");
      const code=`${source.code}-HADI`;
      const target=structures.find(other=>other.campus_id===targetCampus && (
        key(other.code)===key(code) || (other.class_id===targetClassId && key(other.name)===key(source.name))));
      let status:"copy"|"shared"|"matched"|"conflict"|"unmapped"="copy";
      if(source.campus_id===null && (!source.class_id || cls?.campus_id===null)) status="shared";
      else if (source.class_id && !targetClassId) status="unmapped";
      else if (target) status=target.status==="active" && target.class_id===targetClassId && target.due_day===source.due_day &&
        target.effective_from===source.effective_from && itemSignature(target.items)===itemSignature(source.items) ? "matched" : "conflict";
      return {sourceId:source.id,name:source.name,className,targetClassId,code,status,items:source.items,
        effectiveFrom:source.effective_from,dueDay:source.due_day};
    });
}
