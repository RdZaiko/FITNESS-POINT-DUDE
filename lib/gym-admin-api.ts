import { NextResponse } from "next/server";
import { getGymAdmin } from "@/lib/gym-admin";
import { apiRateLimitResponse } from "@/lib/gym-rate-limit";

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

    // The limit is stored atomically in Postgres so it is shared across Hostinger
    // instances and restarts. Login itself is handled by Supabase Auth and its
    // project-level throttles; this protects every authenticated management API.
    const operation = request && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? "write" : "read";
    const { data: limitRows, error: limitError } = await admin.supabase.rpc("consume_gym_api_limit", { p_operation: operation });
    if (limitError) {
      return { admin: null, response: NextResponse.json({ error: "Gym API protection is not configured. Apply the latest gym management migration." }, { status: 503 }) };
    }
    const limit = Array.isArray(limitRows) ? limitRows[0] : limitRows;
    if (!limit?.allowed) {
      return { admin: null, response: apiRateLimitResponse(Number(limit?.retry_after) || 60) };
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
