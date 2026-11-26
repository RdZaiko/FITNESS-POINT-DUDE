import { NextResponse } from "next/server";
import { challengeSchema } from "@/lib/gym-management";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const { data, error } = await admin.supabase.from("gym_challenges")
    .select("id,name,description,starts_on,ends_on,rules,rewards,status,created_at,participants:gym_challenge_participants(id)")
    .order("starts_on", { ascending: false }).limit(100);
  if (error) return databaseError();
  return NextResponse.json({ challenges: data ?? [] });
}

export async function POST(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const parsed = challengeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidRequest();
  const { data, error } = await admin.supabase.from("gym_challenges")
    .insert({ ...parsed.data, created_by: admin.user.id })
    .select("id,name,description,starts_on,ends_on,rules,rewards,status,created_at").single();
  if (error) return databaseError();
  return NextResponse.json({ challenge: data }, { status: 201 });
}
