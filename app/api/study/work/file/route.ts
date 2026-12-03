import {env} from "cloudflare:workers";
import {actor,fileResponse,error} from "../../../../../lib/study-access";
import {workRows} from "../../../../../lib/study-work";
export const dynamic="force-dynamic";
export async function GET(request:Request) {
  const who=await actor();if(!who)return error("School account access is required.",403);
  const p=new URL(request.url).searchParams, id=p.get("submissionId")||"";
  if(!id)return error("Submission unavailable.",404);
  const [row]=await workRows(who,p.get("childId")||"",{submission:id,limit:1});
  if(!row)return error("Submission unavailable.",404);
  const f=await env.DB.prepare("SELECT file_key,mime FROM study_work_events WHERE submission_id=? AND assignment_id=? AND student_id=? AND file_key IS NOT NULL ORDER BY revision DESC LIMIT 1").bind(id,row.assignment_id,row.student_id).first<{file_key:string;mime:string}>();
  const obj=f?await env.BUCKET.get(f.file_key):null;
  if(!obj||!f)return error("Submission file unavailable.",404);
  const ext=f.mime==="image/jpeg"?"jpg":f.mime==="image/png"?"png":"pdf";
  return fileResponse(obj.body as unknown as ReadableStream,f.mime,row.title+" - response."+ext);
}
