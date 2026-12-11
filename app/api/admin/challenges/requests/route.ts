import { NextResponse } from "next/server";
import { z } from "zod";
import { readAdminJsonBody } from "@/lib/gym-admin-body";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";
import { isMissingFunctionError, isMissingRelationError } from "@/lib/gym-schema-compat";

const unavailableMessage = "Challenge request review is temporarily unavailable while the approval setup is completed.";

const reviewSchema = z.object({
  id: z.string().uuid(),
  decision: z.enum(["approved", "rejected"]),
}).strict();

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;

  const { data, error } = await admin.supabase
    .from("gym_challenge_join_requests")
    .select("id,challenge_id,member_id,status,created_at,challenge:gym_challenges(name),member:gym_members(full_name,member_code)")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(200);
  if (error && isMissingRelationError(error, "gym_challenge_join_requests")) {
    return NextResponse.json({ requests: [], available: false, message: unavailableMessage }, { headers: { "Cache-Control": "no-store" } });
  }
  if (error) return databaseError();
  return NextResponse.json({ requests: data ?? [], available: true }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;

  const body = await readAdminJsonBody(request);
  if (!body.ok) return body.reason === "too-large"
    ? NextResponse.json({ error: "Request body is too large." }, { status: 413 })
    : invalidRequest();
  const parsed = reviewSchema.safeParse(body.value);
  if (!parsed.success) return invalidRequest();

  const { data, error } = await admin.supabase.rpc("review_gym_challenge_join_request", {
    p_request_id: parsed.data.id,
    p_decision: parsed.data.decision,
  });
  if (error && isMissingFunctionError(error, "review_gym_challenge_join_request")) {
    return NextResponse.json({ error: unavailableMessage, featureUnavailable: true }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (error?.code === "42501") return NextResponse.json({ error: "This account is not authorized to review challenge requests." }, { status: 403 });
  if (error?.code === "P0002") return NextResponse.json({ error: "The pending challenge request was not found." }, { status: 404 });
  if (error?.code === "23505") return NextResponse.json({ error: "The member already has a participation record for this challenge." }, { status: 409 });
  if (error) return databaseError();
  if (data !== parsed.data.decision) return databaseError();
  return NextResponse.json({ success: true, status: data }, { headers: { "Cache-Control": "no-store" } });
}
