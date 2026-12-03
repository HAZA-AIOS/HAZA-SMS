"use client";
import {useRouter} from "next/navigation";
import {accessSearchMatches,possibleAccessNameMatch} from "../lib/access-search";
import SearchFirstList from "./SearchFirstList";
import BulkManagedAccounts from "./BulkManagedAccounts";
import BulkFirstPasswords from "./BulkFirstPasswords";
import {useAppDialogs} from "./AppDialogs";
import { FormEvent, useMemo, useState } from "react";
import { cn, moduleSurface } from "./ui/TailwindPrimitives";

type Candidate = { id:string; name:string; reference:string; kind:string; detail:string|null };
type AccountCategory = "all"|"student"|"teacher"|"parent"|"staff"|"administrator"|"email";
type UserRow = {
  id:string; name:string; email:string; status:string; roles:string|null; role_key:string|null;
  membership_id:string; role_id:string|null; campus_id:string|null; campus_name:string|null;
  managed_account_id:string|null; username:string|null; account_type:string|null; must_change_password:number|null; random_starter?:number;
  linked_record:string|null; linked_name?:string|null; staff_category:string|null; relationship:string|null; related_students:string|null;
};
export type AccessData = {
  users:UserRow[]; canNumberFamilies?:boolean; canIssueFirstPasswords?:boolean;
  roles:{id:string;key:string;name:string;scope:string;is_system:number;permission_count:number;permission_codes:string|null}[];
  permissions:{code:string;module:string;action:string;sensitive:number}[];
  campuses:{id:string;name:string;code:string}[];
  students:Candidate[]; guardians:Candidate[]; staff:Candidate[]; schoolCode:string;
};

const adminRoleKeys = new Set(["super_administrator","school_administrator","principal"]);
const categories:{key:AccountCategory;label:string}[] = [
  {key:"all",label:"All accounts"},{key:"student",label:"Students"},{key:"teacher",label:"Teachers"},
  {key:"parent",label:"Parents"},{key:"staff",label:"Staff"},{key:"administrator",label:"Administrators"},
  {key:"email",label:"Email users"},
];
function userCategory(user:UserRow):Exclude<AccountCategory,"all"> {
  if (user.role_key === "student" || user.account_type === "student") return "student";
  if (user.role_key === "parent" || user.account_type === "parent") return "parent";
  if (user.role_key === "teacher") return "teacher";
  if (adminRoleKeys.has(user.role_key||"") || user.account_type === "administrator") return "administrator";
  return user.managed_account_id ? "staff" : "email";
}
function allowedRole(accountType:string, roleKey:string) {
  if (accountType==="student") return roleKey==="student";
  if (accountType==="parent") return roleKey==="parent";
  if (accountType==="teacher") return roleKey==="teacher";
  if (accountType==="administrator") return adminRoleKeys.has(roleKey);
  return !["student","parent","teacher",...adminRoleKeys].includes(roleKey);
}

