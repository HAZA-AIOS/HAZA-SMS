import { env } from "cloudflare:workers";

export type BiometricSecurityRules = {
  max_failed_attempts: number;
  lockout_minutes: number;
  challenge_ttl_seconds: number;
  template_retention_days: number;
  review_confidence_threshold: number;
};
export const defaultBiometricSecurity: BiometricSecurityRules = {
  max_failed_attempts: 5,
  lockout_minutes: 15,
  challenge_ttl_seconds: 60,
  template_retention_days: 730,
  review_confidence_threshold: 0.62,
};
export async function biometricSecurityRules(
  organizationId: string,
  campusId: string,
) {
  return (
    (await env.DB.prepare(
      "SELECT max_failed_attempts,lockout_minutes,challenge_ttl_seconds,template_retention_days,review_confidence_threshold FROM biometric_security_settings WHERE organization_id=?1 AND campus_id=?2",
    )
      .bind(organizationId, campusId)
      .first<BiometricSecurityRules>()) || defaultBiometricSecurity
  );
}
export async function assertBiometricDeviceAvailable(
  organizationId: string,
  deviceId: string,
) {
  const state = await env.DB.prepare(
    "SELECT failed_attempts,locked_until FROM biometric_device_security WHERE organization_id=?1 AND device_id=?2",
  )
    .bind(organizationId, deviceId)
    .first<{ failed_attempts: number; locked_until: number | null }>();
  if (state?.locked_until && state.locked_until > Date.now())
    return {
      ok: false as const,
      error: `Device locked until ${new Date(state.locked_until).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}.`,
    };
  if (state?.locked_until)
    await env.DB.prepare(
      "UPDATE biometric_device_security SET failed_attempts=0,locked_until=NULL,updated_at=unixepoch()*1000 WHERE organization_id=?1 AND device_id=?2",
    )
      .bind(organizationId, deviceId)
      .run();
  return { ok: true as const };
}
export async function recordBiometricSuccess(
  organizationId: string,
  deviceId: string,
) {
  await env.DB.prepare(
    "INSERT INTO biometric_device_security (id,organization_id,device_id,failed_attempts) VALUES (?1,?2,?3,0) ON CONFLICT(organization_id,device_id) DO UPDATE SET failed_attempts=0,locked_until=NULL,updated_at=unixepoch()*1000",
  )
    .bind(crypto.randomUUID(), organizationId, deviceId)
    .run();
}
export async function recordBiometricFailure(
  organizationId: string,
  campusId: string,
  deviceId: string,
  rules: BiometricSecurityRules,
  details: string,
) {
  const current = await env.DB.prepare(
      "SELECT failed_attempts FROM biometric_device_security WHERE organization_id=?1 AND device_id=?2",
    )
      .bind(organizationId, deviceId)
      .first<{ failed_attempts: number }>(),
    attempts = (current?.failed_attempts || 0) + 1,
    locked = attempts >= rules.max_failed_attempts,
    lockedUntil = locked ? Date.now() + rules.lockout_minutes * 60000 : null;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO biometric_device_security (id,organization_id,device_id,failed_attempts,locked_until,last_failure_at) VALUES (?1,?2,?3,?4,?5,unixepoch()*1000) ON CONFLICT(organization_id,device_id) DO UPDATE SET failed_attempts=excluded.failed_attempts,locked_until=excluded.locked_until,last_failure_at=excluded.last_failure_at,updated_at=unixepoch()*1000",
    ).bind(
      crypto.randomUUID(),
      organizationId,
      deviceId,
      attempts,
      lockedUntil,
    ),
    ...(locked
      ? [
          env.DB.prepare(
            "INSERT INTO biometric_security_incidents (id,organization_id,campus_id,device_id,incident_type,severity,details,status) VALUES (?1,?2,?3,?4,'device_lockout','high',?5,'open')",
          ).bind(
            crypto.randomUUID(),
            organizationId,
            campusId,
            deviceId,
            details,
          ),
        ]
      : []),
  ]);
  return { attempts, locked, lockedUntil };
}

async function tokenHash(token: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function storeLivenessChallenge(
  organizationId: string,
  deviceId: string,
  token: string,
  expiresAt: number,
) {
  await env.DB.prepare(
    "INSERT INTO biometric_liveness_challenges (id,organization_id,device_id,token_hash,expires_at) VALUES (?1,?2,?3,?4,?5)",
  )
    .bind(
      crypto.randomUUID(),
      organizationId,
      deviceId,
      await tokenHash(token),
      expiresAt,
    )
    .run();
}

export async function consumeLivenessChallenge(
  organizationId: string,
  deviceId: string,
  token: string,
) {
  const result = await env.DB.prepare(
    "UPDATE biometric_liveness_challenges SET used_at=unixepoch()*1000 WHERE organization_id=?1 AND device_id=?2 AND token_hash=?3 AND used_at IS NULL AND expires_at>=unixepoch()*1000",
  )
    .bind(organizationId, deviceId, await tokenHash(token))
    .run();
  return Boolean(result.meta.changes);
}
