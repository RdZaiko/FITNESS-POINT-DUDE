import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/202612120001_gym_challenge_join_approval.sql"), "utf8").toLowerCase();

describe("challenge join approval migration", () => {
  it("is additive and requires the existing gym portal schema", () => {
    expect(sql).toContain("202611260001_gym_portal_and_audit.sql");
    expect(sql).toMatch(/create table public\.gym_challenge_join_requests/);
    expect(sql).toMatch(/references public\.gym_challenges\(id\)/);
    expect(sql).toMatch(/references public\.gym_members\(id\)/);
    expect(sql).toMatch(/unique \(challenge_id, member_id\)/);
    expect(sql).not.toMatch(/\bdrop\s+(table|column|policy|view)\b|\btruncate\b|\bdelete\s+from\b/);
  });

  it("keeps direct request-table writes denied and scopes reads to admins or the owning member", () => {
    expect(sql).toMatch(/alter table public\.gym_challenge_join_requests enable row level security/);
    expect(sql).toMatch(/revoke all on table public\.gym_challenge_join_requests from public, anon, authenticated, service_role/);
    expect(sql).toMatch(/grant select on table public\.gym_challenge_join_requests to authenticated/);
    expect(sql).toMatch(/create policy gym_challenge_join_requests_admin_read[\s\S]*?using \(public\.is_gym_admin\(\)\)/);
    expect(sql).toMatch(/create policy gym_challenge_join_requests_member_read_self[\s\S]*?member_id = \(select public\.current_gym_member_id\(\)\)/);
    expect(sql).not.toMatch(/grant (insert|update|delete|all)[\s\S]*gym_challenge_join_requests to (anon|authenticated)/);
  });

  it("requires an active member and open challenge, and persists one request per member/challenge", () => {
    const start = sql.indexOf("create function public.request_gym_challenge_join");
    const end = sql.indexOf("revoke all on function public.request_gym_challenge_join", start);
    const body = sql.slice(start, end);
    expect(body).toMatch(/security definer[\s\S]*?set search_path = ''/);
    expect(body).toMatch(/auth\.uid\(\).*?public\.is_active_gym_member\(\)/);
    expect(body).toMatch(/status = 'published'[\s\S]*?starts_on and c\.ends_on/);
    expect(body).toMatch(/on conflict \(challenge_id, member_id\) do nothing\s+returning id into created_request_id/);
    expect(body).toMatch(/if created_request_id is null then\s+raise exception 'challenge request already exists' using errcode = '23505'/);
    expect(body).toMatch(/return query select created_request_id, 'pending'::text/);
    expect(sql).toMatch(/revoke all on function public\.request_gym_challenge_join\(uuid\) from public, anon, service_role/);
    expect(sql).toMatch(/grant execute on function public\.request_gym_challenge_join\(uuid\) to authenticated/);
  });

  it("replaces immediate join with a request and reviews requests under an admin-only locked RPC", () => {
    expect(sql).toMatch(/create or replace function public\.join_gym_challenge\(p_challenge_id uuid\)[\s\S]*?public\.request_gym_challenge_join\(p_challenge_id\)/);
    const start = sql.indexOf("create function public.review_gym_challenge_join_request");
    const body = sql.slice(start);
    expect(body).toMatch(/security definer[\s\S]*?set search_path = ''/);
    expect(body).toMatch(/public\.is_gym_admin\(\)/);
    expect(body).toMatch(/where r\.id = p_request_id and r\.status = 'pending'[\s\S]*?for update/);
    expect(body).toMatch(/insert into public\.gym_challenge_participants/);
    expect(body).toMatch(/set status = p_decision, reviewed_by = \(select auth\.uid\(\)\), reviewed_at/);
    expect(sql).toMatch(/revoke all on function public\.review_gym_challenge_join_request\(uuid, text\) from public, anon, service_role/);
    expect(sql).toMatch(/grant execute on function public\.review_gym_challenge_join_request\(uuid, text\) to authenticated/);
  });
});
