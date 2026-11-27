import { NextResponse } from "next/server";
import { readAdminJsonBody } from "@/lib/gym-admin-body";
import { buildGymFeedbackEditChanges, gymFeedbackAdminMutationSchema } from "@/lib/gym-feedback-admin";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";
import { andOrFilters, isFeeCursor, parseCursor, parsePageRequest, postgrestQuoted } from "@/lib/gym-pagination";

const feedbackFields = "id,name,message,rating,public_consent,status,is_pinned,created_at,updated_at,moderated_by,moderated_at,moderation_note,updated_by,is_published,published_at,published_by";
const statuses = ["all", "pending", "approved", "rejected", "hidden"] as const;

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function nextIndiaDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

function escapeSearch(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function feedbackCursorFilter(cursor: { createdAt: string; id: string }): string {
  return `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`;
}

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const params = new URL(request.url).searchParams;
  const search = (params.get("q") ?? "").trim().slice(0, 120);
  const status = params.get("status") ?? "all";
  const rating = params.get("rating") ?? "all";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const page = parsePageRequest(params, 25);
  const cursor = parseCursor(params, isFeeCursor);
  if (cursor === false || !statuses.includes(status as typeof statuses[number])
      || !(rating === "all" || /^[1-5]$/.test(rating))
      || (from && !isIsoDate(from)) || (to && !isIsoDate(to))
      || (from && to && from > to)) return invalidRequest();

  let query = admin.supabase.from("gym_feedback_admin").select(feedbackFields);
  let countQuery = admin.supabase.from("gym_feedback_admin").select("id", { count: "exact", head: true });
  if (status !== "all") { query = query.eq("status", status); countQuery = countQuery.eq("status", status); }
  if (rating !== "all") { query = query.eq("rating", Number(rating)); countQuery = countQuery.eq("rating", Number(rating)); }
  if (from) { query = query.gte("created_at", `${from}T00:00:00+05:30`); countQuery = countQuery.gte("created_at", `${from}T00:00:00+05:30`); }
  if (to) { query = query.lt("created_at", `${nextIndiaDate(to)}T00:00:00+05:30`); countQuery = countQuery.lt("created_at", `${nextIndiaDate(to)}T00:00:00+05:30`); }

  const searchFilter = search
    ? ["name", "message"].map((field) => `${field}.ilike.${postgrestQuoted(`%${escapeSearch(search)}%`)}`).join(",")
    : "";
  const cursorFilter = cursor ? feedbackCursorFilter(cursor) : "";
  if (searchFilter) countQuery = countQuery.or(searchFilter);
  if (searchFilter && cursorFilter) query = query.or(andOrFilters(searchFilter, cursorFilter));
  else if (searchFilter) query = query.or(searchFilter);
  else if (cursorFilter) query = query.or(cursorFilter);

  const [pageResult, countResult] = await Promise.all([
    query.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(page.pageSize + 1),
    countQuery,
  ]);
  if (pageResult.error || countResult.error) return databaseError();
  const rows = pageResult.data ?? [];
  const hasMore = rows.length > page.pageSize;
  const feedback = rows.slice(0, page.pageSize);
  const last = feedback.at(-1);
  return NextResponse.json({ feedback, page: page.page, pageSize: page.pageSize, total: countResult.count ?? 0, hasMore,
    nextCursor: hasMore && last ? { createdAt: last.created_at, id: last.id } : null });
}

export async function PATCH(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const body = await readAdminJsonBody(request);
  if (!body.ok) return body.reason === "too-large" ? NextResponse.json({ error: "Request body is too large." }, { status: 413 }) : invalidRequest();
  const parsed = gymFeedbackAdminMutationSchema.safeParse(body.value);
  if (!parsed.success) return invalidRequest();
  const input = parsed.data;
  const { data: current, error: readError } = await admin.supabase.from("gym_feedback_admin")
    .select("id,status,public_consent,is_pinned,is_published").eq("id", input.id).maybeSingle();
  if (readError) return databaseError();
  if (!current) return NextResponse.json({ error: "Feedback not found." }, { status: 404 });

  const now = new Date().toISOString();
  let changes: Record<string, unknown>;
  switch (input.action) {
    case "approve":
      changes = { status: "approved", is_published: false, published_at: null, published_by: null, is_pinned: false, moderated_by: admin.user.id, moderated_at: now };
      break;
    case "reject":
      changes = { status: "rejected", is_published: false, published_at: null, published_by: null, is_pinned: false, moderated_by: admin.user.id, moderated_at: now };
      break;
    case "publish":
      if (current.status !== "approved" || !current.public_consent) return NextResponse.json({ error: "Only approved feedback with public-display consent can be published." }, { status: 409 });
      changes = { is_published: true, published_at: now, published_by: admin.user.id, moderated_by: admin.user.id, moderated_at: now };
      break;
    case "hide":
      changes = { status: "hidden", is_published: false, published_at: null, published_by: null, is_pinned: false, moderated_by: admin.user.id, moderated_at: now };
      break;
    case "pin":
      if (current.status !== "approved" || !current.public_consent || !current.is_published) return NextResponse.json({ error: "Only published, approved feedback with consent can be pinned." }, { status: 409 });
      changes = { is_pinned: true, moderated_by: admin.user.id, moderated_at: now };
      break;
    case "unpin":
      changes = { is_pinned: false, moderated_by: admin.user.id, moderated_at: now };
      break;
    case "edit":
      changes = buildGymFeedbackEditChanges(input);
      if (!input.publicConsent) Object.assign(changes, { is_published: false, published_at: null, published_by: null, is_pinned: false });
      break;
  }

  const { data, error } = await admin.supabase.from("gym_feedback").update(changes).eq("id", input.id).select("id").maybeSingle();
  if (error) return databaseError();
  if (!data) return NextResponse.json({ error: "Feedback could not be updated." }, { status: 404 });
  return NextResponse.json({ success: true });
}

export async function DELETE(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const parsedBody = await readAdminJsonBody(request);
  if (!parsedBody.ok) return parsedBody.reason === "too-large" ? NextResponse.json({ error: "Request body is too large." }, { status: 413 }) : invalidRequest();
  const body = parsedBody.value;
  if (typeof body !== "object" || body === null || !("id" in body) || typeof body.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.id)) return invalidRequest();
  const { data, error } = await admin.supabase.from("gym_feedback").delete().eq("id", body.id).select("id").maybeSingle();
  if (error) return databaseError();
  if (!data) return NextResponse.json({ error: "Feedback not found." }, { status: 404 });
  return NextResponse.json({ success: true });
}