export default function AccessControlPanel({data}:{data:AccessData}) {
  const dialogs = useAppDialogs();
  const router=useRouter();
  const [tab,setTab] = useState<"users"|"create"|"bulk"|"passwords"|"roles"|"permissions">("users");
  const [passwordsOpened,setPasswordsOpened]=useState(false);
  const [issuedUsernames,setIssuedUsernames]=useState<Set<string>>(()=>new Set());
  const [category,setCategory] = useState<AccountCategory>("all");
  const [query,setQuery] = useState("");
  const [browsing,setBrowsing] = useState(false);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const [accountType,setAccountType] = useState("student");
  const [linkedRecordId,setLinkedRecordId] = useState("");
  const [editing,setEditing] = useState<string|null>(null);
  const [credentials,setCredentials] = useState<{schoolCode?:string;username?:string;temporaryPassword:string}|null>(null);

  async function send(url:string,payload:Record<string,unknown>) {
    setBusy(true); setMessage(""); setCredentials(null);
    try {
      const response = await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
      const result = await response.json().catch(()=>({error:`Request failed (${response.status}).`}));
      if (!response.ok) { setMessage(result.error??"Request failed."); return; }
      if (result.credentials) {
        setCredentials(result.credentials);
        setLinkedRecordId("");
        router.refresh();
        setMessage("Starter credentials are ready. The user must replace this password at first sign-in.");
        return;
      }
      window.location.reload();
    } catch {
      setMessage("The request could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  async function submit(url:string,event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget), payload:Record<string,unknown> = Object.fromEntries(form.entries());
    payload.permissionCodes = form.getAll("permissionCodes");
    await send(url,payload);
  }
  async function numberFamilyAccounts() {
    if (!await dialogs.confirm("Assign campus family usernames to existing parent accounts? Families will use their new username with their existing password.")) return;
    setBusy(true);
    setMessage("");
    try {
      let remaining;
      do {
        const response = await fetch("/api/access/family-usernames", {method:"POST"});
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not assign family usernames.");
        remaining = result.remaining;
        if (!remaining) setMessage(result.missingCampus ? result.missingCampus+" family accounts need a campus before numbering." : "Family usernames are up to date.");
      } while (remaining > 0);
      router.refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not assign family usernames."); }
    finally { setBusy(false); }
  }
  async function removeAccount(user:UserRow) {
    if (await dialogs.confirm(`Remove dashboard access for ${user.name}? The linked school record will be preserved.`)) {
      void send("/api/access/users",{action:"delete",membershipId:user.membership_id,accountId:user.managed_account_id||""});
    }
  }
  const candidates = accountType==="student" ? data.students : accountType==="parent" ? data.guardians
    : accountType==="teacher" ? data.staff.filter((item)=>item.kind==="teaching") : accountType==="staff" ? data.staff.filter((item)=>item.kind!=="teaching") : [];
  const selectableRoles = data.roles.filter((role)=>allowedRole(accountType,role.key));
  const searchResults = useMemo(()=>{
    const users=data.users.filter(user=>category==="all"||userCategory(user)===category);
    const unlinked=[...data.students.map(record=>({...record,accountType:"student"})),...data.guardians.map(record=>({...record,accountType:"parent"})),...data.staff.map(record=>({...record,accountType:record.kind==="teaching"?"teacher":"staff"}))].filter(record=>category==="all"||record.accountType===category);
    if (!query.trim()) return {users,records:unlinked,possible:false};
    const matchedUsers=users.filter(user=>accessSearchMatches(query,[user.name,user.linked_name,user.email,user.username,user.roles,user.linked_record,user.related_students]));
    const matchedRecords=unlinked.filter(record=>accessSearchMatches(query,[record.name,record.reference,record.detail]));
    if(matchedUsers.length||matchedRecords.length)return {users:matchedUsers,records:matchedRecords,possible:false};
    return {users:users.filter(user=>possibleAccessNameMatch(query,user.linked_name||user.name)),records:unlinked.filter(record=>possibleAccessNameMatch(query,record.name)),possible:true};
  },[category,data.users,data.students,data.guardians,data.staff,query]);
  const filteredUsers=searchResults.users;
  function openCreate(record:Candidate&{accountType:string}){setAccountType(record.accountType);setLinkedRecordId(record.id);setTab("create");setCredentials(null);setMessage("");}
  const permissionGroups = useMemo(()=>Object.entries(data.permissions.reduce<Record<string,AccessData["permissions"]>>((groups,permission)=>{
    (groups[permission.module]??=[]).push(permission); return groups;
  },{})),[data.permissions]);

  return <div className={cn("access-page dashboard-module-page",moduleSurface)}>
    <div className="access-heading"><div><span className="eyebrow">ACCOUNT MANAGEMENT</span><h1>Users, Roles & Permissions</h1><p>Create role-specific access, keep credentials visible to administrators and manage every account safely.</p></div><span className="phase-badge complete">Secure</span></div>
    <section className="access-notice"><strong>Organization code: {data.schoolCode}</strong><span>Campus-scoped accounts may also sign in with their assigned campus code: {data.campuses.map(campus=>`${campus.name} (${campus.code})`).join(" · ")}.</span><span>Student and staff logins use official record numbers. Family logins use the campus code and a seven-digit number.</span><span>Starter passwords must be changed at first sign-in. Use First-time passwords to issue passwords by campus, class and account type.</span></section>
    {credentials?<section className="credential-card" role="status"><strong>Starter credentials</strong>{credentials.schoolCode?<span>School code: <b>{credentials.schoolCode}</b></span>:null}{credentials.username?<span>Username: <b>{credentials.username}</b></span>:null}<span>Password: <b className="select-all font-mono">{credentials.temporaryPassword}</b></span><small>Share privately. The account holder must create a new password at first sign-in.</small></section>:null}
    <div className="access-stats"><article><span>👥</span><strong>{data.users.length}</strong><small>Users</small></article><article><span>🛡️</span><strong>{data.roles.length}</strong><small>Roles</small></article><article><span>🔑</span><strong>{data.permissions.length}</strong><small>Permissions</small></article><article><span>🏢</span><strong>{data.campuses.length}</strong><small>Campuses</small></article></div>
    <div className="access-tabs" role="tablist"><button role="tab" aria-selected={tab==="users"} className={tab==="users"?"active":""} onClick={()=>setTab("users")}>Accounts</button><button role="tab" aria-selected={tab==="create"} className={tab==="create"?"active":""} onClick={()=>{setTab("create");setLinkedRecordId("")}}>Create school account</button><button role="tab" aria-selected={tab==="bulk"} className={tab==="bulk"?"active":""} onClick={()=>setTab("bulk")}>Bulk active accounts</button>{data.canIssueFirstPasswords&&<button role="tab" aria-selected={tab==="passwords"} className={tab==="passwords"?"active":""} onClick={()=>{setTab("passwords");setPasswordsOpened(true);setCredentials(null);setMessage("");}}>First-time passwords</button>}<button role="tab" aria-selected={tab==="roles"} className={tab==="roles"?"active":""} onClick={()=>setTab("roles")}>Roles</button><button role="tab" aria-selected={tab==="permissions"} className={tab==="permissions"?"active":""} onClick={()=>setTab("permissions")}>Permissions</button></div>
    {message&&<p role="status" className="access-message">{message}</p>}

    {tab==="bulk"&&<BulkManagedAccounts/>}
    {passwordsOpened&&data.canIssueFirstPasswords&&<div hidden={tab!=="passwords"}><BulkFirstPasswords campuses={data.campuses} schoolCode={data.schoolCode} onIssued={names=>setIssuedUsernames(previous=>new Set([...previous,...names]))}/></div>}
    {tab==="users"&&<div className="access-layout" style={{gridTemplateColumns:"minmax(0,1fr)"}}>
      <section className="access-card wide">
        <div className="card-title"><div><h2>Account list</h2><p>Search by real name, username, official ID or related student. Records without a login are labelled separately.</p></div></div>
        {category==="parent"&&data.canNumberFamilies&&<button type="button" disabled={busy} onClick={numberFamilyAccounts}>Assign campus family usernames</button>}<div className="account-toolbar"><div className="account-category-tabs">{categories.map((item)=><button key={item.key} className={category===item.key?"active":""} onClick={()=>setCategory(item.key)}>{item.label}<b>{data.users.filter((user)=>item.key==="all"||userCategory(user)===item.key).length}</b></button>)}</div><label className="account-search">🔎<input value={query} onFocus={()=>setBrowsing(true)} onChange={(event)=>{setBrowsing(true);setQuery(event.target.value);}} placeholder="Search name, username, student or employee ID…" aria-label="Search accounts and school records" autoComplete="off"/></label></div>
        {browsing?<div role="region" aria-label="Account search results" aria-live="polite"><p role="status" className="empty-account-list">{filteredUsers.length+searchResults.records.length} matching record(s){searchResults.possible?" · No exact match. Possible name matches below; verify the full name and official ID.":""}</p><div className="access-table account-table">
          <div className="table-row table-head"><span>Name / type</span><span>Linked record</span><span>Username / password</span><span>Role / campus</span><span>Status</span><span>Actions</span></div>
          {filteredUsers.slice(0,50).map((user)=><div className="account-row-wrap" key={user.membership_id}>
            <div className="table-row">
              <span><strong>{user.name}</strong><small>{userCategory(user).replace("_"," ")}{user.email?` · ${user.email}`:""}</small></span>
              <span><strong>{user.linked_record||"Email identity"}</strong>{user.linked_name&&user.linked_name!==user.name&&<small>Official name: {user.linked_name}</small>}<small>{user.relationship?`${user.relationship} of ${user.related_students||"no enrolled children"}`:user.staff_category||user.related_students||"School account"}</small></span>
              <span><strong>{user.username||"Verified email"}</strong><small>{user.username?(user.must_change_password?((user.random_starter||issuedUsernames.has(user.username)||user.account_type==="parent")?"Use the key to issue a first-time password":`Starter: ${user.username}123`):"Password changed by user"):"No school password"}</small></span>
              <span><strong>{user.roles||"No role"}</strong><small>{user.campus_name||"Organization-wide"}</small></span>
              <span className="account-status"><i className={"status-dot "+user.status}/>{user.status}</span>
              <span className="account-actions">
                <button type="button" title="Edit account" aria-label={`Edit ${user.name}`} onClick={()=>setEditing(editing===user.membership_id?null:user.membership_id)}>✏️</button>
                {user.managed_account_id?<button type="button" title="Issue a temporary password" aria-label={`Reset password for ${user.name}`} disabled={busy} onClick={()=>send("/api/access/users",{action:"reset_password",membershipId:user.membership_id,accountId:user.managed_account_id})}>🔑</button>:null}
                <button type="button" title={user.status==="active"?"Disable account":"Enable account"} aria-label={`${user.status==="active"?"Disable":"Enable"} ${user.name}`} disabled={busy} onClick={()=>send("/api/access/users",{action:user.status==="active"?"suspend":"reactivate",membershipId:user.membership_id,accountId:user.managed_account_id||""})}>{user.status==="active"?"⏸️":"▶️"}</button>
                <button type="button" title="Delete access account" aria-label={`Delete access for ${user.name}`} disabled={busy} onClick={()=>removeAccount(user)}>🗑️</button>
              </span>
            </div>
            {editing===user.membership_id?<form className="account-edit-row" onSubmit={(event)=>submit("/api/access/users",event)}>
              <input type="hidden" name="action" value="update"/><input type="hidden" name="membershipId" value={user.membership_id}/><input type="hidden" name="accountId" value={user.managed_account_id||""}/>
              {user.managed_account_id?<label>Username<input name="username" defaultValue={user.username||""} required/></label>:<label>Email login<input value={user.email} disabled/></label>}
              <label>Role<select name="roleId" defaultValue={user.role_id||""} required>{data.roles.map((role)=><option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
              <label>Campus<select name="campusId" defaultValue={user.campus_id||""}><option value="">Organization-wide</option>{data.campuses.map((campus)=><option key={campus.id} value={campus.id}>{campus.name}</option>)}</select></label>
              <button disabled={busy}>Save changes</button><button type="button" className="secondary" onClick={()=>setEditing(null)}>Cancel</button>
            </form>:null}
          </div>)}
          {searchResults.records.slice(0,Math.max(0,50-filteredUsers.length)).map(record=><div className="table-row" key={record.accountType+record.id}><span><strong>{record.name}</strong><small>{record.accountType} · official school record</small></span><span><strong>{record.reference}</strong><small>{record.detail||"School record"}</small></span><span>No login created</span><span>Not assigned</span><span>No account</span><span><button type="button" onClick={()=>openCreate(record)} aria-label={`Prepare account for ${record.name}`}>Create account</button></span></div>)}
          {!filteredUsers.length&&!searchResults.records.length?<p className="empty-account-list">No matching accounts or eligible school records. Try part of the real name or the official ID.</p>:null}
        </div>{filteredUsers.length+searchResults.records.length>50&&<p className="empty-account-list">Showing the first 50 results. Refine the search to find a specific person.</p>}</div>:<p className="empty-account-list">Click the search box to browse accounts and school records, then type to narrow the list.</p>}
      </section>
    </div>}

    {tab==="create"&&<div className="grid gap-4">
        <form className="access-card invite-form" onSubmit={(event)=>submit("/api/access/users",event)}><input type="hidden" name="action" value="create_managed"/><div className="card-title"><h2>Create school account</h2><p>Link one login to one official record.</p></div>
          <label>User type<select name="accountType" value={accountType} onChange={(event)=>{setAccountType(event.target.value);setLinkedRecordId("")}}><option value="student">Student</option><option value="teacher">Teacher</option><option value="parent">Parent / guardian</option><option value="staff">Other staff</option><option value="administrator">Administrator</option></select></label>
          {accountType==="administrator"?<label>Full name<input name="displayName" required/></label>:<label>Linked record<select name={accountType==="student"?"studentId":accountType==="parent"?"guardianId":"staffId"} required value={linkedRecordId} onChange={event=>setLinkedRecordId(event.target.value)}><option value="" disabled>Select record</option>{candidates.map((item)=><option key={item.id} value={item.id}>{item.name} · {item.reference}{item.detail?` · ${item.detail}`:""}</option>)}</select></label>}
          {accountType!=="parent"&&<label>Default username <small>(official record number; editable)</small><input name="username" placeholder="Leave empty to use record number"/></label>}
          <label>Specific role<select name="roleId" required defaultValue=""><option value="" disabled>Select role</option>{selectableRoles.map((role)=><option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
          <label>Campus scope<select name="campusId" required={accountType==="parent"} defaultValue=""><option value="">Use record / organization scope</option>{data.campuses.map((campus)=><option key={campus.id} value={campus.id}>{campus.name}</option>)}</select></label>
          <p className="starter-password-hint">{accountType==="parent"?"The family username and first-time password appear after creation.":<>First password will be <b>username123</b>.</>}</p><button disabled={busy}>{busy?"Creating…":"Create account"}</button>
        </form>
        <details className="access-card"><summary className="email-invite-summary">Invite by verified email</summary><form className="invite-form mt-4" onSubmit={(event)=>submit("/api/access/users",event)}><input type="hidden" name="action" value="invite_email"/><label>Full name<input name="displayName" required/></label><label>Email<input name="email" required type="email"/></label><label>Role<select name="roleId" required defaultValue=""><option value="" disabled>Select role</option>{data.roles.map((role)=><option key={role.id} value={role.id}>{role.name}</option>)}</select></label><label>Campus<select name="campusId" defaultValue=""><option value="">Organization-wide</option>{data.campuses.map((campus)=><option key={campus.id} value={campus.id}>{campus.name}</option>)}</select></label><button disabled={busy}>Create invitation</button></form></details>
    </div>}

    {tab==="roles"&&<div className="access-layout"><SearchFirstList label="roles" live><section className="access-card wide role-list"><div className="card-title"><h2>Roles and permission assignments</h2><p>Edit every role except the protected Super Administrator. System roles cannot be deleted.</p></div>{data.roles.map((role)=><article key={role.id}><span>🛡️</span><div className="min-w-0 flex-1"><strong>{role.name}</strong><small>{role.scope} scope · {role.permission_count} permissions</small>{role.key!=="super_administrator"?<details className="role-editor"><summary>Edit role and permissions</summary><form onSubmit={(event)=>submit("/api/access/roles",event)}><input type="hidden" name="action" value="update"/><input type="hidden" name="roleId" value={role.id}/><label>Role name<input name="name" defaultValue={role.name} required/></label><label>Scope<select name="scope" defaultValue={role.scope}><option value="organization">Organization</option><option value="campus">Campus</option><option value="class">Class</option><option value="self">Self</option></select></label><div className="role-permission-groups">{permissionGroups.map(([module,permissions])=><fieldset key={module}><legend>{module}</legend>{permissions.map((permission)=><label key={permission.code}><input type="checkbox" name="permissionCodes" value={permission.code} defaultChecked={(role.permission_codes||"").split(",").includes(permission.code)}/><span>{permission.action}</span><small>{permission.code}</small></label>)}</fieldset>)}</div><div className="role-form-actions"><button disabled={busy}>Save role</button>{!role.is_system?<button type="button" className="danger" disabled={busy} onClick={async()=>{if(await dialogs.confirm(`Delete role ${role.name}?`)) await send("/api/access/roles",{action:"delete",roleId:role.id});}}>Delete role</button>:null}</div></form></details>:<small className="protected-role">Protected owner role</small>}</div><b>{role.key==="super_administrator"?"Protected":role.is_system?"Editable system":"Custom"}</b></article>)}</section></SearchFirstList><form className="access-card invite-form" onSubmit={(event)=>submit("/api/access/roles",event)}><input type="hidden" name="action" value="create"/><div className="card-title"><h2>Create custom role</h2><p>Select only the permissions needed.</p></div><label>Role name<input name="name" required/></label><label>Scope<select name="scope" defaultValue="organization"><option value="organization">Organization</option><option value="campus">Campus</option><option value="class">Class</option><option value="self">Self</option></select></label><fieldset className="permission-picker"><legend>Permissions</legend>{data.permissions.map((permission)=><label key={permission.code}><input type="checkbox" name="permissionCodes" value={permission.code}/>{permission.code}</label>)}</fieldset><button disabled={busy}>Create role</button></form></div>}
    {tab==="permissions"&&<SearchFirstList label="permissions" live><section className="access-card permission-grid"><div className="card-title permission-heading"><div><h2>Permission catalogue</h2><p>Permissions are editable through each role so changes remain explicit and auditable.</p></div><button onClick={()=>setTab("roles")}>Edit role permissions</button></div><div>{data.permissions.map((permission)=><article key={permission.code}><span>🔑</span><div><strong>{permission.code}</strong><small>{permission.module} · {permission.action}</small></div>{permission.sensitive?<b>Sensitive</b>:null}</article>)}</div></section></SearchFirstList>}
  </div>;
}
