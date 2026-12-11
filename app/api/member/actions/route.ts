import { NextResponse } from "next/server";
import { z } from "zod";
import { isSameOriginRequest, readFeedbackBody } from "@/lib/gym-feedback";
import { getIndiaDate } from "@/lib/gym-management";
import { getGymMemberAuthContext } from "@/lib/gym-member-session-auth";
import { revokeAllGymMemberSessionsForAuthUser } from "@/lib/gym-member-session";
import { clearGymMemberSessionCookie } from "@/lib/gym-member-session-cookie";
import { isMissingFunctionError } from "@/lib/gym-schema-compat";

const MAX_BODY_BYTES = 16_384;
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("submit-score"), exercise: z.enum(["deadlift", "bench_press", "squat"]), scoreKg: z.number().finite().positive().max(1000) }).strict(),
  z.object({ action: z.literal("attendance-request"), locationAccuracyM: z.number().finite().positive().max(100) }).strict(),
  z.object({ action: z.literal("score-consent"), scoreId: z.string().uuid(), consent: z.boolean() }).strict(),
  z.object({ action: z.literal("challenge-progress"), participantId: z.string().uuid(), progress: z.string().max(1000) }).strict(),
  z.object({ action: z.literal("challenge-join"), challengeId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("change-password"), password: z.string().min(12).max(128) }).strict(),
]);

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request, process.env.APP_URL)) return failure("Request could not be verified.", 403);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return failure("Check the submitted details.", 400);
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) return failure("Check the submitted details.", 413);
  const body = await readFeedbackBody(request.body, MAX_BODY_BYTES);
  if (!body.ok) return failure("Check the submitted details.", body.reason === "too-large" ? 413 : 400);
  let raw: unknown;
  try { raw = JSON.parse(body.text); } catch { return failure("Check the submitted details.", 400); }
  const parsed = actionSchema.safeParse(raw);
  if (!parsed.success) return failure("Check the submitted details.", 400);

  const context = await getGymMemberAuthContext();
  if (!context) return failure("Your member session is no longer valid. Please sign in again.", 401);

  try {
    const { supabase, member, authUserId, session } = context;
    switch (parsed.data.action) {
      case "submit-score": {
        const { error } = await supabase.from("gym_workout_scores").insert({
          member_id: member.id,
          exercise: parsed.data.exercise,
          score_kg: parsed.data.scoreKg,
          recorded_on: getIndiaDate(),
          submitted_by: authUserId,
        });
        if (error) return failure("Score could not be submitted. Check the portal setup and try again.", 400);
        break;
      }
      case "attendance-request": {
        const { error } = await supabase.from("gym_attendance_verification_requests").insert({
          member_id: member.id,
          attendance_date: getIndiaDate(),
          location_accuracy_m: Math.round(parsed.data.locationAccuracyM * 100) / 100,
          camera_permission_granted: true,
        });
        if (error?.code === "23505") return failure("A request or attendance record already exists for today.", 409);
        if (error) return failure("Your request could not be submitted. Ask gym staff for help.", 400);
        break;
      }
      case "score-consent": {
        const { error } = await supabase.rpc("set_gym_score_public_consent", {
          p_score_id: parsed.data.scoreId,
          p_consent: parsed.data.consent,
        });
        if (error) return failure("Score sharing preference could not be saved. Try again later.", 400);
        break;
      }
      case "challenge-progress": {
        const { error } = await supabase.rpc("update_gym_challenge_progress", {
          p_participant_id: parsed.data.participantId,
          p_progress: parsed.data.progress,
        });
        if (error) return failure("Progress could not be saved.", 400);
        break;
      }
      case "challenge-join": {
        const { data, error } = await supabase.rpc("request_gym_challenge_join", {
          p_challenge_id: parsed.data.challengeId,
        });
        if (error && isMissingFunctionError(error, "request_gym_challenge_join")) {
          return NextResponse.json({
            error: "Challenge join requests are temporarily unavailable while the approval setup is completed.",
            featureUnavailable: true,
          }, { status: 503, headers: { "Cache-Control": "no-store" } });
        }
        if (error?.code === "23505") {
          return failure("This challenge request could not be submitted. It may be closed, already requested, or already joined.", 409);
        }
        if (error?.code === "42501") return failure("Your member account is not authorized to request this challenge.", 403);
        if (error) return failure("The challenge request could not be verified or saved. Please try again later.", 503);
        const request = Array.isArray(data) ? data[0] : data;
        if (!request || typeof request.request_id !== "string" || !["pending", "approved", "rejected"].includes(request.request_status)) {
          return failure("The challenge request could not be verified or saved. Please try again later.", 503);
        }
        return NextResponse.json({ success: true, requestStatus: request.request_status }, { headers: { "Cache-Control": "no-store" } });
      }
      case "change-password": {
        const { data, error: sessionError } = await supabase.auth.setSession({
          access_token: session.tokens.accessToken,
          refresh_token: session.tokens.refreshToken,
        });
        if (sessionError || data.user?.id !== authUserId) return failure("Password could not be updated. Please try again.", 401);
        const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
        if (error) return failure("Password could not be updated. Please try again.", 400);
        try {
          await revokeAllGymMemberSessionsForAuthUser(authUserId);
        } catch {
          return failure("The password was updated, but existing member sessions could not be revoked. Retry or contact gym support before considering the change complete.", 503);
        }
        const response = NextResponse.json({ success: true, reauthenticationRequired: true }, { headers: { "Cache-Control": "no-store" } });
        clearGymMemberSessionCookie(response);
        return response;
      }
    }
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return failure("The member request could not be completed. Please try again.", 503);
  }
}
