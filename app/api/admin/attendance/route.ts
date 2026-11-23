import { NextResponse } from "next/server";
import { attendanceCorrectionSchema, attendanceSchema, getIndiaDate } from "@/lib/gym-management";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const url = new URL(request.url);
  const date = url.searchParams.get("date") || getIndiaDate();
  const parsedDate = attendanceSchema.shape.attendance_date.safeParse(date);
  if (!parsedDate.success) return invalidRequest();
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (!!from !== !!to) return invalidRequest();
  const parsedFrom = from ? attendanceSchema.shape.attendance_date.safeParse(from) : null;
  const parsedTo = to ? attendanceSchema.shape.attendance_date.safeParse(to) : null;
  if (from && (!parsedFrom?.success || !parsedTo?.success || from > to! || Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) > 366 * 86400000)) {
    return invalidRequest();
  }

  const selectedDayQuery = admin.supabase.from("gym_attendance").select("id,member_id,attendance_date,checked_in_at,recorded_by").eq("attendance_date", date).order("checked_in_at", { ascending: false }),
    reportQuery = from
      ? admin.supabase.from("gym_attendance").select("id,member_id,attendance_date,checked_in_at,recorded_by").gte("attendance_date", from).lte("attendance_date", to!).order("attendance_date").order("checked_in_at", { ascending: false }).limit(5000)
      : selectedDayQuery;
  const [attendanceResult, reportResult, memberResult] = await Promise.all([
    selectedDayQuery,
    reportQuery,
    admin.supabase.from("gym_members").select("id,member_code,full_name,phone_e164,membership_plan,status").order("full_name"),
  ]);
  if (attendanceResult.error || reportResult.error || memberResult.error) return databaseError();
  return NextResponse.json({ attendance: attendanceResult.data ?? [], reportAttendance: reportResult.data ?? [], members: memberResult.data ?? [], date });
}

export async function POST(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  let body: unknown;
  try { body = await request.json(); } catch { return invalidRequest(); }
  const parsed = attendanceSchema.safeParse(body);
  if (!parsed.success) return invalidRequest();
  if (parsed.data.attendance_date > getIndiaDate()) {
    return NextResponse.json({ error: "Attendance cannot be recorded for a future date." }, { status: 400 });
  }

  const { data: member } = await admin.supabase.from("gym_members").select("id,status").eq("id", parsed.data.member_id).maybeSingle();
  if (!member || member.status === "archived") return NextResponse.json({ error: "Active member not found." }, { status: 404 });

  const { data, error } = await admin.supabase
    .from("gym_attendance")
    .insert({ ...parsed.data, recorded_by: admin.user.id })
    .select("id,member_id,attendance_date,checked_in_at")
    .single();
  if (error?.code === "23505") return NextResponse.json({ error: "Attendance is already marked for this member and date." }, { status: 409 });
  if (error) return databaseError();
  return NextResponse.json({ attendance: data }, { status: 201 });
}

export async function DELETE(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const parsed = attendanceCorrectionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidRequest();
  const { data, error } = await admin.supabase.from("gym_attendance").delete().eq("id", parsed.data.id).select("id").maybeSingle();
  if (error) return databaseError();
  if (!data) return NextResponse.json({ error: "Attendance record not found." }, { status: 404 });
  return NextResponse.json({ success: true });
}
