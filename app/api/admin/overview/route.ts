import { NextResponse } from "next/server";
import { requireGymAdminResponse } from "@/lib/gym-admin-api";

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;

  const { data, error } = await admin.supabase.rpc("gym_admin_dashboard_stats");
  if (error || !data) {
    return NextResponse.json({ error: "Could not load dashboard data. Apply the gym management migration first." }, { status: 503 });
  }
  return NextResponse.json(data);
}
