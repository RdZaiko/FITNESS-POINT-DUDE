import { describe, expect, it } from "vitest";
import {
  buildGymEventOfferChanges,
  gymEventOfferCreateSchema,
  gymEventOfferMutationSchema,
  type GymEventOfferCurrent,
} from "./gym-events-offers-admin";

const valid = {
  title: "Winter open house",
  description: "Meet the coaching team and tour the gym.",
  image_url: "/images/open-house.jpg",
  event_type: "event" as const,
  start_date: "2026-12-01",
  end_date: "2026-12-02",
};
const current: GymEventOfferCurrent = {
  status: "draft", is_pinned: false, start_date: valid.start_date, end_date: valid.end_date,
};
function getChanges(result: ReturnType<typeof buildGymEventOfferChanges>) {
  if (!result.ok) throw new Error(result.message);
  return result.changes;
}

describe("gym Events & Offers validation", () => {
  it("accepts valid event and offer details with HTTPS or site-relative images", () => {
    expect(gymEventOfferCreateSchema.safeParse(valid).success).toBe(true);
    expect(gymEventOfferCreateSchema.safeParse({ ...valid, event_type: "offer", image_url: "https://example.com/offer.jpg" }).success).toBe(true);
    expect(gymEventOfferCreateSchema.safeParse({ ...valid, image_url: "" }).success).toBe(true);
  });

  it("rejects invalid required fields, dates, reversed ranges, and unsafe image URLs", () => {
    expect(gymEventOfferCreateSchema.safeParse({ ...valid, title: "  " }).success).toBe(false);
    expect(gymEventOfferCreateSchema.safeParse({ ...valid, event_type: "challenge" }).success).toBe(false);
    expect(gymEventOfferCreateSchema.safeParse({ ...valid, start_date: "2026-02-30" }).success).toBe(false);
    expect(gymEventOfferCreateSchema.safeParse({ ...valid, start_date: "2026-12-03" }).success).toBe(false);
    expect(gymEventOfferCreateSchema.safeParse({ ...valid, image_url: "javascript:alert(1)" }).success).toBe(false);
    expect(gymEventOfferCreateSchema.safeParse({ ...valid, image_url: "//external.example/image.jpg" }).success).toBe(false);
  });

  it("accepts only known admin actions and valid record IDs", () => {
    expect(gymEventOfferMutationSchema.safeParse({ action: "publish", id: "not-a-uuid" }).success).toBe(false);
    expect(gymEventOfferMutationSchema.safeParse({ action: "publish", id: "7e3140ab-6a3f-4cf2-9b3d-d5cb5604bbf2", status: "published" }).success).toBe(false);
  });
});

describe("admin publication state transitions", () => {
  it("sets moderator metadata and clears archive metadata when publishing", () => {
    expect(buildGymEventOfferChanges({ action: "publish", id: "7e3140ab-6a3f-4cf2-9b3d-d5cb5604bbf2" }, { ...current, status: "archived" }, "admin-1", "2026-11-27T00:00:00Z")).toEqual({
      ok: true,
      changes: { status: "published", is_pinned: false, published_at: "2026-11-27T00:00:00Z", published_by: "admin-1", archived_at: null, archived_by: null },
    });
  });

  it("clears publication and pin metadata when hiding, and records archive metadata", () => {
    const id = "7e3140ab-6a3f-4cf2-9b3d-d5cb5604bbf2";
    expect(getChanges(buildGymEventOfferChanges({ action: "hide", id }, { ...current, status: "published", is_pinned: true }, "admin-1", "now"))).toMatchObject({ status: "hidden", is_pinned: false, published_at: null, published_by: null });
    expect(getChanges(buildGymEventOfferChanges({ action: "archive", id }, current, "admin-1", "now"))).toMatchObject({ status: "archived", archived_at: "now", archived_by: "admin-1", is_pinned: false });
  });

  it("prevents pinning an unpublished entry and never changes its content", () => {
    const id = "7e3140ab-6a3f-4cf2-9b3d-d5cb5604bbf2";
    expect(buildGymEventOfferChanges({ action: "pin", id }, current, "admin-1", "now")).toMatchObject({ ok: false });
    expect(getChanges(buildGymEventOfferChanges({ action: "unpin", id }, { ...current, status: "published", is_pinned: true }, "admin-1", "now"))).toEqual({ is_pinned: false });
  });
});