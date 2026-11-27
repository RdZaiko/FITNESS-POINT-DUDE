type TurnstileFailureReason =
  | "missing-configuration"
  | "invalid-token"
  | "timeout"
  | "network-error"
  | "verification-unavailable"
  | "malformed-response"
  | "verification-rejected"
  | "hostname-mismatch"
  | "action-mismatch"
  | "missing-timestamp"
  | "invalid-timestamp"
  | "future-timestamp"
  | "expired-token";

export type TurnstileVerificationResult =
  | { verified: true }
  | { verified: false; reason: TurnstileFailureReason };

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const EXPECTED_HOSTNAME = "fitnesspointdude.com";
const EXPECTED_ACTION = "feedback_submit";
const MAX_TOKEN_LENGTH = 2048;
const TOKEN_MAX_AGE_MS = 5 * 60 * 1000;
const SITEVERIFY_TIMEOUT_MS = 5000;

/**
 * Verify a Turnstile token on the server. Do not call this from client code.
 * The response deliberately contains no token, secret, or raw Siteverify data.
 */
export async function verifyTurnstileToken(token: unknown): Promise<TurnstileVerificationResult> {
  // Keep the private environment variable unread if this module is ever imported by browser code.
  if (typeof window !== "undefined") return { verified: false, reason: "missing-configuration" };

  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return { verified: false, reason: "missing-configuration" };
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_LENGTH || token.trim() !== token) {
    return { verified: false, reason: "invalid-token" };
  }

  const form = new URLSearchParams({ secret, response: token });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SITEVERIFY_TIMEOUT_MS);

  try {
    let response: Response;
    try {
      response = await fetch(SITEVERIFY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
        signal: controller.signal,
        cache: "no-store",
      });
    } catch {
      return controller.signal.aborted
        ? { verified: false, reason: "timeout" }
        : { verified: false, reason: "network-error" };
    }

    if (!response.ok) return { verified: false, reason: "verification-unavailable" };

    let result: unknown;
    try {
      result = await response.json();
    } catch {
      return { verified: false, reason: "malformed-response" };
    }

    if (!result || typeof result !== "object" || Array.isArray(result)) {
      return { verified: false, reason: "malformed-response" };
    }

    const data = result as Record<string, unknown>;
    if (typeof data.success !== "boolean") return { verified: false, reason: "malformed-response" };
    if (!data.success) return { verified: false, reason: "verification-rejected" };
    if (data.hostname !== EXPECTED_HOSTNAME) return { verified: false, reason: "hostname-mismatch" };
    if (data.action !== EXPECTED_ACTION) return { verified: false, reason: "action-mismatch" };
    if (typeof data.challenge_ts !== "string" || data.challenge_ts.length === 0) {
      return { verified: false, reason: "missing-timestamp" };
    }

    const challengeTime = Date.parse(data.challenge_ts);
    if (!Number.isFinite(challengeTime)) return { verified: false, reason: "invalid-timestamp" };

    const now = Date.now();
    if (challengeTime > now) return { verified: false, reason: "future-timestamp" };
    if (now - challengeTime > TOKEN_MAX_AGE_MS) return { verified: false, reason: "expired-token" };

    return { verified: true };
  } finally {
    clearTimeout(timeout);
  }
}
