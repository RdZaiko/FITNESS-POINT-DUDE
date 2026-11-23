import { NextResponse } from "next/server";
import { createMemberCode, memberSchema } from "@/lib/gym-management";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;

  const q = new URL(request.url).searchParams.get("q")?.trim().toLocaleLowerCase() ?? "";
  const { data, error } = await admin.supabase
    .from("gym_members")
    .select("id,member_code,full_name,phone_e164,email,joined_on,membership_plan,membership_start,membership_end,status,notes,created_at,updated_at")
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) return databaseError();

  const members = (data ?? []).filter((member) =>
    [member.member_code, member.full_name, member.phone_e164, member.email ?? "", member.membership_plan]
      .some((value) => value.toLocaleLowerCase().includes(q)),
  );
  return NextResponse.json({ members });
}

export async function POST(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;

  let body: unknown;
  try { body = await request.json(); } catch { return invalidRequest(); }
  const parsed = memberSchema.safeParse(body);
  if (!parsed.success) return invalidRequest();

  const { data, error } = await admin.supabase
    .from("gym_members")
    .insert({ ...parsed.data, member_code: createMemberCode() })
    .select("id,member_code,full_name,phone_e164,email,joined_on,membership_plan,membership_start,membership_end,status,notes,created_at,updated_at")
    .single();
  if (error) return databaseError();
  return NextResponse.json({ member: data }, { status: 201 });
}
