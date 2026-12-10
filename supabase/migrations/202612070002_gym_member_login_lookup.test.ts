import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/202612070002_gym_member_login_lookup.sql"), "utf8").toLowerCase();

describe("private member phone-to-Auth lookup migration", () => {
  it("returns only IDs for exactly one active, linked member with the canonical phone", () => {
    expect(sql).toMatch(/returns table \(member_id uuid, auth_user_id uuid\)/);
    expect(sql).toMatch(/p_phone_e164 ~ '\^\\\+\[1-9\]\[0-9\]\{7,14\}\$'/);
    expect(sql).toMatch(/m\.auth_user_id is not null/);
    expect(sql).toMatch(/m\.status = 'active'/);
    expect(sql).toMatch(/membership_end is null[\s\S]*?asia\/kolkata/);
    expect(sql).toMatch(/count\(\*\)[\s\S]*?phone_e164 = p_phone_e164[\s\S]*?\) = 1/);
    const returnedColumns = sql.match(/returns table\s*\(([^)]*)\)/)?.[1] ?? "";
    expect(returnedColumns).toBe("member_id uuid, auth_user_id uuid");
  });

  it("uses a locked-down SECURITY DEFINER function with an empty search_path", () => {
    expect(sql).toMatch(/security definer[\s\S]*?set search_path = ''/);
    expect(sql).toMatch(/revoke all on function public\.resolve_active_gym_member_login\(text\)\s+from public, anon, authenticated, service_role/);
    expect(sql).toMatch(/grant execute on function public\.resolve_active_gym_member_login\(text\)\s+to service_role/);
  });
});
