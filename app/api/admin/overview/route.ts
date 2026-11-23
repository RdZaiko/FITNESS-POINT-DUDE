import { NextResponse } from "next/server";
import { getIndiaDate } from "@/lib/gym-management";
import { requireGymAdminResponse } from "@/lib/gym-admin-api";

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;

  const today = getIndiaDate();
  const [members, activeMembers, archivedMembers, attendance, fees, payments] = await Promise.all([
    admin.supabase.from("gym_members").select("id", { count: "exact", head: true }),
    admin.supabase.from("gym_members").select("id", { count: "exact", head: true }).eq("status", "active"),
    admin.supabase.from("gym_members").select("id", { count: "exact", head: true }).eq("status", "archived"),
    admin.supabase.from("gym_attendance").select("id", { count: "exact", head: true }).eq("attendance_date", today),
    admin.supabase.from("gym_fee_balances").select("amount,balance,status"),
    admin.supabase.from("gym_payments").select("amount").eq("paid_on", today),
  ]);
  if (members.error || activeMembers.error || archivedMembers.error || attendance.error || fees.error || payments.error) {
    return NextResponse.json({ error: "Could not load dashboard data. Apply the gym management migration first." }, { status: 503 });
  }

  const feeRows = fees.data ?? [];
  return NextResponse.json({
    members: members.count ?? 0,
    activeMembers: activeMembers.count ?? 0,
    archivedMembers: archivedMembers.count ?? 0,
    attendanceToday: attendance.count ?? 0,
    pendingFees: feeRows.filter((fee) => fee.status === "pending").length,
    overdueFees: feeRows.filter((fee) => fee.status === "overdue").length,
    outstanding: feeRows.reduce((sum, fee) => sum + Number(fee.balance), 0),
    paidFees: feeRows.filter((fee) => fee.status === "paid").length,
    collectedToday: (payments.data ?? []).reduce((sum, payment) => sum + Number(payment.amount), 0),
    today,
  });
}
