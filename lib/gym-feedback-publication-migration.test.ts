import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/202611270005_gym_feedback_published_select_policy.sql"), "utf8").toLowerCase();

describe("published feedback base-table policy migration", () => {
  it("requires approval, consent and publication for non-admin public reads", () => {
    expect(sql).toMatch(/alter policy gym_feedback_public_read_approved[\s\S]*?on public\.gym_feedback[\s\S]*?using \(status = 'approved' and public_consent = true and is_published = true\)/);
    expect(sql).not.toMatch(/drop policy|create policy gym_feedback_admin_all/);
  });
});