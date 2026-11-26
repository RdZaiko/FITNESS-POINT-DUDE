import { NextResponse } from "next/server";
import { z } from "zod";
import { challengeSchema } from "@/lib/gym-management";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const id = z.string().uuid().safeParse((await context.params).id);
  const parsed = challengeSchema.safeParse(await request.json().catch(() => null));
  if (!id.success || !parsed.success) return invalidRequest();
  const { data, error } = await admin.supabase.from("gym_challenges").update(parsed.data).eq("id", id.data)
    .select("id,name,description,starts_on,ends_on,rules,rewards,status,created_at").maybeSingle();
  if (error) return databaseError();
  if (!data) return NextResponse.json({ error: "Challenge not found." }, { status: 404 });
  return NextResponse.json({ challenge: data });
}

export async function DELETE(request: Request, context: Context) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const id = z.string().uuid().safeParse((await context.params).id);
  if (!id.success) return invalidRequest();
  const { data, error } = await admin.supabase.from("gym_challenges").update({ status: "closed" }).eq("id", id.data).select("id").maybeSingle();
  if (error) return databaseError();
  if (!data) return NextResponse.json({ error: "Challenge not found." }, { status: 404 });
  return NextResponse.json({ success: true, closed: true });
}
