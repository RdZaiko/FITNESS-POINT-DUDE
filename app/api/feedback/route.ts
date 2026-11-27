import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { gymFeedbackSubmissionSchema, isSameOriginRequest, readFeedbackBody } from "@/lib/gym-feedback";
import { FEEDBACK_SESSION_COOKIE_NAME, verifyGymFeedbackSession } from "@/lib/gym-feedback-session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { verifyTurnstileToken } from "@/lib/turnstile";

const MAX_BODY_BYTES = 12_000;
const SESSION_SECRET_MIN_BYTES = 32;

function jsonError(message: string, status: number, retryAfter?: number) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (retryAfter) headers.set("Retry-After", String(Math.max(1, Math.ceil(retryAfter))));
  return NextResponse.json({ error: message }, { status, headers });
}

function readFeedbackSessionCookie(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;

  const matches = cookieHeader.split(";").map((part) => part.trim())
    .filter((part) => part.startsWith(`${FEEDBACK_SESSION_COOKIE_NAME}=`));
  if (matches.length !== 1) return null;

  const value = matches[0].slice(FEEDBACK_SESSION_COOKIE_NAME.length + 1);
  return value.length > 0 ? value : null;
}

function fingerprint(secret: string, purpose: "rate-limit" | "turnstile-replay", value: string): string {
  return createHmac("sha256", secret)
    .update(`fitness-point-dude:feedback:${purpose}:v1\0`, "utf8")
    .update(value, "utf8")
    .digest("hex");
}

function isInfrastructureVerificationFailure(reason: string): boolean {
  return ["missing-configuration", "timeout", "network-error", "verification-unavailable", "malformed-response"].includes(reason);
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request, process.env.APP_URL)) {
    return jsonError("This submission could not be verified. Refresh the page and try again.", 403);
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    if (!/^\d+$/.test(contentLengthHeader)) return jsonError("The feedback request could not be read.", 400);
    if (Number(contentLengthHeader) > MAX_BODY_BYTES) return jsonError("Your feedback is too long to submit.", 413);
  }
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return jsonError("Please submit feedback using the form.", 415);
  }

  const bodyResult = await readFeedbackBody(request.body, MAX_BODY_BYTES);
  if (!bodyResult.ok) {
    return bodyResult.reason === "too-large"
      ? jsonError("Your feedback is too long to submit.", 413)
      : jsonError("The feedback request is malformed. Please check it and try again.", 400);
  }

  let body: unknown;
  try {
    body = JSON.parse(bodyResult.text);
  } catch {
    return jsonError("Please check your feedback and try again.", 400);
  }
  const parsed = gymFeedbackSubmissionSchema.safeParse(body);
  if (!parsed.success) return jsonError("Enter your name, choose a rating, write your feedback, and complete verification.", 400);
  if (parsed.data.website.trim().length > 0) return jsonError("This submission could not be accepted.", 400);

  const sessionSecret = process.env.GYM_FEEDBACK_SESSION_SECRET;
  if (!sessionSecret || sessionSecret.trim() !== sessionSecret || Buffer.byteLength(sessionSecret, "utf8") < SESSION_SECRET_MIN_BYTES) {
    return jsonError("Feedback protection is temporarily unavailable. Please try again later.", 503);
  }

  const sessionCookie = readFeedbackSessionCookie(request);
  const session = verifyGymFeedbackSession(sessionCookie);
  if (!session) return jsonError("Your feedback session is invalid or expired. Refresh the page and try again.", 401);

  try {
    const supabase = createSupabaseAdminClient();
    const rateLimitFingerprint = fingerprint(sessionSecret, "rate-limit", session.id);
    const { data: limitData, error: limitError } = await supabase.rpc("consume_gym_feedback_submission_limit", {
      p_fingerprint: rateLimitFingerprint,
    });
    if (limitError) return jsonError("Feedback protection is temporarily unavailable. Please try again later.", 503);
    const limit = Array.isArray(limitData) ? limitData[0] : limitData;
    if (!limit || typeof limit.allowed !== "boolean") {
      return jsonError("Feedback protection is temporarily unavailable. Please try again later.", 503);
    }
    if (!limit.allowed) {
      return jsonError("Too many submissions. Please wait a few minutes before trying again.", 429, Number(limit.retry_after) || 600);
    }

    const verification = await verifyTurnstileToken(parsed.data.turnstileToken);
    if (!verification.verified) {
      return isInfrastructureVerificationFailure(verification.reason)
        ? jsonError("Verification is temporarily unavailable. Please try again.", 503)
        : jsonError("Verification failed or expired. Complete the challenge again.", 403);
    }

    const tokenDigest = fingerprint(sessionSecret, "turnstile-replay", parsed.data.turnstileToken);
    const { data: claimed, error: claimError } = await supabase.rpc("claim_gym_feedback_turnstile_token", {
      p_token_digest: tokenDigest,
    });
    if (claimError || typeof claimed !== "boolean") {
      return jsonError("Feedback protection is temporarily unavailable. Please try again later.", 503);
    }
    if (!claimed) return jsonError("This verification was already used. Complete a new challenge and try again.", 409);

    const { error: insertError } = await supabase.from("gym_feedback").insert({
      name: parsed.data.name,
      rating: parsed.data.rating,
      message: parsed.data.message,
      public_consent: parsed.data.publicConsent,
    });
    if (insertError) return jsonError("Your feedback could not be saved. Please try again later.", 503);

    return NextResponse.json({
      ok: true,
      message: "Thank you for sharing your feedback. It will be reviewed by the gym team before it appears publicly.",
    }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch {
    return jsonError("Feedback submissions are temporarily unavailable. Please try again later.", 503);
  }
}
