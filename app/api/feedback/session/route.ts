import { NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/gym-feedback";
import {
  createGymFeedbackSession,
  FEEDBACK_SESSION_COOKIE_NAME,
  FEEDBACK_SESSION_TTL_SECONDS,
  verifyGymFeedbackSession,
} from "@/lib/gym-feedback-session";

const NO_STORE_HEADERS = { "Cache-Control": "no-store", Pragma: "no-cache" };

function readFeedbackSessionCookie(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;

  const matchingCookies = cookieHeader.split(";").map((part) => part.trim())
    .filter((part) => part.startsWith(`${FEEDBACK_SESSION_COOKIE_NAME}=`));
  if (matchingCookies.length !== 1) return null;

  const value = matchingCookies[0].slice(FEEDBACK_SESSION_COOKIE_NAME.length + 1);
  return value.length > 0 ? value : null;
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request, process.env.APP_URL)) {
    return NextResponse.json({ error: "A valid site origin is required." }, { status: 403, headers: NO_STORE_HEADERS });
  }

  try {
    const existingCookie = readFeedbackSessionCookie(request);
    if (existingCookie && verifyGymFeedbackSession(existingCookie)) {
      return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
    }

    const cookieValue = createGymFeedbackSession();
    if (!cookieValue) {
      return NextResponse.json({ error: "Feedback sessions are temporarily unavailable." }, { status: 503, headers: NO_STORE_HEADERS });
    }

    const response = NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
    response.cookies.set(FEEDBACK_SESSION_COOKIE_NAME, cookieValue, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      path: "/api/feedback",
      maxAge: FEEDBACK_SESSION_TTL_SECONDS,
      priority: "high",
    });
    return response;
  } catch {
    return NextResponse.json({ error: "Feedback sessions are temporarily unavailable." }, { status: 503, headers: NO_STORE_HEADERS });
  }
}
