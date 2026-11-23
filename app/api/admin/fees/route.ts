import { NextResponse } from "next/server";
import { feeSchema } from "@/lib/gym-management";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const { data: fees, error } = await admin.supabase.from("gym_fee_balances").select("id,member_id,description,amount,due_date,amount_paid,balance,status,created_at").order("due_date");
  if (error) return databaseError();
  const memberIds = [...new Set((fees ?? []).map((fee) => fee.member_id))];
  const { data: members, error: memberError } = memberIds.length
    ? await admin.supabase.from("gym_members").select("id,member_code,full_name,phone_e164,status").in("id", memberIds)
    : { data: [], error: null };
  if (memberError) return databaseError();
  const byId = new Map((members ?? []).map((member) => [member.id, member]));
  return NextResponse.json({ fees: (fees ?? []).map((fee) => ({ ...fee, member: byId.get(fee.member_id) ?? null })) });
}

export async function POST(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  let body: unknown;
  try { body = await request.json(); } catch { return invalidRequest(); }
  const parsed = feeSchema.safeParse(body);
  if (!parsed.success) return invalidRequest();
  const { data: member } = await admin.supabase.from("gym_members").select("id,status").eq("id", parsed.data.member_id).maybeSingle();
  if (!member || member.status === "archived") return NextResponse.json({ error: "Active member not found." }, { status: 404 });

  const { data, error } = await admin.supabase.from("gym_fees")
    .insert({ ...parsed.data, created_by: admin.user.id })
    .select("id,member_id,description,amount,due_date,created_at")
    .single();
  if (error) return databaseError();
  return NextResponse.json({ fee: data }, { status: 201 });
}
