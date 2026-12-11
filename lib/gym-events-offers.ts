import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingRelationError } from "@/lib/gym-schema-compat";

export type PublicGymEventOffer = {
  id: string;
  title: string;
  description: string;
  event_type: "event" | "offer";
  start_date: string;
  end_date: string;
  is_pinned: boolean;
  created_at: string;
};

const publicColumns = "id,title,description,event_type,start_date,end_date,is_pinned,created_at";
const adminColumns = "id,title,description,event_type,start_date,end_date,status,is_pinned,created_at";

async function readPublicView(client: Pick<SupabaseClient, "from">, view: string) {
  return client
    .from(view)
    .select(publicColumns)
    .order("is_pinned", { ascending: false })
    .order("start_date", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(50);
}

/** Reads only the database-enforced public view; never query the management table here. */
export async function loadPublicGymEventsOffers(
  client: Pick<SupabaseClient, "from">,
): Promise<PublicGymEventOffer[]> {
  const preferred = await readPublicView(client, "gym_events_offers_public_text");
  const result = preferred.error && isMissingRelationError(preferred.error, "gym_events_offers_public_text")
    ? await readPublicView(client, "gym_events_offers_public")
    : preferred;

  if (result.error) throw result.error;
  return (result.data ?? []) as PublicGymEventOffer[];
}

async function readAdminView(client: Pick<SupabaseClient, "from">, view: string, status: string) {
  let query = client.from(view).select(adminColumns);
  if (status !== "all") query = query.eq("status", status);
  return query.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(200);
}

/** Reads shared text fields from either the new text view or the legacy admin view. */
export async function loadAdminGymEventsOffers(
  client: Pick<SupabaseClient, "from">,
  status: string,
) {
  const preferred = await readAdminView(client, "gym_events_offers_admin_text", status);
  const result = preferred.error && isMissingRelationError(preferred.error, "gym_events_offers_admin_text")
    ? await readAdminView(client, "gym_events_offers_admin", status)
    : preferred;
  if (result.error) throw result.error;
  return result.data ?? [];
}
