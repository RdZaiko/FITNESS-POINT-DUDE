import { createHmac } from "node:crypto";
import { z } from "zod";

export const memberLoginInputSchema = z.object({
  phone: z.string().trim().min(1).max(22),
  password: z.string().min(1).max(128),
}).strict();

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Removes phone display punctuation and requires the stored canonical E.164 form. */
export function normalizeMemberPhone(value: string): string | null {
  const normalized = value.trim().replace(/[\s()-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}

/** A stable, non-deliverable Auth identifier derived only from the member UUID. */
export function memberAuthEmail(memberId: string): string {
  if (!uuidPattern.test(memberId)) throw new Error("Invalid gym member identifier.");
  return `member-${memberId.toLowerCase()}@login.fitnesspointdude.invalid`;
}

/** HMAC avoids storing a directly reversible phone number in the shared limiter. */
export function memberLoginRateLimitFingerprint(secret: string, phoneE164: string): string | null {
  if (Buffer.byteLength(secret, "utf8") < 32 || !/^\+[1-9]\d{7,14}$/.test(phoneE164)) return null;
  return createHmac("sha256", secret)
    .update("fitness-point-dude:member-login-rate-limit:v1\0", "utf8")
    .update(phoneE164, "utf8")
    .digest("hex");
}
