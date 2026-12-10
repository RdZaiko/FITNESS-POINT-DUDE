import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  resolve(process.cwd(), "supabase/migrations/202612070001_gym_member_sessions.sql"),
  "utf8",
).toLowerCase();

const functions = [
  "create_gym_member_session",
  "resolve_gym_member_session",
  "rotate_gym_member_session",
  "claim_gym_member_session_refresh",
  "release_gym_member_session_refresh",
  "revoke_gym_member_session",
  "revoke_all_gym_member_sessions_for_auth_user",
  "cleanup_expired_gym_member_sessions",
];

function functionSql(name: string) {
  const match = sql.match(new RegExp(
    `create function public\\.${name}\\([\\s\\S]*?\\$\\$;`,
  ));
  expect(match, `expected function public.${name}`).not.toBeNull();
  return match?.[0] ?? "";
}

describe("opaque member session migration", () => {
  it("documents the required migration order", () => {
    expect(sql).toMatch(/202611230001_gym_admin_scaling\.sql[\s\S]*?202611260001_gym_portal_and_audit\.sql[\s\S]*?202612070001_gym_member_sessions\.sql[\s\S]*?202612070002_gym_member_login_lookup\.sql/);
  });

  it("stores only a keyed session digest and encrypted token envelope", () => {
    expect(sql).toMatch(/create table gym_management_private\.gym_member_sessions/);
    expect(sql).toMatch(/session_digest text not null[\s\S]*?primary key[\s\S]*?session_digest ~ '\^\[0-9a-f\]\{64\}\$'/);
    expect(sql).toMatch(/encrypted_token_envelope bytea not null/);
    expect(sql).toMatch(/octet_length\(encrypted_token_envelope\) between 42 and 16384/);
    expect(sql).toMatch(/application-keyed hmac/);
    expect(sql).toMatch(/application-encrypted supabase token envelope/);
    expect(sql).not.toMatch(/\b(access_token|refresh_token|raw_cookie|session_cookie)\s+text\b/);
    expect(sql).not.toMatch(/p_(?:raw_cookie|session_cookie|access_token|refresh_token)\s+text\b/);
    expect(sql).toMatch(/member_id uuid not null references public\.gym_members/);
    expect(sql).toMatch(/auth_user_id uuid not null references auth\.users/);
    expect(sql).toMatch(/created_at timestamptz not null/);
    expect(sql).toMatch(/last_used_at timestamptz not null/);
    expect(sql).toMatch(/expires_at timestamptz not null/);
    expect(sql).toMatch(/revoked_at timestamptz/);
  });

  it("enables RLS and denies direct table access, including service_role", () => {
    expect(sql).toMatch(/alter table gym_management_private\.gym_member_sessions enable row level security/);
    expect(sql).toMatch(/revoke all on table gym_management_private\.gym_member_sessions\s+from public, anon, authenticated, service_role/);
    expect(sql).not.toMatch(/grant\s+[^;]*\s+on\s+table\s+gym_management_private\.gym_member_sessions/i);
    expect(sql).not.toMatch(/create policy\b/i);
  });

  it("defines only narrowly granted SECURITY DEFINER operations with an empty search_path", () => {
    for (const name of functions) {
      const body = functionSql(name);
      expect(body).toMatch(/security definer/);
      expect(body).toMatch(/set search_path = ''/);
      expect(sql).toMatch(new RegExp(
        `revoke all on function public\\.${name}\\([^)]*\\)\\s+from public, anon, authenticated, service_role`,
      ));
      expect(sql).toMatch(new RegExp(
        `grant execute on function public\\.${name}\\([^)]*\\)\\s+to service_role`,
      ));
    }
    expect([...sql.matchAll(/grant execute on function public\.[^(]+\([^;]*?\)\s+to service_role/g)]).toHaveLength(functions.length);
  });

  it("rejects malformed digests and creates sessions only for the linked active member", () => {
    const create = functionSql("create_gym_member_session");
    expect(create).toMatch(/p_session_digest is null or p_session_digest !~ '\^\[0-9a-f\]\{64\}\$'/);
    expect(create).toMatch(/p_expires_at > session_time \+ interval '30 days'/);
    expect(create).toMatch(/on conflict \(session_digest\) do nothing/);
    expect(create).toMatch(/m\.id = p_member_id[\s\S]*?m\.auth_user_id = p_auth_user_id[\s\S]*?m\.status = 'active'/);
    expect(create).toMatch(/membership_end is null[\s\S]*?asia\/kolkata/);
    expect(create).toMatch(/return inserted_rows = 1/);

    const resolve = functionSql("resolve_gym_member_session");
    expect(resolve).toMatch(/p_session_digest is null or p_session_digest !~ '\^\[0-9a-f\]\{64\}\$'/);
    expect(resolve).toMatch(/s\.revoked_at is null[\s\S]*?s\.expires_at > session_time/);
    expect(resolve).toMatch(/s\.last_used_at > session_time - interval '24 hours'/);
    expect(resolve).toMatch(/s\.auth_user_id = m\.auth_user_id[\s\S]*?m\.status = 'active'/);
    expect(resolve).toMatch(/set last_used_at = session_time/);
  });

  it("uses compare-and-swap token rotation without extending the absolute expiry", () => {
    const rotate = functionSql("rotate_gym_member_session");
    expect(rotate).toMatch(/p_expected_token_version bigint[\s\S]*?p_lease_id uuid[\s\S]*?p_encrypted_token_envelope bytea/);
    expect(rotate).toMatch(/p_expected_token_version is null or p_expected_token_version < 0/);
    expect(rotate).toMatch(/s\.token_version = p_expected_token_version/);
    expect(rotate).toMatch(/s\.refresh_lease_id = p_lease_id/);
    expect(rotate).toMatch(/token_version = s\.token_version \+ 1/);
    expect(rotate).toMatch(/encrypted_token_envelope = p_encrypted_token_envelope/);
    expect(rotate).toMatch(/refresh_lease_id = null/);
    expect(rotate).toMatch(/s\.expires_at > session_time/);
    expect(rotate).toMatch(/s\.refresh_lease_until > session_time/);
    expect(rotate).not.toMatch(/set[\s\S]*?expires_at\s*=/);
    expect(rotate).toMatch(/return updated_rows = 1/);
  });

  it("serializes refresh-token use with a bounded lease and releases failed attempts", () => {
    expect(sql).toMatch(/refresh_lease_id uuid/);
    expect(sql).toMatch(/check \(\(refresh_lease_until is null\) = \(refresh_lease_id is null\)\)/);
    expect(sql).toMatch(/create unique index gym_member_sessions_refresh_lease_id_unique/);

    const claim = functionSql("claim_gym_member_session_refresh");
    expect(claim).toMatch(/p_lease_id uuid/);
    expect(claim).toMatch(/p_lease_seconds < 5 or p_lease_seconds > 30/);
    expect(claim).toMatch(/s\.token_version = p_expected_token_version/);
    expect(claim).toMatch(/s\.refresh_lease_until is null or s\.refresh_lease_until <= session_time/);
    expect(claim).toMatch(/refresh_lease_id = p_lease_id/);
    expect(claim).toMatch(/return claimed_rows = 1/);

    const release = functionSql("release_gym_member_session_refresh");
    expect(release).toMatch(/p_lease_id uuid/);
    expect(release).toMatch(/set refresh_lease_until = null/);
    expect(release).toMatch(/refresh_lease_id = p_lease_id/);
    expect(release).toMatch(/refresh_lease_id = null/);
    expect(release).toMatch(/token_version = p_expected_token_version/);
  });

  it("supports single-session and all-user revocation, and bounded cleanup only", () => {
    const revoke = functionSql("revoke_gym_member_session");
    expect(revoke).toMatch(/set revoked_at = pg_catalog\.clock_timestamp\(\)/);
    expect(revoke).toMatch(/where session_digest = p_session_digest[\s\S]*?revoked_at is null/);

    const revokeAll = functionSql("revoke_all_gym_member_sessions_for_auth_user");
    expect(revokeAll).toMatch(/where auth_user_id = p_auth_user_id[\s\S]*?revoked_at is null/);

    const cleanup = functionSql("cleanup_expired_gym_member_sessions");
    expect(cleanup).toMatch(/pg_try_advisory_xact_lock/);
    expect(cleanup).toMatch(/revoked_at is not null[\s\S]*?expires_at <= cleanup_time[\s\S]*?last_used_at <= cleanup_time - interval '24 hours'/);
    expect(cleanup).toMatch(/order by[\s\S]*?limit 500/);
    expect(cleanup).not.toMatch(/delete from public\./);
  });
});
