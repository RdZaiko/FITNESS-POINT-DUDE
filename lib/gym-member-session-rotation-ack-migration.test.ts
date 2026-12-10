import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  resolve(process.cwd(), "supabase/migrations/202612070004_gym_member_session_rotation_ack.sql"),
  "utf8",
).toLowerCase();

function functionSql(name: string) {
  const match = sql.match(new RegExp(
    `create or replace function public\\.${name}\\([\\s\\S]*?\\$\\$;`,
  ));
  expect(match, `expected function public.${name}`).not.toBeNull();
  return match?.[0] ?? "";
}

describe("member-session rotation acknowledgement migration", () => {
  it("is additive and ordered after the prior session migrations", () => {
    expect(sql).toMatch(/202612070001_gym_member_sessions\.sql[\s\S]*?202612070002_gym_member_login_lookup\.sql[\s\S]*?202612070003_gym_member_session_uncertain_refresh\.sql/);
    expect(sql).toMatch(/add column if not exists last_refresh_lease_id uuid/);
    expect(sql).toMatch(/add column if not exists refresh_rotation_pending boolean not null default false/);
    expect(sql).toMatch(/not refresh_rotation_pending or last_refresh_lease_id is not null/);
    expect(sql).not.toMatch(/drop\s+(?:table|column|function)/);
  });

  it("keeps committed rotations unavailable until exact-claim confirmation", () => {
    const rotate = functionSql("rotate_gym_member_session");
    const confirm = functionSql("confirm_gym_member_session_refresh");
    const resolveSession = functionSql("resolve_gym_member_session");
    const claim = functionSql("claim_gym_member_session_refresh");

    expect(rotate).toMatch(/token_version = s\.token_version \+ 1/);
    expect(rotate).toMatch(/last_refresh_lease_id = p_lease_id/);
    expect(rotate).toMatch(/refresh_rotation_pending = true/);
    expect(rotate).toMatch(/s\.token_version = p_expected_token_version/);
    expect(rotate).toMatch(/s\.refresh_lease_id = p_lease_id/);

    expect(confirm).toMatch(/p_expected_token_version bigint[\s\S]*?p_lease_id uuid/);
    expect(confirm).toMatch(/s\.token_version = p_expected_token_version/);
    expect(confirm).toMatch(/s\.last_refresh_lease_id = p_lease_id/);
    expect(confirm).toMatch(/s\.refresh_rotation_pending/);
    expect(confirm).toMatch(/s\.refresh_uncertain_at is null/);
    expect(confirm).toMatch(/set refresh_rotation_pending = false/);
    expect(confirm).toMatch(/s\.revoked_at is null/);

    for (const body of [resolveSession, claim]) {
      expect(body).toMatch(/refresh_rotation_pending is false|not s?\.?(?:refresh_rotation_pending)/);
      expect(body).toMatch(/refresh_uncertain_at is null/);
      expect(body).toMatch(/refresh_lease_until is null/);
    }
  });

  it("marks a lost rotation response by its persisted claim identity, without matching later versions", () => {
    const mark = functionSql("mark_gym_member_session_refresh_uncertain");
    expect(mark).toMatch(/token_version = p_expected_token_version[\s\S]*?refresh_lease_id = p_lease_id/);
    expect(mark).toMatch(/token_version = p_expected_token_version \+ 1[\s\S]*?last_refresh_lease_id = p_lease_id/);
    expect(mark).toMatch(/set refresh_uncertain_at = coalesce\(refresh_uncertain_at, pg_catalog\.clock_timestamp\(\)\)/);
    expect(mark).not.toMatch(/refresh_uncertain_at\s*=\s*null/);
    expect(mark).not.toMatch(/and\s+token_version\s*>\s*p_expected_token_version/);
    expect(mark).not.toMatch(/and\s+token_version\s*>=\s*p_expected_token_version/);
  });

  it("preserves denial across release and revocation and keeps all RPCs restricted", () => {
    const release = functionSql("release_gym_member_session_refresh");
    expect(release).toMatch(/refresh_uncertain_at is null/);
    expect(release).toMatch(/not refresh_rotation_pending/);
    expect(release).toMatch(/refresh_lease_id = p_lease_id/);
    expect(sql).not.toMatch(/set[^;]*refresh_uncertain_at\s*=\s*null/);

    const names = [
      "mark_gym_member_session_refresh_uncertain",
      "resolve_gym_member_session",
      "claim_gym_member_session_refresh",
      "rotate_gym_member_session",
      "confirm_gym_member_session_refresh",
      "release_gym_member_session_refresh",
    ];
    for (const name of names) {
      const body = functionSql(name);
      expect(body).toMatch(/security definer[\s\S]*?set search_path = ''/);
      expect(sql).toMatch(new RegExp(`revoke all on function public\\.${name}\\([^)]*\\)\\s+from public, anon, authenticated, service_role`));
      expect(sql).toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\)\\s+to service_role`));
    }
  });
});
