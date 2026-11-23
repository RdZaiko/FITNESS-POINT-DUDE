import { NextResponse } from "next/server";
import { getGymAdmin } from "@/lib/gym-admin";

export async function requireGymAdminResponse(request?: Request) {
  if (request && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
    const origin = request.headers.get("origin");
    let originMatches = false;
    try {
      const incoming = origin ? new URL(origin) : null;
      const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
      const expectedHost = (forwardedHost || request.headers.get("host") || new URL(request.url).host).toLowerCase();
      const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
      const expectedProtocol = forwardedProtocol ? `${forwardedProtocol.replace(/:$/, "")}:` : new URL(request.url).protocol;
      originMatches = !!incoming && incoming.host.toLowerCase() === expectedHost && incoming.protocol === expectedProtocol;
    } catch {
      originMatches = false;
    }
    if (!originMatches) {
      return { admin: null, response: NextResponse.json({ error: "Request origin could not be verified." }, { status: 403 }) };
    }
  }
  try {
    const admin = await getGymAdmin();
    if (!admin) {
      return { admin: null, response: NextResponse.json({ error: "Please sign in with an authorized gym administrator account." }, { status: 401 }) };
    }
    return { admin, response: null };
  } catch {
    return { admin: null, response: NextResponse.json({ error: "Gym management is not configured. Complete the Supabase setup first." }, { status: 503 }) };
  }
}

export function invalidRequest() {
  return NextResponse.json({ error: "Please check the information and try again." }, { status: 400 });
}

export function databaseError() {
  return NextResponse.json({ error: "The request could not be completed. Check the Supabase migration and try again." }, { status: 500 });
}
