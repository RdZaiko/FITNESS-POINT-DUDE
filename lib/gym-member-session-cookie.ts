import "server-only";

import type { NextResponse } from "next/server";
import { GYM_MEMBER_SESSION_COOKIE } from "@/lib/gym-member-session-auth";

export function setGymMemberSessionCookie(response: NextResponse, cookie: string, expiresAt: string) {
  const expires = new Date(expiresAt);
  const maxAge = Math.floor((expires.getTime() - Date.now()) / 1000);
  if (!Number.isFinite(expires.getTime()) || maxAge <= 0) throw new Error("Invalid member session expiry.");
  response.cookies.set(GYM_MEMBER_SESSION_COOKIE, cookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires,
    maxAge,
    priority: "high",
  });
  return response;
}

export function clearGymMemberSessionCookie(response: NextResponse) {
  response.cookies.set(GYM_MEMBER_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(0),
    maxAge: 0,
  });
  return response;
}

export function clearLegacySupabaseAuthCookies(response: NextResponse, request: Request) {
  const cookieHeader = request.headers.get("cookie") ?? "";
  for (const part of cookieHeader.split(";")) {
    const name = part.slice(0, part.indexOf("=")).trim();
    if (/^sb-.+-auth-token(?:\.\d+)?$/i.test(name)) {
      response.cookies.set(name, "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        expires: new Date(0),
        maxAge: 0,
      });
    }
  }
  return response;
}
