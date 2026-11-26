import { NextResponse } from "next/server";
import { memberSchema } from "@/lib/gym-management";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  let body: unknown;
  try { body = await request.json(); } catch { return invalidRequest(); }
  const parsed = memberSchema.safeParse(body);
  if (!parsed.success) return invalidRequest();
  const { id } = await context.params;
  const { data, error } = await admin.supabase
    .from("gym_members")
    .update(parsed.data)
    .eq("id", id)
    .neq("status", "archived")
    .select("id,member_code,full_name,phone_e164,email,birth_date,joined_on,membership_plan,membership_start,membership_end,status,notes,created_at,updated_at")
    .maybeSingle();
  if (error) return databaseError();
  if (!data) return NextResponse.json({ error: "Member not found." }, { status: 404 });
  return NextResponse.json({ member: data });
}

export async function DELETE(request: Request, context: Context) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const { id } = await context.params;
  const { data, error } = await admin.supabase
    .from("gym_members")
    .update({ status: "archived" })
    .eq("id", id)
    .neq("status", "archived")
    .select("id")
    .maybeSingle();
  if (error) return databaseError();
  if (!data) return NextResponse.json({ error: "Member not found." }, { status: 404 });
  return NextResponse.json({ success: true });
}
