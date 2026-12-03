import { RESOURCE_TEXT_LIMIT, resourceText, resourceTextError } from "../../../lib/resource-content";
import type { D1PreparedStatement } from "@cloudflare/workers-types";
import { env } from "cloudflare:workers";
import { authorize, canAccessCampus, type AuthzContext } from "../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin, safeMetadata } from "../../../lib/security";

import {demoSourceSchoolId} from "../../../lib/demo-school";

export const dynamic = "force-dynamic";
const clean=(value:unknown,max=1000)=>String(value??"").trim().slice(0,max);
const tabs=["archives","overview","objectives","planning","resources","activities","submissions","gradebook","portfolios","progress","assessments","achievements","reports","settings","syllabus"];
const roleFor=(auth:AuthzContext)=>auth.linkedStudentId?"student":auth.linkedGuardianId?"parent":auth.linkedStaffId?"teacher":"administrator";

async function targetAllowed(auth:AuthzContext,campusId:string|null,yearId:string|null,classId:string|null,sectionId:string|null,subjectId:string|null){
 if(campusId&&!canAccessCampus(auth, campusId))return false;
 const checks:Promise<unknown>[]=[];
 if(yearId)checks.push(env.DB.prepare("SELECT id FROM academic_years WHERE id=?1 AND organization_id=?2").bind(yearId,auth.organizationId).first());
 if(classId)checks.push(env.DB.prepare("SELECT id FROM classes WHERE id=?1 AND organization_id=?2 AND (?3 IS NULL OR campus_id=?3)").bind(classId,auth.organizationId,campusId).first());
 if(sectionId)checks.push(env.DB.prepare("SELECT id FROM sections WHERE id=?1 AND organization_id=?2 AND (?3 IS NULL OR campus_id=?3) AND (?4 IS NULL OR class_id=?4)").bind(sectionId,auth.organizationId,campusId,classId).first());
 if(subjectId)checks.push(env.DB.prepare("SELECT id FROM subjects WHERE id=?1 AND organization_id=?2").bind(subjectId,auth.organizationId).first());
 return (await Promise.all(checks)).every(Boolean);
}

