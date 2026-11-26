import { NextResponse } from "next/server";
import { z } from "zod";
import { feeCorrectionSchema, feeSchema } from "@/lib/gym-management";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";
import { isFeeCursor, parseCursor, parsePageRequest } from "@/lib/gym-pagination";

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const params = new URL(request.url).searchParams;
  const page = parsePageRequest(params);
  const cursor = parseCursor(params, isFeeCursor);
  if (cursor === false) return invalidRequest();
  const search = params.get("q")?.trim().slice(0, 120) ?? "";
  const status = params.get("status") ?? "all";
  const createdFrom = params.get("from");
  const createdTo = params.get("to");
  if (!["all", "pending", "overdue", "paid"].includes(status)
      || (createdFrom && !feeSchema.shape.due_date.safeParse(createdFrom).success)
      || (createdTo && !feeSchema.shape.due_date.safeParse(createdTo).success)
      || (createdFrom && createdTo && createdFrom > createdTo)) return invalidRequest();
  const { data, error } = await admin.supabase.rpc("gym_admin_fee_page", {
    p_search: search, p_status: status, p_limit: page.pageSize,
    p_after_created_at: cursor?.createdAt ?? null, p_after_id: cursor?.id ?? null,
    p_created_from: createdFrom || null, p_created_to: createdTo || null,
  });
  if (error || !data) return databaseError();
  return NextResponse.json({ fees: data.items ?? [], page: page.page, pageSize: page.pageSize,
    total: data.total ?? 0, hasMore: data.hasMore ?? false, nextCursor: data.nextCursor ?? null, summary: data.summary });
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

export async function PATCH(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const parsed = feeCorrectionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidRequest();
  const { id, ...correction } = parsed.data;
  const { error } = await admin.supabase.rpc("correct_gym_fee", {
    p_fee_id: id, p_description: correction.description, p_amount: correction.amount,
    p_due_date: correction.due_date, p_reason: correction.reason,
  });
  if (error?.code === "42501") return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  if (error?.code === "22023") return NextResponse.json({ error: error.message }, { status: 400 });
  if (error) return databaseError();
  return NextResponse.json({ success: true });
}

export async function DELETE(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const body = await request.json().catch(() => null);
  if (!body || typeof body.id !== "string" || typeof body.reason !== "string") return invalidRequest();
  const id = z.string().uuid().safeParse(body.id);
  const reason = z.string().trim().min(3).max(500).safeParse(body.reason);
  if (!id.success || !reason.success) return invalidRequest();
  const { error } = await admin.supabase.rpc("void_gym_fee", { p_fee_id: id.data, p_reason: reason.data });
  if (error?.code === "42501") return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  if (error?.code === "22023") return NextResponse.json({ error: error.message }, { status: 400 });
  if (error) return databaseError();
  return NextResponse.json({ success: true });
}

export async function PUT(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const body = await request.json().catch(() => null);
  if (!body || typeof body.id !== "string" || typeof body.reason !== "string") return invalidRequest();
  const id = z.string().uuid().safeParse(body.id);
  const reason = z.string().trim().min(3).max(500).safeParse(body.reason);
  if (!id.success || !reason.success) return invalidRequest();
  const { error } = await admin.supabase.rpc("restore_gym_fee", { p_fee_id: id.data, p_reason: reason.data });
  if (error?.code === "42501") return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  if (error?.code === "22023") return NextResponse.json({ error: error.message }, { status: 400 });
  if (error) return databaseError();
  return NextResponse.json({ success: true });
}
