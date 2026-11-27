import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPublicGymEventsOffers, type PublicGymEventOffer } from "./gym-events-offers";

describe("public gym events and offers", () => {
  it("reads only the public view with stable featured/date ordering", async () => {
    const item: PublicGymEventOffer = {
      id: "event-1",
      title: "Open House",
      description: "Meet the team.",
      image_url: "",
      event_type: "event",
      start_date: "2026-12-01",
      end_date: "2026-12-02",
      is_pinned: true,
      created_at: "2026-11-27T00:00:00Z",
    };
    const result = { data: [item], error: null };
    const query = {
      select: vi.fn(),
      order: vi.fn(),
      limit: vi.fn().mockResolvedValue(result),
    };
    query.select.mockReturnValue(query);
    query.order.mockReturnValue(query);
    const from = vi.fn().mockReturnValue(query);
    const client = { from } as unknown as Pick<SupabaseClient, "from">;

    await expect(loadPublicGymEventsOffers(client)).resolves.toEqual([item]);
    expect(from).toHaveBeenCalledExactlyOnceWith("gym_events_offers_public");
    expect(query.select).toHaveBeenCalledExactlyOnceWith(
      "id,title,description,image_url,event_type,start_date,end_date,is_pinned,created_at",
    );
    expect(query.order.mock.calls).toEqual([
      ["is_pinned", { ascending: false }],
      ["start_date", { ascending: true }],
      ["created_at", { ascending: false }],
    ]);
    expect(query.limit).toHaveBeenCalledExactlyOnceWith(50);
  });

  it("returns an empty list for an empty public view and surfaces database errors", async () => {
    const emptyQuery = { select: vi.fn(), order: vi.fn(), limit: vi.fn().mockResolvedValue({ data: null, error: null }) };
    emptyQuery.select.mockReturnValue(emptyQuery);
    emptyQuery.order.mockReturnValue(emptyQuery);
    const emptyClient = { from: vi.fn().mockReturnValue(emptyQuery) } as unknown as Pick<SupabaseClient, "from">;
    await expect(loadPublicGymEventsOffers(emptyClient)).resolves.toEqual([]);

    const failure = new Error("database unavailable");
    const errorQuery = { select: vi.fn(), order: vi.fn(), limit: vi.fn().mockResolvedValue({ data: null, error: failure }) };
    errorQuery.select.mockReturnValue(errorQuery);
    errorQuery.order.mockReturnValue(errorQuery);
    const errorClient = { from: vi.fn().mockReturnValue(errorQuery) } as unknown as Pick<SupabaseClient, "from">;
    await expect(loadPublicGymEventsOffers(errorClient)).rejects.toBe(failure);
  });
});