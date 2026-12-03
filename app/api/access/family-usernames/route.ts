import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import { nextFamilyUsername } from "../../../../lib/family-username";
import { requireSameOrigin } from "../../../../lib/security";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const origin = requireSameOrigin(request);
  if (origin) return origin;
  const auth = await authorize("users.edit");
  if (!auth?.organizationWide) return Response.json({error:"School-wide account administration is required."}, {status:403});

  const org = auth.organizationId;
  const selectedCampus = auth.activeCampusId
    ? await env.DB.prepare("SELECT code FROM campuses WHERE organization_id=?1 AND id=?2").bind(org,auth.activeCampusId).first<{code:string}>()
    : null;
  if(auth.activeCampusId && !selectedCampus)return Response.json({error:"Selected campus unavailable."},{status:404});
  const {results} = await env.DB.prepare(`
    SELECT a.id, a.username, a.account_type,
      COALESCE(
        (SELECT c.code FROM organization_memberships m JOIN membership_roles r ON r.membership_id=m.id
         JOIN campuses c ON c.id=r.campus_id AND c.organization_id=m.organization_id
         WHERE m.organization_id=a.organization_id AND m.user_id=a.user_id ORDER BY r.assigned_at DESC,c.id LIMIT 1),
        (SELECT c.code FROM student_guardians sg JOIN students s ON s.id=sg.student_id
         JOIN campuses c ON c.id=s.home_campus_id AND c.organization_id=s.organization_id
         WHERE s.organization_id=a.organization_id AND sg.guardian_id=a.guardian_id
         ORDER BY (s.enrollment_status='active') DESC,s.admitted_on,s.admission_number LIMIT 1)
      ) campus_code
    FROM managed_accounts a WHERE a.organization_id=?1 ORDER BY a.created_at,a.id
  `).bind(org).all<{id:string;username:string;account_type:string;campus_code:string|null}>();
  const names = new Set(results.map(row => row.username.toLowerCase()));
  const parents = results.filter(row => row.account_type === "parent" && (!selectedCampus || row.campus_code===selectedCampus.code) && !/^.+-family-\d{7}$/i.test(row.username));
  const pending = parents.filter(row => !!row.campus_code);
  const batch = pending.slice(0, 30);
  try {
    const statements = batch.flatMap(account => {
      const username = nextFamilyUsername(account.campus_code!, names);
      return [
        env.DB.prepare("INSERT INTO audit_logs(id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) SELECT ?1,?2,?3,'account.family_rename','managed_account',id,'success',?4 FROM managed_accounts WHERE id=?5 AND organization_id=?2 AND username=?6")
          .bind(crypto.randomUUID(),org,auth.userId,JSON.stringify({previous:account.username,username}),account.id,account.username),
        env.DB.prepare("UPDATE managed_accounts SET username=?1,updated_at=unixepoch()*1000 WHERE organization_id=?2 AND id=?3 AND username=?4 AND account_type='parent'")
          .bind(username,org,account.id,account.username),
      ];
    });
    if (statements.length) await env.DB.batch(statements);
  } catch {
    return Response.json({error:"The batch could not be renamed. Check campus codes and retry."},{status:409});
  }
  return Response.json({remaining:pending.length-batch.length,missingCampus:parents.length-pending.length});
}