export async function GET(){
 const auth=await authorize("learning.view");
 if(!auth)return Response.json({error:"You do not have permission to view the LMS workspace."},{status:403});
 if((auth.linkedStudentId||auth.linkedGuardianId)&&!auth.organizationWide)return Response.json({error:"Use your personal student learning workspace."},{status:403});
 await env.DB.batch([
  env.DB.prepare("INSERT OR IGNORE INTO lms_settings (id,organization_id,updated_by) VALUES (?1,?2,?3)").bind(crypto.randomUUID(),auth.organizationId,auth.userId),
  env.DB.prepare("INSERT OR IGNORE INTO lms_teacher_dashboard_preferences (id,organization_id,user_id,campus_id) VALUES (?1,?2,?3,?4)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,auth.activeCampusId),
 ]);
 const campusWhere=auth.activeCampusId?" AND x.campus_id=?2":"",bind=(statement:D1PreparedStatement)=>auth.activeCampusId?statement.bind(auth.organizationId,auth.activeCampusId):statement.bind(auth.organizationId),campus=auth.activeCampusId||"";
 const [resources,years,terms,grades,classes,sections,subjects,settings,preference,resourceEvents,assignmentEvents,syllabusEvents,summary,queue]=await Promise.all([
  Promise.resolve({results:[]}), // Records are served by /api/learning/workspace.
  env.DB.prepare("SELECT id,name,is_current FROM academic_years WHERE organization_id=?1 AND status='active' ORDER BY starts_on DESC").bind(auth.organizationId).all(),
  env.DB.prepare("SELECT id,name,academic_year_id FROM academic_terms WHERE organization_id=?1 AND status='active' ORDER BY sort_order,name").bind(auth.organizationId).all(),
  env.DB.prepare("SELECT id,name FROM grade_levels WHERE organization_id=?1 AND status='active' ORDER BY sort_order,name").bind(auth.organizationId).all(),
  env.DB.prepare("SELECT cl.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name ELSE g.name||' — '||cl.name END name,cl.grade_level_id,cl.campus_id,cl.academic_year_id FROM classes cl LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id WHERE cl.organization_id=?1 AND cl.status='active' AND (?2='' OR cl.campus_id IS NULL OR cl.campus_id=?2) ORDER BY g.sort_order,cl.sort_order,cl.name").bind(auth.organizationId,campus).all(),
  env.DB.prepare("SELECT se.id,CASE WHEN g.name IS NULL OR g.name='' THEN cl.name||' — '||se.name ELSE g.name||' — '||cl.name||' — '||se.name END name,se.class_id,se.campus_id FROM sections se JOIN classes cl ON cl.id=se.class_id AND cl.organization_id=se.organization_id LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=cl.organization_id WHERE se.organization_id=?1 AND se.status='active' AND (?2='' OR se.campus_id=?2) ORDER BY g.sort_order,cl.sort_order,se.name").bind(auth.organizationId,campus).all(),
  env.DB.prepare("SELECT id,name,code FROM subjects WHERE organization_id=?1 AND status='active' AND (?2='' OR campus_id IS NULL OR campus_id=?2) ORDER BY name").bind(auth.organizationId,campus).all(),
  env.DB.prepare("SELECT * FROM lms_settings WHERE organization_id=?1").bind(auth.organizationId).first(),
  env.DB.prepare("SELECT * FROM lms_teacher_dashboard_preferences WHERE organization_id=?1 AND user_id=?2").bind(auth.organizationId,auth.userId).first(),
  Promise.resolve({results:[]}),
  Promise.resolve({results:[]}),
  Promise.resolve({results:[]}),
  Promise.resolve({}),
  Promise.resolve([]),
 ]);
 const timeline=[...resourceEvents.results,...assignmentEvents.results,...syllabusEvents.results].sort((a,b)=>Number((b as Record<string,unknown>).occurred_at)-Number((a as Record<string,unknown>).occurred_at)).slice(0,20);
 return Response.json({canTransferDemo:auth.organizationWide && auth.organizationId===demoSourceSchoolId && auth.identityProvider==="chatgpt" && auth.permissions.has("backups.create"),workspaceKey:auth.organizationId+":"+auth.userId+":"+campus,resources:resources.results,academicYears:years.results,terms:terms.results,grades:grades.results,classes:classes.results,sections:sections.results,subjects:subjects.results,campuses:auth.campuses.filter(c=>!campus||c.id===campus),activeCampusId:auth.activeCampusId,settings,preference,summary,timeline,queue,role:roleFor(auth),permissions:{canManageResources:auth.permissions.has("resources.manage"),canPlan:auth.permissions.has("lms.plan"),canPublish:auth.permissions.has("lms.publish"),canReview:auth.permissions.has("lms.review"),canViewAnalytics:auth.permissions.has("lms.analytics.view"),canManageSettings:auth.organizationWide&&auth.permissions.has("lms.settings.manage")}}, {headers:{"cache-control":"private, no-store"}});
}

export async function POST(request:Request){
 const origin=requireSameOrigin(request);if(origin)return origin;
 const body=await request.json().catch(()=>null) as Record<string,unknown>|null,action=clean(body?.action,40),kind=clean(body?.kind,20);
 if(action==="save_preference"){
  const auth=await authorize("learning.view");if(!auth)return Response.json({error:"Permission denied."},{status:403});
  const year=clean(body?.academicYearId,80)||null,campus=clean(body?.campusId,80)||null,classId=clean(body?.classId,80)||null,section=clean(body?.sectionId,80)||null,subject=clean(body?.subjectId,80)||null,tab=tabs.includes(String(body?.activeTab))?String(body?.activeTab):"overview";
  if(!(await targetAllowed(auth,campus,year,classId,section,subject)))return Response.json({error:"One or more saved view filters are outside your authorized school scope."},{status:403});
  await env.DB.prepare("INSERT INTO lms_teacher_dashboard_preferences (id,organization_id,user_id,academic_year_id,campus_id,class_id,section_id,subject_id,active_tab) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9) ON CONFLICT(organization_id,user_id) DO UPDATE SET academic_year_id=excluded.academic_year_id,campus_id=excluded.campus_id,class_id=excluded.class_id,section_id=excluded.section_id,subject_id=excluded.subject_id,active_tab=excluded.active_tab,updated_at=unixepoch()*1000").bind(crypto.randomUUID(),auth.organizationId,auth.userId,year,campus,classId,section,subject,tab).run();
  return Response.json({ok:true,message:"LMS view saved."});
 }
 if(action==="save_settings"){
  const auth=await authorize("lms.settings.manage");if(!auth||!auth.organizationWide)return Response.json({error:"Organization-wide LMS settings permission is required."},{status:403});
  const landing=tabs.includes(String(body?.defaultLandingTab))?String(body?.defaultLandingTab):"overview",retention=Math.max(12,Math.min(120,Number(body?.activityRetentionMonths)||36));
  await env.DB.batch([
   env.DB.prepare("UPDATE lms_settings SET default_landing_tab=?1,show_student_progress=?2,show_parent_progress=?3,teacher_can_publish=?4,require_plan_review=?5,activity_retention_months=?6,updated_by=?7,updated_at=unixepoch()*1000 WHERE organization_id=?8").bind(landing,body?.showStudentProgress?1:0,body?.showParentProgress?1:0,body?.teacherCanPublish?1:0,body?.requirePlanReview?1:0,retention,auth.userId,auth.organizationId),
   env.DB.prepare("INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,outcome,metadata_json) VALUES (?1,?2,?3,'lms.settings.update','lms_settings','success',?4)").bind(crypto.randomUUID(),auth.organizationId,auth.userId,safeMetadata({landing,retention})),
  ]);
  return Response.json({ok:true,message:"LMS settings updated."});
 }
 if(kind!=="resource")return Response.json({error:"Assignments are managed in Homework & Assignments."},{status:400});
 const auth=await authorize("resources.manage");if(!auth)return Response.json({error:"You do not have permission for this action."},{status:403});
 if(!await enforceRateLimit(auth,"learning.resource.create",40,300))return Response.json({error:"Too many changes. Try again shortly."},{status:429});
 const id=crypto.randomUUID(),title=clean(body?.title,160),campusId=clean(body?.campusId,80)||auth.activeCampusId||"",year=clean(body?.academicYearId,80),classId=clean(body?.classId,80),section=clean(body?.sectionId,80)||null,subject=clean(body?.subjectId,80),status=body?.status==="published"?"published":"draft",now=Date.now(),externalUrl=clean(body?.externalUrl,1200);
 const description=resourceText(body?.description);
 if(description.length>RESOURCE_TEXT_LIMIT)return Response.json({error:resourceTextError},{status:400});
 if(!title)return Response.json({error:"Enter a title."},{status:400});
 if(!(await targetAllowed(auth,campusId||null,year||null,classId||null,section,subject||null)))return Response.json({error:"One or more resource targets are not available in this school or campus."},{status:403});
 if(externalUrl&&!/^https?:\/\//i.test(externalUrl))return Response.json({error:"Resource link must start with http:// or https://."},{status:400});
 await env.DB.batch([
  env.DB.prepare("INSERT INTO learning_resources (id,organization_id,campus_id,academic_year_id,class_id,section_id,subject_id,title,description,resource_type,external_url,status,published_at,created_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)").bind(id,auth.organizationId,campusId||null,year||null,classId||null,section,subject||null,title,description||null,externalUrl?"link":"note",externalUrl||null,status,status==="published"?now:null,auth.userId),
  env.DB.prepare("INSERT INTO lms_activity_events (id,organization_id,campus_id,academic_year_id,event_type,entity_type,entity_id,title,detail,actor_user_id,occurred_at) VALUES (?1,?2,?3,?4,'resource_created','learning_resource',?5,?6,?7,?8,?9)").bind(crypto.randomUUID(),auth.organizationId,campusId||null,year||null,id,title,clean(body?.description,500)||null,auth.userId,now),
  env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,?4,'learning.resource.create','learning_resource',?5,'success')").bind(crypto.randomUUID(),auth.organizationId,campusId||null,auth.userId,id),
 ]);
 return Response.json({ok:true,id});
}

export async function PATCH(request:Request){
 const origin=requireSameOrigin(request);if(origin)return origin;
 const body=await request.json().catch(()=>null) as Record<string,unknown>|null,id=clean(body?.id,80),status=clean(body?.status,20),auth=await authorize("resources.manage");
 if(!auth||body?.kind!=="resource"||!id||!["draft","published"].includes(status))return Response.json({error:"Invalid or unauthorized status change."},{status:403});
 const campusClause=auth.activeCampusId?" AND campus_id=?5":"",statement=env.DB.prepare(`UPDATE learning_resources SET status=?1,published_at=CASE WHEN ?1='published' THEN COALESCE(published_at,?2) ELSE published_at END,updated_at=?2 WHERE id=?3 AND organization_id=?4${campusClause}`),now=Date.now(),result=auth.activeCampusId?await statement.bind(status,now,id,auth.organizationId,auth.activeCampusId).run():await statement.bind(status,now,id,auth.organizationId).run();
 if(!result.meta.changes)return Response.json({error:"Item not found."},{status:404});
 await env.DB.prepare("INSERT INTO lms_activity_events (id,organization_id,campus_id,event_type,entity_type,entity_id,title,actor_user_id,occurred_at,metadata_json) SELECT ?1,organization_id,campus_id,'resource_status','learning_resource',id,title,?2,?3,?4 FROM learning_resources WHERE id=?5 AND organization_id=?6").bind(crypto.randomUUID(),auth.userId,now,safeMetadata({status}),id,auth.organizationId).run();
 return Response.json({ok:true});
}

export async function DELETE(request:Request){
 const origin=requireSameOrigin(request);if(origin)return origin;
 const url=new URL(request.url),id=clean(url.searchParams.get("id"),80),auth=await authorize("resources.manage");
 if(!auth||url.searchParams.get("kind")!=="resource"||!id)return Response.json({error:"Permission denied."},{status:403});
 const item=await env.DB.prepare("SELECT title,campus_id,academic_year_id FROM learning_resources WHERE id=?1 AND organization_id=?2").bind(id,auth.organizationId).first<{title:string;campus_id:string|null;academic_year_id:string|null}>();
 if(!item||item.campus_id&&!canAccessCampus(auth,item.campus_id))return Response.json({error:"Resource not found."},{status:404});
 await env.DB.batch([
  env.DB.prepare("DELETE FROM learning_resources WHERE id=?1 AND organization_id=?2").bind(id,auth.organizationId),
  env.DB.prepare("INSERT INTO lms_activity_events (id,organization_id,campus_id,academic_year_id,event_type,entity_type,entity_id,title,actor_user_id,occurred_at) VALUES (?1,?2,?3,?4,'resource_deleted','learning_resource',?5,?6,?7,?8)").bind(crypto.randomUUID(),auth.organizationId,item.campus_id,item.academic_year_id,id,item.title,auth.userId,Date.now()),
 ]);
 return Response.json({ok:true,deleted:1});
}
