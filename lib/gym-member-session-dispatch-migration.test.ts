import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  resolve(process.cwd(), "supabase/migrations/202612070005_gym_member_session_dispatch_start.sql"),
  "utf8",
).toLowerCase();

function functionSql(name: string) {
  const match = sql.match(new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\$\\$;`));
  expect(match, `expected function public.${name}`).not.toBeNull();
  return match?.[0] ?? "";
}

describe("member refresh dispatch-start migration", () => {
  it("is additive after migration 004 and stores the exact dispatch claim", () => {
    expect(sql).toMatch(/202612070001 through 202612070004/);
    expect(sql).toMatch(/add column if not exists refresh_dispatch_lease_id uuid/);
    expect(sql).not.toMatch(/drop\s+(?:table|column|function)/);
    const dispatch = functionSql("mark_gym_member_session_refresh_dispatched");
    expect(dispatch).toMatch(/p_session_digest text[\s\S]*?p_expected_token_version bigint[\s\S]*?p_lease_id uuid/);
    expect(dispatch).toMatch(/set refresh_dispatch_lease_id = p_lease_id/);
    expect(dispatch).toMatch(/token_version = p_expected_token_version/);
    expect(dispatch).toMatch(/refresh_lease_id = p_lease_id/);
    expect(dispatch).toMatch(/refresh_dispatch_lease_id is null/);
    expect(dispatch).toMatch(/refresh_lease_until > pg_catalog\.clock_timestamp\(\)/);
  });

  it("serializes release against dispatch and restricts rotation to a dispatched claim", () => {
    const release = functionSql("release_gym_member_session_refresh");
    const rotate = functionSql("rotate_gym_member_session");
    const claim = functionSql("claim_gym_member_session_refresh");
    expect(release).toMatch(/refresh_lease_id = p_lease_id/);
    expect(release).toMatch(/refresh_dispatch_lease_id is null/);
    expect(release).toMatch(/set refresh_lease_until = null[\s\S]*?refresh_lease_id = null/);
    expect(rotate).toMatch(/refresh_lease_id = p_lease_id/);
    expect(rotate).toMatch(/refresh_dispatch_lease_id = p_lease_id/);
    expect(rotate).toMatch(/refresh_dispatch_lease_id = null/);
    expect(claim).toMatch(/refresh_dispatch_lease_id is null/);
  });

  it("only marks uncertainty for the exact dispatched or just-rotated claimant", () => {
    const mark = functionSql("mark_gym_member_session_refresh_uncertain");
    expect(mark).toMatch(/token_version = p_expected_token_version[\s\S]*?refresh_lease_id = p_lease_id[\s\S]*?refresh_dispatch_lease_id = p_lease_id/);
    expect(mark).toMatch(/token_version = p_expected_token_version \+ 1[\s\S]*?last_refresh_lease_id = p_lease_id/);
    expect(mark).toMatch(/refresh_uncertain_at = coalesce\(refresh_uncertain_at, pg_catalog\.clock_timestamp\(\)\)/);
    expect(mark).not.toMatch(/refresh_uncertain_at\s*=\s*null/);
  });

  it("keeps refresh RPCs SECURITY DEFINER with an empty path and service_role-only execution", () => {
    const names = [
      "mark_gym_member_session_refresh_dispatched",
      "mark_gym_member_session_refresh_uncertain",
      "claim_gym_member_session_refresh",
      "rotate_gym_member_session",
      "release_gym_member_session_refresh",
    ];
    for (const name of names) {
      expect(functionSql(name)).toMatch(/security definer[\s\S]*?set search_path = ''/);
      expect(sql).toMatch(new RegExp(`revoke all on function public\\.${name}\\([^)]*\\)\\s+from public, anon, authenticated, service_role`));
      expect(sql).toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\)\\s+to service_role`));
    }
  });
});
