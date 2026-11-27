import type { SupabaseClient } from "@supabase/supabase-js";

export type PublicGymEventOffer = {
  id: string;
  title: string;
  description: string;
  image_url: string;
  event_type: "event" | "offer";
  start_date: string;
  end_date: string;
  is_pinned: boolean;
  created_at: string;
};

const publicColumns = "id,title,description,image_url,event_type,start_date,end_date,is_pinned,created_at";

/** Reads only the database-enforced public view; never query the management table here. */
export async function loadPublicGymEventsOffers(
  client: Pick<SupabaseClient, "from">,
): Promise<PublicGymEventOffer[]> {
  const { data, error } = await client
    .from("gym_events_offers_public")
    .select(publicColumns)
    .order("is_pinned", { ascending: false })
    .order("start_date", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) throw error;
  return (data ?? []) as PublicGymEventOffer[];
}