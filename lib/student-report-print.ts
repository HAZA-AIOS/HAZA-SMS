import {renderReport,type ReportIdentity} from "./report-layout";
export {escapeReportText} from "./report-layout";

export function studentReportPrint(student:Record<string,unknown>,identity:ReportIdentity,title:string,
  values:Array<[string,string]>,content:string,landscape:boolean,orientationLinks:{portrait:string;landscape:string}){
  return renderReport({identity,title,values,content,layout:landscape?"student-wide":"student",orientationLinks,
    facts:[["Admission no.",student.admission_number],["Student name",student.student_name],["Guardian name",student.guardian_name],
      ["Class",student.placement],["Academic year",student.academic_year_name],["Guardian phone",student.guardian_phone]],
    photoId:typeof student.photo_asset_id==="string"?student.photo_asset_id:undefined});
}
