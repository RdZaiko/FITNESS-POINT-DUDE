import { NextResponse } from "next/server";

export function apiRateLimitResponse(retryAfter: number) {
  const seconds = Math.max(1, Math.min(60, Math.ceil(retryAfter) || 60));
  return NextResponse.json(
    { error: "Too many requests. Please wait briefly and try again." },
    { status: 429, headers: { "Retry-After": String(seconds) } },
  );
}
