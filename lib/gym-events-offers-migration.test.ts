import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath = resolve(process.cwd(), "supabase/migrations/202611270004_gym_events_offers.sql");
const sql = readFileSync(migrationPath, "utf8").toLowerCase();

describe("gym events and offers migration security", () => {
  it("creates an independent table with event, offer, date and state constraints", () => {
    expect(sql).toMatch(/create table public\.gym_events_offers/);
    expect(sql).toMatch(/event_type in \('event', 'offer'\)/);
    expect(sql).toMatch(/end_date >= start_date/);
    expect(sql).toMatch(/status in \('draft', 'published', 'hidden', 'archived'\)/);
  });
  it("enforces current published visibility with RLS and a restricted public view", () => {
    expect(sql).toMatch(/enable row level security/);
    expect(sql).toMatch(/create policy gym_events_offers_public_read_active[\s\S]*?for select to anon, authenticated[\s\S]*?status = 'published'[\s\S]*?between start_date and end_date/);
    expect(sql).toMatch(/create view public\.gym_events_offers_public[\s\S]*?security_invoker = true/);
    expect(sql).toMatch(/revoke all on public\.gym_events_offers_public from public, anon, authenticated/);
  });
  it("grants the status column required by the security-invoker view while RLS limits visible rows", () => {
    expect(sql).toMatch(/grant select \(id, title, description, image_url, event_type, start_date, end_date, status, is_pinned, created_at\)[\s\S]*?to anon, authenticated/);
    expect(sql).toMatch(/create policy gym_events_offers_public_read_active[\s\S]*?status = 'published'[\s\S]*?between start_date and end_date/);
  });  it("restricts management to gym admins and protects admin metadata", () => {
    expect(sql).toMatch(/create policy gym_events_offers_admin_all[\s\S]*?public\.is_gym_admin\(\)[\s\S]*?with check \(public\.is_gym_admin\(\)\)/);
    expect(sql).toMatch(/create view public\.gym_events_offers_admin[\s\S]*?where public\.is_gym_admin\(\)/);
    expect(sql).toMatch(/revoke all on public\.gym_events_offers_admin from public, anon, authenticated/);
  });
  it("is additive and does not remove existing tables or records", () => {
    expect(sql).not.toMatch(/\bdrop\s+(table|column|policy|view)\b|\btruncate\b|\bdelete\s+from\b/);
    expect(sql).not.toMatch(/gym_challenges|gym_feedback/);
  });
});