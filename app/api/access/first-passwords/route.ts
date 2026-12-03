import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import { derivePassword, randomTemporaryPassword, sha256 } from "../../../../lib/managed-auth";
import { requireSameOrigin } from "../../../../lib/security";

export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) => Response.json(body, {status, headers: {"cache-control":"private, no-store"}});
type Kind = "student" | "parent" | "teacher";
type Ticket = {id: string; revision: string};
type Account = {id:string; name:string; username:string; password_salt:string; password_hash:string; password_iterations:number};
const encoder = new TextEncoder();
const currentYear = "JOIN academic_years y ON y.id=e.academic_year_id AND y.organization_id=e.organization_id AND y.is_current=1 AND y.status!='archived'";
const enrolled = `FROM enrollments e ${currentYear}
  JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id AND s.enrollment_status='active'`;
const matchingClass = "e.organization_id=?1 AND e.campus_id=?2 AND (?3='' OR e.class_id=?3) AND e.status='active'";
function roster(kind: Kind) {
  const teachingClass = (table: string) => `EXISTS (SELECT 1 FROM ${table} e ${currentYear}
    WHERE e.staff_id=t.id AND ${matchingClass})`;
  const link = {
    student: `EXISTS (SELECT 1 ${enrolled} WHERE s.id=a.student_id AND ${matchingClass})`,
    parent: `EXISTS (SELECT 1 ${enrolled} JOIN student_guardians sg ON sg.student_id=s.id
      JOIN guardians g ON g.id=sg.guardian_id AND g.organization_id=s.organization_id AND g.status='active'
      WHERE g.id=a.guardian_id AND (sg.receives_academic=1 OR sg.receives_financial=1) AND ${matchingClass})`,
    teacher: `EXISTS (SELECT 1 FROM staff t WHERE t.id=a.staff_id AND t.organization_id=a.organization_id AND t.status='active'
      AND ((?3='' AND t.campus_id=?2) OR ${teachingClass("class_teacher_assignments")} OR ${teachingClass("teacher_subject_assignments")}))`,
  };
  return `FROM managed_accounts a JOIN users u ON u.id=a.user_id AND u.status='active'
    JOIN organization_memberships m ON m.user_id=u.id AND m.organization_id=a.organization_id AND m.status='active'
    JOIN campuses c ON c.id=?2 AND c.organization_id=a.organization_id AND c.status='active'
    WHERE a.organization_id=?1 AND a.account_type='${kind==="teacher"?"staff":kind}'
      AND EXISTS (SELECT 1 FROM membership_roles mr JOIN roles r ON r.id=mr.role_id
        WHERE mr.membership_id=m.id AND r.key='${kind}' AND r.scope!='organization' AND (r.organization_id=?1 OR r.organization_id IS NULL))
      AND NOT EXISTS (SELECT 1 FROM membership_roles mr JOIN roles r ON r.id=mr.role_id
        WHERE mr.membership_id=m.id AND (r.key!='${kind}' OR r.scope='organization'))
      AND ${link[kind]}`;
}

async function context(request:Request) {
  const auth=await authorize("users.edit");
  if (!auth?.organizationWide) return reply({error:"School-wide account administration is required."},403);
  const params=new URL(request.url).searchParams;
  const campus=params.get("campus")||"", schoolClass=params.get("class")||"", kind=params.get("type");
  if ((auth.activeCampusId && auth.activeCampusId!==campus) || !auth.allowedCampusIds.has(campus) || (kind!=="student" && kind!=="parent" && kind!=="teacher")) {
    return reply({error:"Choose an available campus and account type."},400);
  }
  const classes=(await env.DB.prepare(`SELECT cl.id,cl.name FROM classes cl
    WHERE cl.organization_id=?1 AND (cl.campus_id=?2 OR cl.campus_id IS NULL) AND cl.status='active'
    AND (cl.academic_year_id IS NULL OR EXISTS (SELECT 1 FROM academic_years y WHERE y.id=cl.academic_year_id AND y.organization_id=?1 AND y.is_current=1 AND y.status!='archived'))
    ORDER BY cl.sort_order,cl.name`).bind(auth.organizationId,campus).all<{id:string;name:string}>()).results;
  if (schoolClass && !classes.some(c=>c.id===schoolClass)) return reply({error:"The class is unavailable in this campus."},400);
  return {auth,classes,scope:roster(kind),bindings:[auth.organizationId,campus,schoolClass] as const};
}

export async function GET(request:Request) {
  const ctx=await context(request);
  if (ctx instanceof Response) return ctx;
  const counts=await env.DB.prepare(`SELECT count(*) total, count(CASE WHEN a.must_change_password=1 THEN 1 END) eligible ${ctx.scope}`)
    .bind(...ctx.bindings).first<{eligible:number;total:number}>();
  return reply({classes:ctx.classes,eligible:counts?.eligible??0,personal:(counts?.total??0)-(counts?.eligible??0)});
}

