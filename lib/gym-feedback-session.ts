import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const FEEDBACK_SESSION_COOKIE_NAME = "fpd_feedback_session";
export const FEEDBACK_SESSION_TTL_SECONDS = 2 * 60 * 60;
const SESSION_ID_BYTES = 32;
const SESSION_SECRET_MIN_BYTES = 32;
const SESSION_VERSION = "v1";

export type GymFeedbackSession = {
  id: string;
  issuedAt: number;
  expiresAt: number;
};

function getSigningSecret(): string | null {
  // Do not read a private environment value if this module is accidentally used in browser code.
  if (typeof window !== "undefined") return null;
  const secret = process.env.GYM_FEEDBACK_SESSION_SECRET;
  if (!secret || secret.trim() !== secret || Buffer.byteLength(secret, "utf8") < SESSION_SECRET_MIN_BYTES) return null;
  return secret;
}

function signatureFor(payload: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(payload, "utf8").digest();
}

function encodeSession(session: GymFeedbackSession, secret: string): string {
  const payload = `${SESSION_VERSION}.${session.id}.${session.issuedAt}.${session.expiresAt}`;
  const signature = signatureFor(payload, secret).toString("base64url");
  return `${payload}.${signature}`;
}

/** Create a short-lived opaque session cookie value. The signing key is read only server-side. */
export function createGymFeedbackSession(nowMs = Date.now()): string | null {
  const secret = getSigningSecret();
  if (!secret || !Number.isSafeInteger(nowMs) || nowMs < 0) return null;

  const issuedAt = Math.floor(nowMs / 1000);
  const session: GymFeedbackSession = {
    id: randomBytes(SESSION_ID_BYTES).toString("base64url"),
    issuedAt,
    expiresAt: issuedAt + FEEDBACK_SESSION_TTL_SECONDS,
  };
  return encodeSession(session, secret);
}

/** Validate version, timestamps, format, and signature without logging or echoing the cookie. */
export function verifyGymFeedbackSession(
  cookieValue: unknown,
  nowMs = Date.now(),
): GymFeedbackSession | null {
  const secret = getSigningSecret();
  if (!secret || typeof cookieValue !== "string" || cookieValue.length > 256 || !Number.isSafeInteger(nowMs) || nowMs < 0) {
    return null;
  }

  const parts = cookieValue.split(".");
  if (parts.length !== 5 || parts[0] !== SESSION_VERSION) return null;
  const [, id, issuedText, expiresText, signatureText] = parts;
  if (!/^[A-Za-z0-9_-]{43}$/.test(id) || !/^(0|[1-9]\d{0,11})$/.test(issuedText) || !/^(0|[1-9]\d{0,11})$/.test(expiresText) || !/^[A-Za-z0-9_-]{43}$/.test(signatureText)) {
    return null;
  }

  const issuedAt = Number(issuedText);
  const expiresAt = Number(expiresText);
  const nowSeconds = Math.floor(nowMs / 1000);
  if (!Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt)) return null;
  if (issuedAt > nowSeconds || expiresAt <= nowSeconds || expiresAt - issuedAt !== FEEDBACK_SESSION_TTL_SECONDS) return null;

  const payload = `${SESSION_VERSION}.${id}.${issuedAt}.${expiresAt}`;
  const suppliedSignature = Buffer.from(signatureText, "base64url");
  const expectedSignature = signatureFor(payload, secret);
  if (suppliedSignature.length !== expectedSignature.length || suppliedSignature.toString("base64url") !== signatureText || !timingSafeEqual(suppliedSignature, expectedSignature)) return null;

  return { id, issuedAt, expiresAt };
}
