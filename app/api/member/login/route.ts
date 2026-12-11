import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { apiRateLimitResponse } from "@/lib/gym-rate-limit";
import { isSameOriginRequest, readFeedbackBody } from "@/lib/gym-feedback";
import {
  createGymMemberSession,
  getGymMemberSessionKeyConfigurationCategory,
  GymMemberSessionCreateRejectedError,
  GymMemberSessionRpcError,
} from "@/lib/gym-member-session";
import { setGymMemberSessionCookie, clearLegacySupabaseAuthCookies } from "@/lib/gym-member-session-cookie";
import { memberAuthEmail, memberLoginInputSchema, memberLoginRateLimitFingerprint, normalizeMemberPhone } from "@/lib/member-login";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseConfig } from "@/lib/supabase/config";

const MAX_BODY_BYTES = 4096;
const LOGIN_FAILURE = "We could not sign you in. Check your registered number and password, or ask the gym administrator for help.";
const SERVICE_FAILURE = "Member sign-in is temporarily unavailable. Please try again later.";
const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

type LoginFailureStage =
  | "admin_client"
  | "rate_limit_rpc"
  | "rate_limit_response"
  | "member_lookup"
  | "supabase_config"
  | "auth_request"
  | "session_key_validation"
  | "session_encryption"
  | "session_create_rpc"
  | "session_cookie";

function logServiceFailure(
  stage: LoginFailureStage,
  category:
    | "missing_configuration"
    | "dependency_error"
    | "invalid_response"
    | "exception"
    | "returned_false"
    | "root_key_format_failure"
    | "previous_key_format_failure"
    | "duplicate_key_identifiers"
    | "key_derivation_failure",
  details: { code?: string; status?: number } = {},
): void {
  // Log only fixed labels. Never attach the request, provider error, phone,
  // synthetic email, Auth payload, cookie, token, or environment value.
  console.error("[member-login] service unavailable", { stage, category, ...details });
}

function logSessionKeyValidation(category: "valid_configuration"): void {
  console.info("[member-login] session key validation", {
    stage: "session_key_validation",
    category,
  });
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request, process.env.APP_URL)) {
    return jsonError("Sign-in request could not be verified. Refresh the page and try again.", 403);
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError("Please check the sign-in details and try again.", 400);
  }
  const contentLength = request.headers.get("content-length");
  if (contentLength && !/^\d+$/.test(contentLength)) return jsonError("Please check the sign-in details and try again.", 400);
  if (contentLength && Number(contentLength) > MAX_BODY_BYTES) return jsonError("Please check the sign-in details and try again.", 413);
  const body = await readFeedbackBody(request.body, MAX_BODY_BYTES);
  if (!body.ok) return jsonError("Please check the sign-in details and try again.", body.reason === "too-large" ? 413 : 400);

  let raw: unknown;
  try { raw = JSON.parse(body.text); } catch { return jsonError("Please check the sign-in details and try again.", 400); }
  const parsed = memberLoginInputSchema.safeParse(raw);
  const phone = parsed.success ? normalizeMemberPhone(parsed.data.phone) : null;
  if (!parsed.success || !phone) return jsonError(LOGIN_FAILURE, 401);

  const fingerprintSecret = process.env.GYM_MEMBER_LOGIN_RATE_LIMIT_SECRET;
  const fingerprint = fingerprintSecret ? memberLoginRateLimitFingerprint(fingerprintSecret, phone) : null;
  if (!fingerprint) {
    logServiceFailure("rate_limit_response", "missing_configuration");
    return jsonError(SERVICE_FAILURE, 503);
  }

  let failureStage: LoginFailureStage = "admin_client";
  try {
    const serviceClient = createSupabaseAdminClient();
    failureStage = "rate_limit_rpc";
    const { data: limitRows, error: limitError } = await serviceClient.rpc(
      "consume_gym_feedback_submission_limit",
      { p_fingerprint: fingerprint },
    );
    failureStage = "rate_limit_response";
    const limit = Array.isArray(limitRows) ? limitRows[0] : limitRows;
    if (limitError) {
      logServiceFailure("rate_limit_rpc", "dependency_error");
      return jsonError(SERVICE_FAILURE, 503);
    }
    if (typeof limit?.allowed !== "boolean") {
      logServiceFailure("rate_limit_response", "invalid_response");
      return jsonError(SERVICE_FAILURE, 503);
    }
    if (!limit.allowed) return apiRateLimitResponse(Number(limit.retry_after) || 60);

    // Narrow service-role RPC returns only IDs; no member table query or PII is exposed.
    failureStage = "member_lookup";
    const { data: rows, error: lookupError } = await serviceClient.rpc("resolve_active_gym_member_login", {
      p_phone_e164: phone,
    });
    const mapping = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
    if (lookupError || !mapping || typeof mapping.member_id !== "string" || typeof mapping.auth_user_id !== "string") {
      if (lookupError) logServiceFailure("member_lookup", "dependency_error");
      return jsonError(LOGIN_FAILURE, 401);
    }

    failureStage = "supabase_config";
    const { url, publishableKey } = getSupabaseConfig();
    const authClient = createSupabaseClient(url, publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    failureStage = "auth_request";
    const { data, error } = await authClient.auth.signInWithPassword({
      email: memberAuthEmail(mapping.member_id),
      password: parsed.data.password,
    });
    if (error || !data.user || !data.session || data.user.id !== mapping.auth_user_id) {
      return jsonError(LOGIN_FAILURE, 401);
    }

    failureStage = "session_key_validation";
    const keyConfiguration = getGymMemberSessionKeyConfigurationCategory();
    if (keyConfiguration !== "valid_configuration") {
      logServiceFailure("session_key_validation", keyConfiguration);
      return jsonError(SERVICE_FAILURE, 503);
    }
    logSessionKeyValidation(keyConfiguration);

    failureStage = "session_encryption";
    const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS);
    const created = await createGymMemberSession({
      memberId: mapping.member_id,
      authUserId: mapping.auth_user_id,
      expiresAt,
      tokens: {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        accessTokenExpiresAt: data.session.expires_at ?? 0,
      },
    }, (stage) => { failureStage = stage; });
    failureStage = "session_cookie";
    const response = NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
    setGymMemberSessionCookie(response, created.cookie, created.expiresAt);
    clearLegacySupabaseAuthCookies(response, request);
    return response;
  } catch (error) {
    if (error instanceof GymMemberSessionCreateRejectedError) {
      logServiceFailure("session_create_rpc", "returned_false");
      return jsonError(SERVICE_FAILURE, 503);
    }
    const rpcDetails = error instanceof GymMemberSessionRpcError
      ? { code: error.code, status: error.status }
      : {};
    logServiceFailure(
      failureStage,
      failureStage === "admin_client" || failureStage === "supabase_config" ? "missing_configuration" : "exception",
      rpcDetails,
    );
    return jsonError(SERVICE_FAILURE, 503);
  }
}
