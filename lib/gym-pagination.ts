export type PageRequest = { page: number; pageSize: number; from: number; to: number };

export type MemberCursor = { createdAt: string; id: string };
export type AttendanceCursor = { fullName: string; id: string };
export type FeeCursor = { createdAt: string; id: string };
export type PaymentCursor = { paidAt: string; id: string };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const dateTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export function parseCursor<T>(params: URLSearchParams, validate: (value: unknown) => value is T): T | null | false {
  const raw = params.get("cursor");
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return validate(value) ? value : false;
  } catch {
    return false;
  }
}

export const isMemberCursor = (value: unknown): value is MemberCursor => isRecord(value)
  && typeof value.createdAt === "string" && isDateTime(value.createdAt)
  && typeof value.id === "string" && uuidPattern.test(value.id);
export const isAttendanceCursor = (value: unknown): value is AttendanceCursor => isRecord(value)
  && typeof value.fullName === "string" && value.fullName.length <= 120
  && typeof value.id === "string" && uuidPattern.test(value.id);
export const isFeeCursor = (value: unknown): value is FeeCursor => isRecord(value)
  && typeof value.createdAt === "string" && isDateTime(value.createdAt)
  && typeof value.id === "string" && uuidPattern.test(value.id);
export const isPaymentCursor = (value: unknown): value is PaymentCursor => isRecord(value)
  && typeof value.paidAt === "string" && isDateTime(value.paidAt)
  && typeof value.id === "string" && uuidPattern.test(value.id);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDateTime(value: string): boolean {
  return dateTimePattern.test(value) && Number.isFinite(Date.parse(value));
}

export function postgrestQuoted(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

export function memberCursorFilter(cursor: MemberCursor): string {
  return `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`;
}

export function attendanceCursorFilter(cursor: AttendanceCursor): string {
  const name = postgrestQuoted(cursor.fullName);
  return `full_name.gt.${name},and(full_name.eq.${name},id.gt.${cursor.id})`;
}

export function andOrFilters(first: string, second: string): string {
  return `and(or(${first}),or(${second}))`;
}

export function moveCursorStack(stack: (string | null)[], targetPage: number, nextCursor: unknown): (string | null)[] {
  if (targetPage < 1 || targetPage > stack.length + 1) return stack;
  if (targetPage < stack.length) return stack.slice(0, targetPage);
  if (targetPage === stack.length + 1 && nextCursor && typeof nextCursor === "object") {
    return [...stack, JSON.stringify(nextCursor)];
  }
  return stack;
}

export function parsePageRequest(params: URLSearchParams, defaultPageSize = 50): PageRequest {
  const rawPage = Number(params.get("page"));
  const rawSize = Number(params.get("pageSize"));
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 100_000) : 1;
  const pageSize = Number.isSafeInteger(rawSize) && rawSize > 0 ? Math.min(rawSize, 100) : defaultPageSize;
  const from = (page - 1) * pageSize;
  return { page, pageSize, from, to: from + pageSize - 1 };
}

export function pageSummary(page: PageRequest, total: number) {
  return { page: page.page, pageSize: page.pageSize, total, hasMore: page.from + page.pageSize < total };
}
