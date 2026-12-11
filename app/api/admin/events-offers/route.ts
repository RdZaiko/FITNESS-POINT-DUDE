import { NextResponse } from "next/server";
import { readAdminJsonBody } from "@/lib/gym-admin-body";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";
import { gymEventOfferCreateSchema, gymEventOfferStatuses } from "@/lib/gym-events-offers-admin";
import { loadAdminGymEventsOffers } from "@/lib/gym-events-offers";

const eventFields = "id,title,description,event_type,start_date,end_date,status,is_pinned,created_at";

export async function GET(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const status = new URL(request.url).searchParams.get("status") ?? "all";
  if (!gymEventOfferStatuses.includes(status as typeof gymEventOfferStatuses[number])) return invalidRequest();

  try {
    const events = await loadAdminGymEventsOffers(admin.supabase, status);
    return NextResponse.json({ events });
  } catch {
    return databaseError();
  }
}

export async function POST(request: Request) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const body = await readAdminJsonBody(request);
  if (!body.ok) return body.reason === "too-large" ? NextResponse.json({ error: "Request body is too large." }, { status: 413 }) : invalidRequest();
  const parsed = gymEventOfferCreateSchema.safeParse(body.value);
  if (!parsed.success) return invalidRequest();

  const { data, error } = await admin.supabase.from("gym_events_offers")
    .insert({ ...parsed.data, status: "draft", is_pinned: false, created_by: admin.user.id, updated_by: admin.user.id })
    .select(eventFields).single();
  if (error) return databaseError();
  return NextResponse.json({ event: data }, { status: 201 });
}
