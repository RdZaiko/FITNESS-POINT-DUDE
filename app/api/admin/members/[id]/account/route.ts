import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";
import { memberAuthEmail } from "@/lib/member-login";
import { revokeAllGymMemberSessionsForAuthUser } from "@/lib/gym-member-session";

const accountSchema = z.object({ password: z.string().min(12).max(128) });
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const cleanupFailureMessage = "Member Auth cleanup failed after gym member linking failed.";

async function cleanupCreatedAuthUser(
  serviceClient: ReturnType<typeof createSupabaseAdminClient>,
  userId: string,
) {
  try {
    const { error } = await serviceClient.auth.admin.deleteUser(userId);
    if (error) console.error(cleanupFailureMessage);
  } catch {
    console.error(cleanupFailureMessage);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const { id } = await context.params;
  if (!uuidPattern.test(id)) return invalidRequest();
  const parsed = accountSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Use a temporary password with at least 12 characters." }, { status: 400 });

  const { data: member, error: memberError } = await admin.supabase
    .from("gym_members").select("id,phone_e164,status,auth_user_id").eq("id", id).maybeSingle();
  if (memberError) return databaseError();
  if (!member || member.status !== "active") return NextResponse.json({ error: "An active member is required." }, { status: 404 });
  if (member.auth_user_id) return NextResponse.json({ error: "This member already has a login account." }, { status: 409 });

  try {
    const serviceClient = createSupabaseAdminClient();
    const { data: created, error: createError } = await serviceClient.auth.admin.createUser({
      email: memberAuthEmail(member.id),
      email_confirm: true,
      password: parsed.data.password,
      user_metadata: { gym_member: true },
    });
    if (createError || !created.user) {
      return NextResponse.json({ error: "Could not create this member login. Check the member record and Supabase Auth setup." }, { status: 400 });
    }

    let linkError = false;
    let linkConfirmed = false;
    try {
      const { data: linkedMember, error } = await admin.supabase.from("gym_members")
        .update({ auth_user_id: created.user.id }).eq("id", member.id).is("auth_user_id", null)
        .select("id,auth_user_id").maybeSingle();
      linkError = Boolean(error);
      linkConfirmed = !error
        && linkedMember?.id === member.id
        && linkedMember?.auth_user_id === created.user.id;
    } catch {
      linkError = true;
    }

    if (!linkConfirmed) {
      await cleanupCreatedAuthUser(serviceClient, created.user.id);
      return linkError ? databaseError() : NextResponse.json({ error: "A login was created for this member at the same time. Refresh the member list and try again if needed." }, { status: 409 });
    }
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Member account setup is unavailable. A server-only Supabase admin key must be configured." }, { status: 503 });
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const { id } = await context.params;
  if (!uuidPattern.test(id)) return invalidRequest();
  const parsed = accountSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Use a temporary password with at least 12 characters." }, { status: 400 });
  const { data: member, error: memberError } = await admin.supabase
    .from("gym_members").select("id,auth_user_id").eq("id", id).maybeSingle();
  if (memberError) return databaseError();
  if (!member?.auth_user_id) return NextResponse.json({ error: "This member does not have a login account yet." }, { status: 404 });
  try {
    const { error } = await createSupabaseAdminClient().auth.admin.updateUserById(member.auth_user_id, {
      email: memberAuthEmail(member.id),
      email_confirm: true,
      password: parsed.data.password,
    });
    if (error) return NextResponse.json({ error: "Could not reset this member password." }, { status: 400 });
    try {
      await revokeAllGymMemberSessionsForAuthUser(member.auth_user_id);
    } catch {
      return NextResponse.json({
        error: "The password was updated, but existing member sessions could not be revoked. Retry the reset or contact support before confirming it.",
      }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Member account setup is unavailable. A server-only Supabase admin key must be configured." }, { status: 503 });
  }
}
