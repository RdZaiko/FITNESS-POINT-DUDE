import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  resolve(process.cwd(), "supabase/migrations/202612070006_gym_member_session_expired_lease_reclaim.sql"),
  "utf8",
).toLowerCase();
const raceHarness = readFileSync(resolve(process.cwd(), "test-gym-member-session-dispatch-race.ps1"), "utf8").toLowerCase();

function functionSql(name: string) {
  const match = migration.match(new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\$\\$;`));
  expect(match, `expected function public.${name}`).not.toBeNull();
  return match?.[0] ?? "";
}

describe("expired pre-dispatch member session lease reclaim migration", () => {
  it("is additive and ordered after migrations 001 through 005", () => {
    expect(migration).toMatch(/prerequisites: migrations 202612070001 through 202612070005, in order/);
    expect(migration).toMatch(/create or replace function public\.claim_gym_member_session_refresh/);
    expect(migration).not.toMatch(/\bdrop\s+(?:table|column|function)\b/);
    expect(migration).not.toMatch(/alter\s+table\b/);
  });

  it("allows an empty lease or an expired undispatched lease, and never reclaims a dispatched lease", () => {
    const claim = functionSql("claim_gym_member_session_refresh");
    expect(claim).toMatch(/p_session_digest text[\s\S]*?p_expected_token_version bigint[\s\S]*?p_lease_id uuid[\s\S]*?p_lease_seconds integer/);
    expect(claim).toMatch(/\(s\.refresh_lease_until is null and s\.refresh_lease_id is null\)\s+or\s+\(s\.refresh_lease_until <= session_time and s\.refresh_lease_id is not null\)/);
    expect(claim).toMatch(/and s\.refresh_dispatch_lease_id is null/);
    expect(claim).toMatch(/set refresh_lease_until = session_time[\s\S]*?refresh_lease_id = p_lease_id[\s\S]*?refresh_dispatch_lease_id = null/);
    expect(claim).toMatch(/s\.token_version = p_expected_token_version/);
    expect(claim).toMatch(/s\.refresh_uncertain_at is null[\s\S]*?not s\.refresh_rotation_pending/);
    expect(claim).toMatch(/s\.member_id = m\.id[\s\S]*?s\.auth_user_id = m\.auth_user_id[\s\S]*?m\.status = 'active'/);
  });

  it("preserves server-only execution security for the replaced claim RPC", () => {
    const claim = functionSql("claim_gym_member_session_refresh");
    expect(claim).toMatch(/security definer[\s\S]*?set search_path = ''/);
    expect(migration).toMatch(/revoke all on function public\.claim_gym_member_session_refresh\(text, bigint, uuid, integer\)\s+from public, anon, authenticated, service_role/);
    expect(migration).toMatch(/grant execute on function public\.claim_gym_member_session_refresh\(text, bigint, uuid, integer\)\s+to service_role/);
  });

  it("runs the disposable PostgreSQL harness through migration 006 and its reclaim race cases", () => {
    expect(raceHarness).toContain("202612070006_gym_member_session_expired_lease_reclaim.sql");
    expect(raceHarness).toContain("expired pre-dispatch lease reclaim");
    expect(raceHarness).toContain("dispatched lease cannot be reclaimed");
    expect(raceHarness).toContain("dispatch-versus-reclaim race");
  });
});