import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  resolve(process.cwd(), "supabase/migrations/202612070003_gym_member_session_uncertain_refresh.sql"),
  "utf8",
).toLowerCase();

function functionSql(name: string) {
  const match = sql.match(new RegExp(
    `create(?: or replace)? function public\\.${name}\\([\\s\\S]*?\\$\\$;`,
  ));
  expect(match, `expected function public.${name}`).not.toBeNull();
  return match?.[0] ?? "";
}

describe("durable uncertain member refresh migration", () => {
  it("is an additive, ordered upgrade that is required before dependent code deploys", () => {
    expect(sql).toMatch(/202612070001_gym_member_sessions\.sql/);
    expect(sql).toMatch(/202612070002_gym_member_login_lookup\.sql/);
    expect(sql).toMatch(/apply this migration before deploying code/);
    expect(sql).toMatch(/if 001 was already applied, apply this additive/);
    expect(sql).toMatch(/add column if not exists refresh_uncertain_at timestamptz/);
    expect(sql).not.toMatch(/drop\s+(?:table|column|function)/);
  });

  it("marks only the exact live token generation and lease, without clearing the denial", () => {
    const mark = functionSql("mark_gym_member_session_refresh_uncertain");
    expect(mark).toMatch(/p_session_digest text[\s\S]*?p_expected_token_version bigint[\s\S]*?p_lease_id uuid/);
    expect(mark).toMatch(/returns boolean/);
    expect(mark).toMatch(/security definer[\s\S]*?set search_path = ''/);
    expect(mark).toMatch(/s?\.?(?:token_version) = p_expected_token_version/);
    expect(mark).toMatch(/refresh_lease_id = p_lease_id/);
    expect(mark).toMatch(/refresh_lease_until is not null/);
    expect(mark).toMatch(/set refresh_uncertain_at = coalesce\(refresh_uncertain_at, pg_catalog\.clock_timestamp\(\)\)/);
    expect(mark).not.toMatch(/refresh_uncertain_at\s*=\s*null/);
    expect(sql).toMatch(/revoke all on function public\.mark_gym_member_session_refresh_uncertain\(text, bigint, uuid\)\s+from public, anon, authenticated, service_role/);
    expect(sql).toMatch(/grant execute on function public\.mark_gym_member_session_refresh_uncertain\(text, bigint, uuid\)\s+to service_role/);
  });

  it("denies resolution and all later claims for any uncertain or uncleared lease", () => {
    const resolveSession = functionSql("resolve_gym_member_session");
    const claim = functionSql("claim_gym_member_session_refresh");
    for (const body of [resolveSession, claim]) {
      expect(body).toMatch(/refresh_uncertain_at is null/);
      expect(body).toMatch(/refresh_lease_until is null/);
      expect(body).toMatch(/refresh_lease_id is null/);
    }
    expect(claim).not.toMatch(/refresh_lease_until\s*<=/);
    expect(claim).not.toMatch(/refresh_lease_until\s*<\s*session_time/);
  });

  it("prevents stale rotation or release from clearing the durable denial", () => {
    const rotate = functionSql("rotate_gym_member_session");
    const release = functionSql("release_gym_member_session_refresh");
    for (const body of [rotate, release]) {
      expect(body).toMatch(/token_version = p_expected_token_version/);
      expect(body).toMatch(/refresh_lease_id = p_lease_id/);
      expect(body).toMatch(/refresh_uncertain_at is null/);
      expect(body).toMatch(/security definer[\s\S]*?set search_path = ''/);
    }
    expect(rotate).toMatch(/refresh_lease_until > session_time/);
    expect(release).toMatch(/refresh_lease_until > pg_catalog\.clock_timestamp\(\)/);
    expect(sql).not.toMatch(/set[^;]*refresh_uncertain_at\s*=\s*null/);
  });

  it("keeps all replaced RPC signatures server-only with fixed search paths", () => {
    const expected = [
      ["resolve_gym_member_session", "text"],
      ["claim_gym_member_session_refresh", "text, bigint, uuid, integer"],
      ["rotate_gym_member_session", "text, bigint, uuid, bytea"],
      ["release_gym_member_session_refresh", "text, bigint, uuid"],
    ];
    for (const [name, signature] of expected) {
      const body = functionSql(name);
      expect(body).toMatch(/security definer[\s\S]*?set search_path = ''/);
      expect(sql).toMatch(new RegExp(
        `revoke all on function public\\.${name}\\(${signature.replaceAll(", ", ",\\s*")}\\)\\s+from public, anon, authenticated, service_role`,
      ));
      expect(sql).toMatch(new RegExp(
        `grant execute on function public\\.${name}\\(${signature.replaceAll(", ", ",\\s*")}\\)\\s+to service_role`,
      ));
    }
  });
});
