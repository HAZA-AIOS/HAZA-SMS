type Challenge = {
  action: "turn_left" | "turn_right";
  issuedAt: number;
  expiresAt: number;
  nonce: string;
  deviceIdentifier: string;
};
const encode = (value: string) =>
  btoa(value).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const decode = (value: string) =>
  atob(
    value
      .replaceAll("-", "+")
      .replaceAll("_", "/")
      .padEnd(Math.ceil(value.length / 4) * 4, "="),
  );
async function signature(payload: string, key: string) {
  const cryptoKey = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(key),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    ),
    signed = await crypto.subtle.sign(
      "HMAC",
      cryptoKey,
      new TextEncoder().encode(payload),
    );
  return encode(String.fromCharCode(...new Uint8Array(signed)));
}
export async function issueLivenessChallenge(
  deviceIdentifier: string,
  key: string,
  ttlSeconds = 60,
) {
  const now = Date.now(),
    challenge: Challenge = {
      action:
        crypto.getRandomValues(new Uint8Array(1))[0] % 2
          ? "turn_left"
          : "turn_right",
      issuedAt: now,
      expiresAt: now + ttlSeconds * 1000,
      nonce: crypto.randomUUID(),
      deviceIdentifier,
    },
    payload = encode(JSON.stringify(challenge));
  return {
    challenge: challenge.action,
    token: `${payload}.${await signature(payload, key)}`,
    expiresAt: challenge.expiresAt,
  };
}
export async function verifyLivenessChallenge(
  token: string,
  deviceIdentifier: string,
  result: string,
  key: string,
) {
  const [payload, supplied, ...extra] = token.split(".");
  if (!payload || !supplied || extra.length)
    return { ok: false, reason: "Malformed liveness challenge." };
  const expected = await signature(payload, key);
  let mismatch = expected.length ^ supplied.length;
  for (
    let index = 0;
    index < Math.max(expected.length, supplied.length);
    index++
  )
    mismatch |=
      (expected.charCodeAt(index) || 0) ^ (supplied.charCodeAt(index) || 0);
  if (mismatch)
    return { ok: false, reason: "Invalid liveness challenge signature." };
  let challenge: Challenge;
  try {
    challenge = JSON.parse(decode(payload));
  } catch {
    return { ok: false, reason: "Invalid liveness challenge payload." };
  }
  if (
    challenge.deviceIdentifier !== deviceIdentifier ||
    challenge.expiresAt < Date.now() ||
    challenge.issuedAt > Date.now() + 5000
  )
    return {
      ok: false,
      reason: "Liveness challenge expired or belongs to another device.",
    };
  if (challenge.action !== result)
    return { ok: false, reason: "Random liveness action was not completed." };
  return { ok: true, challenge };
}
