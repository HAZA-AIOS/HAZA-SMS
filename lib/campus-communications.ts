/** Resolve sender administration from the authenticated session, not a client campus ID. */
type Channel="email"|"whatsapp";
type Campus={id:string;name:string;isMain:number};
type CommunicationAuth={
  organizationWide:boolean;
  activeCampusId:string|null;
  campuses:Campus[];
  allowedCampusIds:Set<string>;
  permissions:Set<string>;
  personalStaff?:boolean;
  personalStudent?:boolean;
  personalParent?:boolean;
  linkedStudentId?:string|null;
  linkedGuardianId?:string|null;
  linkedStaffId?:string|null;
};
export function resolveCampusCommunication(auth:CommunicationAuth|null,channel:Channel) {
  if(!auth||auth.personalStaff||auth.personalStudent||auth.personalParent||(!auth.organizationWide&&(auth.linkedStudentId||auth.linkedGuardianId||auth.linkedStaffId)))return null;
  if(!auth.permissions.has("communications.view"))return null;
  const campus=auth.activeCampusId
    ? auth.campuses.find(c=>c.id===auth.activeCampusId)
    : auth.organizationWide ? auth.campuses.find(c=>c.isMain===1)??(auth.campuses.length===1?auth.campuses[0]:undefined) : undefined;
  if(!campus||(!auth.organizationWide&&!auth.allowedCampusIds.has(campus.id)))return null;
  const localManager=!auth.organizationWide&&auth.permissions.has("campus.communications.manage");
  const canManage=localManager||(auth.organizationWide&&auth.permissions.has(`${channel}.manage`));
  const canSend=localManager||(auth.organizationWide&&auth.permissions.has(`${channel}.send`));
  if(!canManage&&!canSend)return null;
  const isMain=campus.isMain===1;
  return {campusId:campus.id,campusName:campus.name,isMain,legacyWorkspace:auth.organizationWide&&isMain,canManage,canSend};
}
export function campusCommunicationSecret(env:{CAMPUS_COMMUNICATION_CREDENTIAL_KEY?:string;EMAIL_CREDENTIAL_ENCRYPTION_KEY?:string}) {
  return env.CAMPUS_COMMUNICATION_CREDENTIAL_KEY || env.EMAIL_CREDENTIAL_ENCRYPTION_KEY;
}
type CredentialContext={organizationId:string;campusId:string;channel:Channel;purpose?:string};
const encode=(data:Uint8Array)=>btoa(String.fromCharCode(...data));
const decode=(value:string)=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
export function campusCommunicationCredentialsReady(secret?:string) {
  try{return !!secret && decode(secret).length===32;}catch{return false;}
}
async function credentialKey(secret:string) {
  if(!campusCommunicationCredentialsReady(secret))throw new Error("Campus communication credential storage is not configured.");
  return crypto.subtle.importKey("raw",decode(secret),"AES-GCM",false,["encrypt","decrypt"]);
}
function additionalData(context:CredentialContext) {
  if(!context.organizationId||!context.campusId)throw new Error("Missing credential scope.");
  return new TextEncoder().encode(JSON.stringify(["haza-campus-communications",1,context.organizationId,context.campusId,context.channel,context.purpose||"provider"]));
}
export async function sealCampusCommunicationCredential(secret:string,context:CredentialContext,value:string) {
  if(!value||value.length>12000)throw new Error("Invalid campus credential.");
  const nonce=crypto.getRandomValues(new Uint8Array(12));
  const sealed=await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,additionalData:additionalData(context)},await credentialKey(secret),new TextEncoder().encode(value));
  return {ciphertext:encode(new Uint8Array(sealed)),nonce:encode(nonce)};
}
export async function openCampusCommunicationCredential(secret:string,context:CredentialContext,record:{ciphertext:string;nonce:string}) {
  const plaintext=await crypto.subtle.decrypt({name:"AES-GCM",iv:decode(record.nonce),additionalData:additionalData(context)},await credentialKey(secret),decode(record.ciphertext));
  return new TextDecoder().decode(plaintext);
}

// For person-linked accounts the school record determines the campus. Administrative
// email accounts use campus memberships or genuinely organization-wide roles.
export const recipientCampusMembership = (campusParameter:string) => `(
 ${campusParameter} IS NULL OR EXISTS(SELECT 1 FROM managed_accounts ma
   LEFT JOIN students s ON s.id=ma.student_id AND s.organization_id=ma.organization_id
   LEFT JOIN staff st ON st.id=ma.staff_id AND st.organization_id=ma.organization_id
   WHERE ma.organization_id=om.organization_id AND ma.user_id=u.id AND
   (s.home_campus_id=${campusParameter} OR st.campus_id=${campusParameter} OR EXISTS(SELECT 1 FROM student_guardians sg JOIN students child ON child.id=sg.student_id
    WHERE sg.guardian_id=ma.guardian_id AND child.organization_id=om.organization_id AND child.home_campus_id=${campusParameter})))
 OR (NOT EXISTS(SELECT 1 FROM managed_accounts ma WHERE ma.organization_id=om.organization_id AND ma.user_id=u.id AND (ma.staff_id IS NOT NULL OR ma.student_id IS NOT NULL OR ma.guardian_id IS NOT NULL))
   AND (EXISTS(SELECT 1 FROM campus_memberships cm WHERE cm.membership_id=om.id AND cm.campus_id=${campusParameter})
   OR EXISTS(SELECT 1 FROM membership_roles mr JOIN roles r ON r.id=mr.role_id WHERE mr.membership_id=om.id AND (mr.campus_id=${campusParameter} OR (mr.campus_id IS NULL AND r.scope='organization'))))))`;
