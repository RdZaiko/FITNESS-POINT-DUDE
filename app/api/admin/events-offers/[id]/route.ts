import { NextResponse } from "next/server";
import { readAdminJsonBody } from "@/lib/gym-admin-body";
import { databaseError, invalidRequest, requireGymAdminResponse } from "@/lib/gym-admin-api";
import {
  buildGymEventOfferChanges,
  gymEventOfferDeleteSchema,
  gymEventOfferMutationSchema,
} from "@/lib/gym-events-offers-admin";

const eventFields = "id,title,description,image_url,event_type,start_date,end_date,status,is_pinned,created_at";
type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const { id: routeId } = await context.params;
  const body = await readAdminJsonBody(request);
  if (!body.ok) return body.reason === "too-large" ? NextResponse.json({ error: "Request body is too large." }, { status: 413 }) : invalidRequest();
  const parsed = gymEventOfferMutationSchema.safeParse(body.value);
  if (!parsed.success || parsed.data.id !== routeId) return invalidRequest();

  const { data: current, error: readError } = await admin.supabase.from("gym_events_offers")
    .select("id,status,is_pinned,start_date,end_date").eq("id", routeId).maybeSingle();
  if (readError) return databaseError();
  if (!current) return NextResponse.json({ error: "Event or offer not found." }, { status: 404 });

  const transition = buildGymEventOfferChanges(parsed.data, current, admin.user.id, new Date().toISOString());
  if (!transition.ok) return NextResponse.json({ error: transition.message }, { status: 409 });
  const { data, error } = await admin.supabase.from("gym_events_offers")
    .update(transition.changes).eq("id", routeId).select(eventFields).maybeSingle();
  if (error) return databaseError();
  if (!data) return NextResponse.json({ error: "Event or offer could not be updated." }, { status: 404 });
  return NextResponse.json({ event: data });
}

export async function DELETE(request: Request, context: RouteContext) {
  const { admin, response } = await requireGymAdminResponse(request);
  if (response || !admin) return response;
  const { id: routeId } = await context.params;
  const body = await readAdminJsonBody(request);
  if (!body.ok) return body.reason === "too-large" ? NextResponse.json({ error: "Request body is too large." }, { status: 413 }) : invalidRequest();
  const parsed = gymEventOfferDeleteSchema.safeParse(body.value);
  if (!parsed.success || parsed.data.id !== routeId) return invalidRequest();

  const { data, error } = await admin.supabase.from("gym_events_offers").delete()
    .eq("id", routeId).select("id").maybeSingle();
  if (error) return databaseError();
  if (!data) return NextResponse.json({ error: "Event or offer not found." }, { status: 404 });
  return NextResponse.json({ success: true });
}