// A lost response can be retried with the same in-memory run key and snapshot.
// The database stores only the normal salted password hash and a password-free audit event.
async function starter(key:CryptoKey, org:string, actor:string, ticket:Ticket) {
  const payload=encoder.encode(JSON.stringify([org,actor,ticket.id,ticket.revision]));
  const bytes=new Uint8Array(await crypto.subtle.sign("HMAC",key,payload));
  return "T"+Array.from(bytes.slice(0,16),b=>b.toString(16).padStart(2,"0")).join("");
}

export async function POST(request:Request) {
  const origin=requireSameOrigin(request);
  if (origin) return origin;
  const ctx=await context(request);
  if (ctx instanceof Response) return ctx;
  const body=await request.json().catch(()=>null);
  const {bindings,auth}=ctx;
  const eligible=ctx.scope+" AND a.must_change_password=1";
  if (body?.action==="prepare") {
    const rows=await env.DB.prepare(`SELECT a.id,a.password_salt ${eligible} ORDER BY a.id`).bind(...bindings).all<{id:string;password_salt:string}>();
    const tickets=await Promise.all(rows.results.map(async row=>({id:row.id,revision:await sha256(row.password_salt)})));
    return reply({key:randomTemporaryPassword(),tickets});
  }
  const tickets:Ticket[]=body?.tickets;
  if (body?.action!=="issue" || typeof body.key!=="string" || !/^[\w-]{32}$/.test(body.key) ||
      !Array.isArray(tickets) || !tickets.length || tickets.length>12 ||
      tickets.some(t=>!t || typeof t.id!=="string" || !t.id || t.id.length>160 || typeof t.revision!=="string" || !/^[\w-]{43}$/.test(t.revision)) ||
      new Set(tickets.map(t=>t.id)).size!==tickets.length) return reply({error:"Invalid password batch. Start a new selection."},400);
  const key=await crypto.subtle.importKey("raw",encoder.encode(body.key),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const placeholders=tickets.map((_,i)=>"?"+(i+4)).join(",");
  const result=await env.DB.prepare(`SELECT a.id,u.display_name name,a.username,a.password_salt,a.password_hash,a.password_iterations
    ${eligible} AND a.id IN (${placeholders})`).bind(...bindings,...tickets.map(t=>t.id)).all<Account>();
  const accounts=new Map(result.results.map(row=>[row.id,row]));
  const outputs = await Promise.all(tickets.map(async ticket=>{
    const row=accounts.get(ticket.id);
    if (!row) return null;
    const password=await starter(key,auth.organizationId,auth.userId,ticket);
    const credential={name:row.name,username:row.username,password};
    if (await sha256(row.password_salt)!==ticket.revision) {
      const check=await derivePassword(password,row.password_salt,row.password_iterations);
      return check.hash===row.password_hash ? {credential} : null;
    }
    const hash=await derivePassword(password);
    const statements=[
      env.DB.prepare(`UPDATE managed_accounts SET password_hash=?5,password_salt=?6,password_iterations=?7,
          failed_attempts=0,locked_until=NULL,credentials_changed_at=unixepoch()*1000,updated_at=unixepoch()*1000
        WHERE id=?4 AND password_salt=?8 AND id IN (SELECT a.id ${eligible} AND a.id=?4)`)
        .bind(...bindings,row.id,hash.hash,hash.salt,hash.iterations,row.password_salt),
      env.DB.prepare(`DELETE FROM managed_account_sessions WHERE organization_id=?1 AND account_id=?2
        AND EXISTS(SELECT 1 FROM managed_accounts WHERE id=?2 AND organization_id=?1 AND password_salt=?3)`).bind(auth.organizationId,row.id,hash.salt),
      env.DB.prepare(`INSERT INTO audit_logs(id,organization_id,campus_id,actor_user_id,action,entity_type,entity_id,outcome)
        SELECT ?1,?2,?3,?4,'account.bulk_first_password','managed_account',id,'success' FROM managed_accounts
        WHERE id=?5 AND organization_id=?2 AND password_salt=?6`).bind(crypto.randomUUID(),auth.organizationId,bindings[1],auth.userId,row.id,hash.salt)
    ];
    return {credential,statements};
  }));
  const statements=outputs.flatMap(item=>item?.statements??[]);
  const changes=statements.length?await env.DB.batch(statements):[];
  let index=0;
  const credentials=outputs.flatMap(item=>{
    if (!item) return [];
    if (!item.statements) return [item.credential];
    const changed=changes[index].meta.changes;
    index+=item.statements.length;
    return changed===1?[item.credential]:[];
  });
  return reply({credentials,skipped:tickets.length-credentials.length});
}
