import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(resolve(process.cwd(), "supabase/migrations/202612120002_gym_events_offers_remove_images.sql"), "utf8").toLowerCase();

describe("Events & Offers image removal migration", () => {
  it("revokes image-column access while preserving the stored rows and legacy column", () => {
    expect(migration).toMatch(/revoke select \(image_url\), insert \(image_url\), update \(image_url\)[\s\S]*?from public, anon, authenticated, service_role/);
    expect(migration).toMatch(/create view public\.gym_events_offers_public_text/);
    expect(migration).toMatch(/create view public\.gym_events_offers_admin_text/);
    expect(migration).not.toMatch(/\b(drop\s+(table|column)|truncate|delete\s+from|update\s+public\.gym_events_offers)\b/);
  });

  it("keeps only active published public text and admin-only metadata in replacement views", () => {
    expect(migration).toMatch(/gym_events_offers_public_text[\s\S]*?select id, title, description, event_type, start_date, end_date, is_pinned, created_at[\s\S]*?status = 'published'[\s\S]*?between start_date and end_date/);
    expect(migration).toMatch(/gym_events_offers_admin_text[\s\S]*?where public\.is_gym_admin\(\)/);
    expect(migration).not.toMatch(/^\s*select\s+[^;]*image_url/m);
    expect(migration).toMatch(/grant select on public\.gym_events_offers_public_text to anon, authenticated/);
    expect(migration).toMatch(/grant select on public\.gym_events_offers_admin_text to authenticated/);
  });
});
