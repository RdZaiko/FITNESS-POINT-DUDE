import { NextResponse } from "next/server";
import { createMemberCode, memberSchema } from "@/lib/gym-management";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";
import { andOrFilters, isMemberCursor, memberCursorFilter, parseCursor, parsePageRequest } from "@/lib/gym-pagination";

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;

  const params = new URL(request.url).searchParams;
  const q = params.get("q")?.trim().slice(0, 120) ?? "";
  const status = params.get("status") ?? "current";
  const page = parsePageRequest(params);
  const cursor = parseCursor(params, isMemberCursor);
  if (cursor === false) return invalidRequest();
  const searchFilter = q
    ? ["member_code", "full_name", "phone_e164", "email", "membership_plan"].map((field) => `${field}.ilike."%${q.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_").replaceAll('"', '\\"')}%"`).join(",")
    : "";
  let query = admin.supabase.from("gym_members")
    .select("id,member_code,full_name,phone_e164,email,birth_date,joined_on,membership_plan,membership_start,membership_end,status,notes,created_at,updated_at,auth_user_id");
  if (["active", "inactive", "archived"].includes(status)) query = query.eq("status", status);
  else if (status === "current") query = query.neq("status", "archived");
  let countQuery = admin.supabase.from("gym_members").select("id", { count: "exact", head: true });
  if (["active", "inactive", "archived"].includes(status)) countQuery = countQuery.eq("status", status);
  else if (status === "current") countQuery = countQuery.neq("status", "archived");
  if (q) {
    countQuery = countQuery.or(searchFilter);
  }
  if (cursor && q) query = query.or(andOrFilters(searchFilter, memberCursorFilter(cursor)));
  else if (cursor) query = query.or(memberCursorFilter(cursor));
  else if (q) query = query.or(searchFilter);
  const [pageResult, countResult] = await Promise.all([
    query.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(page.pageSize + 1),
    countQuery,
  ]);
  if (pageResult.error || countResult.error) return databaseError();
  const rows = pageResult.data ?? [];
  const hasMore = rows.length > page.pageSize;
  const members = rows.slice(0, page.pageSize);
  const total = countResult.count ?? 0;
  const lastMember = members.at(-1);
  return NextResponse.json({ members: members.map(({ auth_user_id, ...member }) => ({ ...member, has_login: Boolean(auth_user_id) })), page: page.page, pageSize: page.pageSize, total, hasMore,
    nextCursor: hasMore && lastMember ? { createdAt: lastMember.created_at, id: lastMember.id } : null });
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
    .select("id,member_code,full_name,phone_e164,email,birth_date,joined_on,membership_plan,membership_start,membership_end,status,notes,created_at,updated_at")
    .single();
  if (error) return databaseError();
  return NextResponse.json({ member: data }, { status: 201 });
}
