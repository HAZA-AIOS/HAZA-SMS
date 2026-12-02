import { env } from "cloudflare:workers";
import { cookies } from "next/headers";
import { getChatGPTUser } from "../app/chatgpt-auth";

export const MANAGED_SESSION_COOKIE = "sms_managed_session";
// Cloudflare Workers currently caps Web Crypto PBKDF2 at 100,000 iterations.
export const PASSWORD_ITERATIONS = 100_000;
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

const encoder = new TextEncoder();
const b64url = (bytes: Uint8Array) => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (value: string) => {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(normalized), (character) => character.charCodeAt(0));
};
const randomToken = (length: number) => {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return b64url(bytes);
};
export async function sha256(value: string) {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}
export async function derivePassword(password: string, salt = randomToken(18), iterations = PASSWORD_ITERATIONS) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromB64url(salt), iterations }, key, 256);
  return { hash: b64url(new Uint8Array(bits)), salt, iterations };
}
export async function verifyPassword(password: string, salt: string, expectedHash: string, iterations: number) {
  const { hash } = await derivePassword(password, salt, iterations);
  if (hash.length !== expectedHash.length) return false;
  let difference = 0;
  for (let index = 0; index < hash.length; index += 1) difference |= hash.charCodeAt(index) ^ expectedHash.charCodeAt(index);
  return difference === 0;
}
export function normalizeUsername(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 48);
}
export function randomTemporaryPassword() { return randomToken(24); }
export function defaultTemporaryPassword(username: string) {
  return `${normalizeUsername(username)}123`;
}

export type ManagedIdentity = {
  provider: "managed";
  userId: string;
  email: string;
  displayName: string;
  organizationId: string;
  accountId: string;
  accountType: string;
  mustChangePassword: boolean;
  linkedStudentId: string | null;
  linkedGuardianId: string | null;
  linkedStaffId: string | null;
};
export type ApplicationIdentity = ManagedIdentity | {
  provider: "chatgpt";
  userId: null;
  email: string;
  displayName: string;
  organizationId: null;
  accountId: null;
  accountType: null;
  mustChangePassword: false;
  linkedStudentId: null;
  linkedGuardianId: null;
  linkedStaffId: null;
};

export async function getManagedIdentity(): Promise<ManagedIdentity | null> {
  if (!env.DB) return null;
  const token = (await cookies()).get(MANAGED_SESSION_COOKIE)?.value;
  if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(`
    SELECT ma.id account_id,ma.organization_id,ma.account_type,ma.must_change_password,
      ma.student_id,ma.guardian_id,ma.staff_id,u.id user_id,u.email,u.display_name
    FROM managed_account_sessions s
    JOIN managed_accounts ma ON ma.id=s.account_id AND ma.organization_id=s.organization_id
    JOIN users u ON u.id=ma.user_id AND u.status='active'
    JOIN organization_memberships om ON om.user_id=u.id AND om.organization_id=ma.organization_id AND om.status='active'
    JOIN organizations o ON o.id=ma.organization_id AND o.status='active'
    WHERE s.token_hash=?1 AND s.expires_at>?2 LIMIT 1
  `).bind(tokenHash, Date.now()).first<Record<string, string | number | null>>();
  if (!row) return null;
  return {
    provider: "managed", userId: String(row.user_id), email: String(row.email), displayName: String(row.display_name),
    organizationId: String(row.organization_id), accountId: String(row.account_id), accountType: String(row.account_type),
    mustChangePassword: Boolean(row.must_change_password), linkedStudentId: row.student_id ? String(row.student_id) : null,
    linkedGuardianId: row.guardian_id ? String(row.guardian_id) : null, linkedStaffId: row.staff_id ? String(row.staff_id) : null,
  };
}
export async function getApplicationIdentity(): Promise<ApplicationIdentity | null> {
  const managed = await getManagedIdentity();
  if (managed) return managed;
  const chatgpt = await getChatGPTUser();
  return chatgpt ? { provider: "chatgpt", userId: null, email: chatgpt.email, displayName: chatgpt.displayName, organizationId: null, accountId: null, accountType: null, mustChangePassword: false, linkedStudentId: null, linkedGuardianId: null, linkedStaffId: null } : null;
}
export async function createManagedSession(accountId: string, organizationId: string) {
  const token = randomToken(32), tokenHash = await sha256(token), expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
  await env.DB.prepare("INSERT INTO managed_account_sessions (id,organization_id,account_id,token_hash,expires_at) VALUES (?1,?2,?3,?4,?5)")
    .bind(crypto.randomUUID(), organizationId, accountId, tokenHash, expiresAt).run();
  (await cookies()).set(MANAGED_SESSION_COOKIE, token, { httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: SESSION_TTL_SECONDS });
}
export async function destroyManagedSession() {
  const jar = await cookies(), token = jar.get(MANAGED_SESSION_COOKIE)?.value;
  if (token && env.DB) await env.DB.prepare("DELETE FROM managed_account_sessions WHERE token_hash=?1").bind(await sha256(token)).run();
  jar.set(MANAGED_SESSION_COOKIE, "", { httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: 0 });
}
