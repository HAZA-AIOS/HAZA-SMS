import {studyFileInfo} from "../../../../lib/study-file-info";
import {env} from "cloudflare:workers";
import {zipSync} from "fflate";
import {actor,staff,error,fileResponse} from "../../../../lib/study-access";
import {findSheet,visibleSheet} from "../../../../lib/study-worksheets";
import {getPilotPdf} from "../../../../lib/study-pilot-pdfs";
export const dynamic="force-dynamic";
export async function GET(request:Request){
  const who=await actor();if(!who||!staff(who.role))return error("Teaching access required.",403);
  const ids=[...new Set(new URL(request.url).searchParams.getAll("id"))];
  if(!ids.length||ids.length>40)return error("Choose between 1 and 40 worksheets per pack.");
  const files:Record<string,Uint8Array>={};let total=0;
  for(const [index,id] of ids.entries()){
    const s=await findSheet(who.auth.organizationId,id);
    if(!s||s.archived_at||s.audience!=="students"||!visibleSheet(who,s,[]))return error("A selected worksheet is unavailable.",404);
    const obj=s.pilot?null:await env.BUCKET.get(s.file_key);
    if(!s.pilot&&!obj)return error("A worksheet file is unavailable.",404);
    if(obj&&total+obj.size>16*1024*1024)return error("Split these worksheets into smaller packs.",413);
    const pdf=obj?new Uint8Array(await obj.arrayBuffer()):await getPilotPdf(id,false);
    if(!pdf)return error("A worksheet file is unavailable.",404);
    total+=pdf.byteLength;
    if(total>16*1024*1024)return error("Split these worksheets into smaller packs.",413);
    files[(index+1)+" - "+studyFileInfo(s.pilot?"worksheet.pdf":s.file_key,s.title.replace(/[^\p{L}\p{N} -]/gu," ").slice(0,80)).name]=pdf;
  }
  return fileResponse(new Uint8Array(zipSync(files,{level:0})),"application/zip","worksheet-pack.zip");
}
