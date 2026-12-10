import { NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/gym-feedback";
import { revokeGymMemberSession } from "@/lib/gym-member-session";
import { clearGymMemberSessionCookie, clearLegacySupabaseAuthCookies } from "@/lib/gym-member-session-cookie";
import { GYM_MEMBER_SESSION_COOKIE } from "@/lib/gym-member-session-auth";

function requestCookie(request: Request): string | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator >= 0 && part.slice(0, separator).trim() === GYM_MEMBER_SESSION_COOKIE) {
      return part.slice(separator + 1).trim() || null;
    }
  }
  return null;
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request, process.env.APP_URL)) {
    return NextResponse.json({ error: "Sign-out request could not be verified." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  const cookie = requestCookie(request);
  if (cookie) {
    try {
      await revokeGymMemberSession(cookie);
    } catch {
      return NextResponse.json({ error: "Sign-out is temporarily unavailable. Please try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
  }

  const response = NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  clearGymMemberSessionCookie(response);
  clearLegacySupabaseAuthCookies(response, request);
  return response;
}
