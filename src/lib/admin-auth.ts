import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const ADMIN_COOKIE_NAME = "offbook_admin_session";
export const ADMIN_SESSION_TTL_SEC = 12 * 60 * 60;

function getExpectedPassphrase(): string {
  return process.env.ADMIN_PASSPHRASE?.trim() || "";
}

function getSigningSecret(): Buffer {
  const explicit = process.env.ADMIN_SESSION_SECRET?.trim();
  if (explicit) {
    return createHash("sha256").update(explicit).digest();
  }
  return createHash("sha256")
    .update(`${getExpectedPassphrase()}:offbook-admin-v1`)
    .digest();
}

export function verifyPassphrase(candidate: unknown): boolean {
  if (typeof candidate !== "string" || candidate.length === 0) return false;
  const candidateDigest = createHash("sha256").update(candidate).digest();
  const expectedDigest = createHash("sha256")
    .update(getExpectedPassphrase())
    .digest();
  return timingSafeEqual(candidateDigest, expectedDigest);
}

export function createSessionToken(nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + ADMIN_SESSION_TTL_SEC;
  const payload = Buffer.from(
    JSON.stringify({ role: "admin", exp }),
    "utf8"
  ).toString("base64url");
  const sig = createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as { role?: unknown; exp?: unknown };
    return (
      decoded.role === "admin" &&
      typeof decoded.exp === "number" &&
      decoded.exp > Math.floor(Date.now() / 1000)
    );
  } catch {
    return false;
  }
}

export async function isAdminAuthenticated(): Promise<boolean> {
  const cookieStore = await cookies();
  return verifySessionToken(cookieStore.get(ADMIN_COOKIE_NAME)?.value);
}

export function getAdminCookieOptions(maxAge = ADMIN_SESSION_TTL_SEC) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge,
  };
}
