import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadAdminGymEventsOffers, loadPublicGymEventsOffers, type PublicGymEventOffer } from "./gym-events-offers";

describe("public gym events and offers", () => {
  it("reads only the public view with stable featured/date ordering", async () => {
    const item: PublicGymEventOffer = {
      id: "event-1",
      title: "Open House",
      description: "Meet the team.",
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
    expect(from).toHaveBeenCalledExactlyOnceWith("gym_events_offers_public_text");
    expect(query.select).toHaveBeenCalledExactlyOnceWith(
      "id,title,description,event_type,start_date,end_date,is_pinned,created_at",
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

  it("uses the legacy public view before migration 002 without selecting image_url", async () => {
    const item = { id: "event-legacy", title: "Open day" };
    const missing = { code: "PGRST205", message: "Could not find the table 'public.gym_events_offers_public_text' in the schema cache" };
    const buildQuery = (result: unknown) => {
      const query = { select: vi.fn(), order: vi.fn(), limit: vi.fn().mockResolvedValue(result) };
      query.select.mockReturnValue(query);
      query.order.mockReturnValue(query);
      return query;
    };
    const preferred = buildQuery({ data: null, error: missing });
    const legacy = buildQuery({ data: [item], error: null });
    const from = vi.fn().mockReturnValueOnce(preferred).mockReturnValueOnce(legacy);

    await expect(loadPublicGymEventsOffers({ from } as unknown as Pick<SupabaseClient, "from">)).resolves.toEqual([item]);
    expect(from.mock.calls).toEqual([["gym_events_offers_public_text"], ["gym_events_offers_public"]]);
    expect(preferred.select).toHaveBeenCalledWith("id,title,description,event_type,start_date,end_date,is_pinned,created_at");
    expect(legacy.select).toHaveBeenCalledWith("id,title,description,event_type,start_date,end_date,is_pinned,created_at");
    expect(legacy.select.mock.calls.flat().join(",")).not.toContain("image_url");
  });

  it("does not fallback on authorization or network errors, and surfaces both-missing views", async () => {
    const makeQuery = (error: unknown) => {
      const query = { select: vi.fn(), order: vi.fn(), limit: vi.fn().mockResolvedValue({ data: null, error }) };
      query.select.mockReturnValue(query);
      query.order.mockReturnValue(query);
      return query;
    };
    const denied = { code: "42501", message: "permission denied" };
    const deniedQuery = makeQuery(denied);
    const deniedFrom = vi.fn().mockReturnValue(deniedQuery);
    await expect(loadPublicGymEventsOffers({ from: deniedFrom } as unknown as Pick<SupabaseClient, "from">)).rejects.toBe(denied);
    expect(deniedFrom).toHaveBeenCalledExactlyOnceWith("gym_events_offers_public_text");

    const firstMissing = { code: "PGRST205", message: "Could not find the table 'public.gym_events_offers_public_text' in the schema cache" };
    const secondMissing = { code: "PGRST205", message: "Could not find the table 'public.gym_events_offers_public' in the schema cache" };
    const bothFrom = vi.fn().mockReturnValueOnce(makeQuery(firstMissing)).mockReturnValueOnce(makeQuery(secondMissing));
    await expect(loadPublicGymEventsOffers({ from: bothFrom } as unknown as Pick<SupabaseClient, "from">)).rejects.toBe(secondMissing);
  });

  it("uses the legacy admin view before migration 002 and the text view after it", async () => {
    const buildQuery = (result: unknown) => {
      const query = { select: vi.fn(), eq: vi.fn(), order: vi.fn(), limit: vi.fn().mockResolvedValue(result) };
      query.select.mockReturnValue(query);
      query.eq.mockReturnValue(query);
      query.order.mockReturnValue(query);
      return query;
    };
    const oldError = { code: "PGRST205", message: "Could not find the table 'public.gym_events_offers_admin_text' in the schema cache" };
    const legacyRows = buildQuery({ data: [{ id: "legacy" }], error: null });
    const beforeFrom = vi.fn().mockReturnValueOnce(buildQuery({ data: null, error: oldError })).mockReturnValueOnce(legacyRows);
    await expect(loadAdminGymEventsOffers({ from: beforeFrom } as unknown as Pick<SupabaseClient, "from">, "published")).resolves.toEqual([{ id: "legacy" }]);
    expect(beforeFrom.mock.calls).toEqual([["gym_events_offers_admin_text"], ["gym_events_offers_admin"]]);
    expect(legacyRows.select).toHaveBeenCalledWith("id,title,description,event_type,start_date,end_date,status,is_pinned,created_at");

    const newRows = buildQuery({ data: [{ id: "new" }], error: null });
    const afterFrom = vi.fn().mockReturnValue(newRows);
    await expect(loadAdminGymEventsOffers({ from: afterFrom } as unknown as Pick<SupabaseClient, "from">, "all")).resolves.toEqual([{ id: "new" }]);
    expect(afterFrom).toHaveBeenCalledExactlyOnceWith("gym_events_offers_admin_text");
    expect(newRows.eq).not.toHaveBeenCalled();
  });
});
