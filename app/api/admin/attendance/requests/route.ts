import { NextResponse } from "next/server";
import { z } from "zod";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";

const reviewSchema = z.object({ id: z.string().uuid(), decision: z.enum(["approved", "rejected"]), note: z.string().max(500).default("") });

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const { data, error } = await admin.supabase.from("gym_attendance_verification_requests")
    .select("id,member_id,attendance_date,location_accuracy_m,camera_permission_granted,created_at,member:gym_members(member_code,full_name,phone_e164)")
    .eq("status", "pending_review").order("created_at", { ascending: true }).limit(100);
  if (error) return databaseError();
  return NextResponse.json({ requests: data ?? [] });
}

export async function PATCH(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const parsed = reviewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidRequest();
  const { error } = await admin.supabase.rpc("review_gym_attendance_request", {
    p_request_id: parsed.data.id, p_decision: parsed.data.decision, p_note: parsed.data.note,
  });
  if (error?.code === "42501") return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  if (error?.code === "23505") return NextResponse.json({ error: "Attendance already exists for this member and date." }, { status: 409 });
  if (error?.code === "P0002") return NextResponse.json({ error: "This request is no longer pending." }, { status: 404 });
  if (error) return databaseError();
  return NextResponse.json({ success: true });
}
