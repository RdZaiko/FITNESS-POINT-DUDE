import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/202611280001_gym_feedback_turnstile_replay.sql"), "utf8").toLowerCase();

describe("Turnstile replay protection migration", () => {
  it("stores only validated HMAC digests and uniquely constrains token claims", () => {
    expect(sql).toMatch(/create table gym_management_private\.gym_feedback_turnstile_replays\s*\([\s\S]*?token_digest text not null check \(token_digest ~ '\^\[0-9a-f\]\{64\}\$'\)[\s\S]*?primary key \(token_digest\)/);
    expect(sql).toMatch(/expires_at timestamptz not null/);
    expect(sql).toMatch(/check \(expires_at > claimed_at\)/);
    expect(sql).not.toMatch(/^\s*(?:raw_token|token)\s+text\b/im);
    expect(sql).not.toMatch(/p_token\s+text\b/);
  });

  it("uses an atomic conflict-safe claim and returns true only for the inserting call", () => {
    expect(sql).toMatch(/insert into gym_management_private\.gym_feedback_turnstile_replays[\s\S]*?on conflict \(token_digest\) do nothing[\s\S]*?get diagnostics inserted_rows = row_count[\s\S]*?return inserted_rows = 1/);
    expect(sql).toMatch(/claim_time \+ interval '10 minutes'/);
  });

  it("enables RLS and denies direct table access to public and application roles", () => {
    expect(sql).toMatch(/alter table gym_management_private\.gym_feedback_turnstile_replays enable row level security/);
    expect(sql).toMatch(/revoke all on table gym_management_private\.gym_feedback_turnstile_replays from public, anon, authenticated, service_role/);
    expect(sql).not.toMatch(/grant\s+[^;]*\s+on\s+table\s+gym_management_private\.gym_feedback_turnstile_replays/i);
  });

  it("limits cleanup to expired replay digests and a bounded batch", () => {
    expect(sql).toMatch(/delete from gym_management_private\.gym_feedback_turnstile_replays[\s\S]*?where ctid in \([\s\S]*?where expires_at <= claim_time[\s\S]*?order by expires_at[\s\S]*?limit 1000[\s\S]*?\)/);
    expect(sql).not.toMatch(/delete from public\.gym_feedback|delete from public\.gym_members|truncate\s/i);
  });

  it("uses a narrowly scoped SECURITY DEFINER function with an empty search_path", () => {
    expect(sql).toMatch(/create function public\.claim_gym_feedback_turnstile_token\(p_token_digest text\)[\s\S]*?returns boolean[\s\S]*?security definer[\s\S]*?set search_path = ''/);
    expect(sql).toMatch(/revoke all on function public\.claim_gym_feedback_turnstile_token\(text\) from public, anon, authenticated/);
    expect(sql).toMatch(/grant execute on function public\.claim_gym_feedback_turnstile_token\(text\) to service_role/);
    expect([...sql.matchAll(/grant execute on function public\.claim_gym_feedback_turnstile_token\(text\) to ([^;]+);/g)]).toHaveLength(1);
  });
});
