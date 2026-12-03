import {env} from "cloudflare:workers";
import {actor,childFor,staff,learnerCourses,fileResponse,error} from "../../../../lib/study-access";
import {findSheet,visibleSheet} from "../../../../lib/study-worksheets";
import {workRows} from "../../../../lib/study-work";
import {getPilotPdf} from "../../../../lib/study-pilot-pdfs";
export const dynamic="force-dynamic";
export async function GET(request:Request) {
  const who=await actor();if(!who)return error("School account access is required.",403);
  const p=new URL(request.url).searchParams,id=p.get("id")||"",key=p.get("key")==="1",aid=p.get("assignmentId")||"";
  const sheet=await findSheet(who.auth.organizationId,id);
  if(!sheet||key&&!staff(who.role))return error("Worksheet unavailable.",404);
  const child=await childFor(who,p.get("childId")||"");
  const courses=child?await learnerCourses(who.auth.organizationId,child):[];
  if(aid){
    const rows=await workRows(who,p.get("childId")||"",{assignment:aid,limit:1});
    if(!rows.length||rows[0].worksheet_id!==id||sheet.audience!=="students"||key)return error("Assigned worksheet unavailable.",404);
  }else if(sheet.archived_at||!visibleSheet(who,sheet,courses))return error("Worksheet unavailable.",404);
  const name=sheet.title+(key?" - teacher key":"")+".pdf", preview=p.get("preview")==="1";
  if(sheet.pilot) {
    const bytes=await getPilotPdf(id,key);
    return bytes?fileResponse(bytes,"application/pdf",name,preview):error("File unavailable.",404);
  }
  const path=key?sheet.answer_key:sheet.file_key;
  const obj=path?await env.BUCKET.get(path):null;
  return obj?fileResponse(obj.body as unknown as ReadableStream,"application/pdf",name,preview):error("File unavailable.",404);
}
