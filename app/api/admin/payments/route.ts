import { NextResponse } from "next/server";
import { paymentSchema } from "@/lib/gym-management";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const params = new URL(request.url).searchParams;
  let query = admin.supabase.from("gym_payments").select("id,fee_id,amount,payment_method,paid_on,paid_at,reference,recorded_by").order("paid_on", { ascending: false }).order("paid_at", { ascending: false }).limit(1000);
  const from = params.get("from");
  const to = params.get("to");
  if (from) query = query.gte("paid_on", from);
  if (to) query = query.lte("paid_on", to);
  const { data: payments, error } = await query;
  if (error) return databaseError();

  const feeIds = [...new Set((payments ?? []).map((payment) => payment.fee_id))];
  const { data: fees, error: feeError } = feeIds.length
    ? await admin.supabase.from("gym_fees").select("id,member_id,description").in("id", feeIds)
    : { data: [], error: null };
  if (feeError) return databaseError();
  const memberIds = [...new Set((fees ?? []).map((fee) => fee.member_id))];
  const { data: members, error: memberError } = memberIds.length
    ? await admin.supabase.from("gym_members").select("id,member_code,full_name,phone_e164").in("id", memberIds)
    : { data: [], error: null };
  if (memberError) return databaseError();
  const feeMap = new Map((fees ?? []).map((fee) => [fee.id, fee]));
  const memberMap = new Map((members ?? []).map((member) => [member.id, member]));
  return NextResponse.json({ payments: (payments ?? []).map((payment) => {
    const fee = feeMap.get(payment.fee_id);
    return { ...payment, fee: fee ? { ...fee, member: memberMap.get(fee.member_id) ?? null } : null };
  }) });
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
