import { NextResponse } from "next/server";
import { attendanceCorrectionSchema, attendanceSchema, getIndiaDate } from "@/lib/gym-management";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";
import { andOrFilters, attendanceCursorFilter, isAttendanceCursor, parseCursor, parsePageRequest, postgrestQuoted } from "@/lib/gym-pagination";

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

  const fromDate = from ?? date;
  const toDate = to ?? date;
  const page = parsePageRequest(url.searchParams);
  const cursor = parseCursor(url.searchParams, isAttendanceCursor);
  if (cursor === false) return invalidRequest();
  const search = url.searchParams.get("q")?.trim().slice(0, 120) ?? "";
  if (url.searchParams.get("export") === "1") {
    const snapshot = new Date().toISOString();
    const allAttendance: { id:string; member_id:string; attendance_date:string; checked_in_at:string }[] = [];
    let after: { attendanceDate:string; checkedInAt:string; id:string } | null = null;
    for (;;) {
      let exportQuery = admin.supabase.from("gym_attendance")
        .select("id,member_id,attendance_date,checked_in_at")
        .gte("attendance_date", fromDate).lte("attendance_date", toDate).lte("created_at", snapshot);
      if (after) {
        exportQuery = exportQuery.or(`attendance_date.gt.${after.attendanceDate},and(attendance_date.eq.${after.attendanceDate},checked_in_at.lt.${after.checkedInAt}),and(attendance_date.eq.${after.attendanceDate},checked_in_at.eq.${after.checkedInAt},id.lt.${after.id})`);
      }
      const { data, error } = await exportQuery.order("attendance_date", { ascending: true }).order("checked_in_at", { ascending: false }).order("id", { ascending: false }).limit(1000);
      if (error) return databaseError();
      allAttendance.push(...(data ?? []));
      if ((data?.length ?? 0) < 1000) break;
      const last = data?.at(-1);
      if (!last) break;
      after = { attendanceDate: last.attendance_date, checkedInAt: last.checked_in_at, id: last.id };
    }
    const memberIds = [...new Set(allAttendance.map((row) => row.member_id))];
    const byId = new Map<string, {member_code:string;full_name:string;phone_e164:string}>();
    for (let offset = 0; offset < memberIds.length; offset += 100) {
      const { data, error } = await admin.supabase.from("gym_members").select("id,member_code,full_name,phone_e164").in("id", memberIds.slice(offset, offset + 100));
      if (error) return databaseError();
      for (const member of data ?? []) byId.set(member.id, member);
    }
    return NextResponse.json({ attendance: allAttendance, members: Object.fromEntries(byId) });
  }

  const memberQuery = admin.supabase.from("gym_members")
    .select("id,member_code,full_name,phone_e164,membership_plan,status").eq("status", "active");
  const like = search.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
  const searchFilter = search ? ["full_name", "member_code", "phone_e164"].map((field) => `${field}.ilike.${postgrestQuoted(`%${like}%`)}`).join(",") : "";
  let filteredMembers = memberQuery;
  let totalMembersQuery = admin.supabase.from("gym_members").select("id", { count: "exact", head: true }).eq("status", "active");
  if (search) totalMembersQuery = totalMembersQuery.or(searchFilter);
  if (cursor && search) filteredMembers = filteredMembers.or(andOrFilters(searchFilter, attendanceCursorFilter(cursor)));
  else if (cursor) filteredMembers = filteredMembers.or(attendanceCursorFilter(cursor));
  else if (search) filteredMembers = filteredMembers.or(searchFilter);
  const [memberResult, dayCount, summaryResult, totalMembersResult] = await Promise.all([
    filteredMembers.order("full_name", { ascending: true }).order("id", { ascending: true }).limit(page.pageSize + 1),
    admin.supabase.from("gym_attendance").select("id", { count: "exact", head: true }).eq("attendance_date", date),
    admin.supabase.rpc("gym_admin_attendance_summary", { p_from: fromDate, p_to: toDate }),
    totalMembersQuery,
  ]);
  if (memberResult.error || dayCount.error || summaryResult.error || totalMembersResult.error) return databaseError();
  const pageMembers = (memberResult.data ?? []).slice(0, page.pageSize);
  const hasMore = (memberResult.data?.length ?? 0) > page.pageSize;
  const lastMember = pageMembers.at(-1);
  const memberIds = pageMembers.map((member) => member.id);
  const attendanceResult = memberIds.length
    ? await admin.supabase.from("gym_attendance").select("id,member_id,attendance_date,checked_in_at,recorded_by").eq("attendance_date", date).in("member_id", memberIds)
    : { data: [], error: null };
  if (attendanceResult.error) return databaseError();
  return NextResponse.json({
    attendance: attendanceResult.data ?? [], reportAttendance: [], members: pageMembers, date,
    attendanceTotal: dayCount.count ?? 0, reportTotal: summaryResult.data?.total ?? 0,
    dailyCounts: summaryResult.data?.dailyCounts ?? [], totalMembers: totalMembersResult.count ?? 0,
    page: page.page, pageSize: page.pageSize, hasMore,
    nextCursor: hasMore && lastMember ? { fullName: lastMember.full_name, id: lastMember.id } : null,
  });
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
