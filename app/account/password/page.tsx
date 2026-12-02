import { redirect } from "next/navigation";
import AuthVisualShell from "../../AuthVisualShell";
import { getManagedIdentity } from "../../../lib/managed-auth";
import PasswordForm from "./PasswordForm";
export const dynamic="force-dynamic";
export default async function PasswordPage(){const identity=await getManagedIdentity();if(!identity)redirect("/login");if(!identity.mustChangePassword)redirect("/?portal=dashboard");return <AuthVisualShell title="Secure your account" subtitle="Replace your temporary password." description="Your school created this account and linked it to the records your role is permitted to use."><span className="text-xs font-black uppercase tracking-[.22em] text-fuchsia-200/75">First sign-in</span><h2 className="mb-3 mt-3 text-3xl font-black">Create your password</h2><p className="mb-7 text-sm leading-6 text-violet-100/65">Welcome, {identity.displayName}. Your temporary password must be changed before the dashboard opens.</p><PasswordForm/></AuthVisualShell>}
