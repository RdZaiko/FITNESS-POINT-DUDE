import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(resolve(process.cwd(), "supabase/migrations/202611260001_gym_portal_and_audit.sql"), "utf8").toLowerCase();
const dashboard = readFileSync(resolve(process.cwd(), "app/member/page.tsx"), "utf8");

describe("member dashboard authorization contract", () => {
  it("keeps a unique Auth-user mapping and scopes the member ID to auth.uid() and active membership", () => {
    expect(migration).toMatch(/create unique index if not exists gym_members_auth_user_id_unique[\s\S]{0,180}on public\.gym_members \(auth_user_id\) where auth_user_id is not null/);
    expect(migration).toMatch(/create or replace function public\.current_gym_member_id\(\)[\s\S]{0,420}security definer set search_path = ''[\s\S]{0,300}m\.auth_user_id\s*=\s*\(select auth\.uid\(\)\)[\s\S]{0,180}m\.status\s*=\s*'active'[\s\S]{0,220}membership_end/);
    expect(migration).toMatch(/revoke all on function public\.current_gym_member_id\(\) from public,anon/);
    expect(migration).toMatch(/grant execute on function public\.current_gym_member_id\(\) to authenticated/);
    expect(migration).toMatch(/create or replace function public\.gym_member_profile\(\)[\s\S]{0,260}security definer set search_path = ''/);
    expect(migration).toContain("from public.gym_members m where m.id=public.current_gym_member_id()");
    expect(migration).toMatch(/grant execute on function public\.gym_member_profile\(\) to authenticated/);
  });

  it("requires an authenticated user and a valid member profile before rendering dashboard records", () => {
    expect(dashboard).toContain('import { getGymMemberAuthContext } from "@/lib/gym-member-session-auth"');
    expect(dashboard).toContain("const context = await getGymMemberAuthContext()");
    expect(dashboard).toContain('if (!context) redirect("/member/login?next=%2Fmember")');
    expect(dashboard).toContain('member.status !== "active"');
  });
});
