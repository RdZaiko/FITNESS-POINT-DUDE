import { NextResponse } from "next/server";
import { z } from "zod";
import { paymentCorrectionSchema, paymentSchema } from "@/lib/gym-management";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";
import { isPaymentCursor, parseCursor, parsePageRequest } from "@/lib/gym-pagination";

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const params = new URL(request.url).searchParams;
  const page = parsePageRequest(params);
  const cursor = parseCursor(params, isPaymentCursor);
  if (cursor === false) return invalidRequest();
  const from = params.get("from");
  const to = params.get("to");
  if (from && !paymentSchema.shape.paid_on.safeParse(from).success) return invalidRequest();
  if (to && !paymentSchema.shape.paid_on.safeParse(to).success) return invalidRequest();
  if (from && to && from > to) return invalidRequest();
  const search = params.get("q")?.trim().slice(0, 120) ?? "";
  const { data, error } = await admin.supabase.rpc("gym_admin_payment_page", {
    p_search: search, p_from: from || null, p_to: to || null,
    p_limit: page.pageSize, p_after_paid_at: cursor?.paidAt ?? null,
    p_after_id: cursor?.id ?? null,
  });
  if (error || !data) return databaseError();
  return NextResponse.json({ payments: data.items ?? [], page: page.page, pageSize: page.pageSize,
    total: data.total ?? 0, hasMore: data.hasMore ?? false, nextCursor: data.nextCursor ?? null });
}

export async function POST(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  let body: unknown;
  try { body = await request.json(); } catch { return invalidRequest(); }
  const parsed = paymentSchema.safeParse(body);
  if (!parsed.success) {
    const futurePaymentDate = parsed.error.issues.some((issue) =>
      issue.path[0] === "paid_on" && issue.message === "Payment date cannot be in the future."
    );
    if (futurePaymentDate) {
      return NextResponse.json({ error: "Payment date cannot be in the future." }, { status: 400 });
    }
    return invalidRequest();
  }
  const { data, error } = await admin.supabase.rpc("record_gym_payment", {
    p_fee_id: parsed.data.fee_id,
    p_amount: parsed.data.amount,
    p_payment_method: parsed.data.payment_method,
    p_reference: parsed.data.reference,
    p_paid_on: parsed.data.paid_on,
  });
  if (error?.code === "22023") {
    if (error.message?.includes("Payment date cannot be in the future")) {
      return NextResponse.json({ error: "Payment date cannot be in the future." }, { status: 400 });
    }
    return NextResponse.json({ error: "The payment amount exceeds the remaining fee balance or is invalid." }, { status: 400 });
  }
  if (error?.code === "42501") return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  if (error) return databaseError();
  return NextResponse.json({ payment_id: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const parsed = paymentCorrectionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const future = parsed.error.issues.some(issue => issue.path[0] === "paid_on" && issue.message === "Payment date cannot be in the future.");
    return NextResponse.json({ error: future ? "Payment date cannot be in the future." : "Please check the correction details and reason." }, { status: 400 });
  }
  const { id, ...correction } = parsed.data;
  const { error } = await admin.supabase.rpc("correct_gym_payment", {
    p_payment_id: id, p_amount: correction.amount, p_payment_method: correction.payment_method,
    p_reference: correction.reference, p_paid_on: correction.paid_on, p_reason: correction.reason,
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
  const { error } = await admin.supabase.rpc("void_gym_payment", { p_payment_id: id.data, p_reason: reason.data });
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
  const { error } = await admin.supabase.rpc("restore_gym_payment", { p_payment_id: id.data, p_reason: reason.data });
  if (error?.code === "42501") return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  if (error?.code === "22023") return NextResponse.json({ error: error.message }, { status: 400 });
  if (error) return databaseError();
  return NextResponse.json({ success: true });
}
