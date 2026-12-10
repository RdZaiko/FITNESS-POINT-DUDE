import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  adminFrom: vi.fn(),
  requireGymAdminResponse: vi.fn(),
  createSupabaseAdminClient: vi.fn(),
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  updateUserById: vi.fn(),
  revokeAll: vi.fn(),
}));

vi.mock("@/lib/gym-admin-api", () => ({
  databaseError: () => Response.json({ error: "The request could not be completed. Check the Supabase migration and try again." }, { status: 500 }),
  invalidRequest: () => Response.json({ error: "Please check the information and try again." }, { status: 400 }),
  requireGymAdminResponse: mocks.requireGymAdminResponse,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: mocks.createSupabaseAdminClient,
}));
vi.mock("@/lib/gym-member-session", () => ({ revokeAllGymMemberSessionsForAuthUser: mocks.revokeAll }));

import { POST, PUT } from "./route";
import { memberAuthEmail } from "@/lib/member-login";

const memberId = "22b3e78f-3899-4bf7-8853-44b213bd1d92";
const authUserId = "44c48f9e-dc48-4cd1-a8eb-5831c3a1d583";

function makeQuery() {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(),
  };
}

function makeRequest(method = "POST") {
  return new Request(`https://fitnesspointdude.com/api/admin/members/${memberId}/account`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "temporary-test-password" }),
  });
}

function setupQueries(linkResult: unknown, existingAuthUserId: string | null = null) {
  const memberQuery = makeQuery();
  memberQuery.maybeSingle.mockResolvedValue({
    data: { id: memberId, phone_e164: "+910000000000", status: "active", auth_user_id: existingAuthUserId },
    error: null,
  });
  const linkQuery = makeQuery();
  linkQuery.maybeSingle.mockResolvedValue(linkResult);
  mocks.adminFrom.mockReturnValueOnce(memberQuery).mockReturnValueOnce(linkQuery);
  return { memberQuery, linkQuery };
}

describe("member account creation auth linking", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.adminFrom.mockReset();
    mocks.requireGymAdminResponse.mockResolvedValue({
      admin: { supabase: { from: mocks.adminFrom } },
      response: null,
    });
    mocks.createUser.mockResolvedValue({ data: { user: { id: authUserId } }, error: null });
    mocks.deleteUser.mockResolvedValue({ data: { user: { id: authUserId } }, error: null });
    mocks.updateUserById.mockResolvedValue({ data: { user: { id: authUserId } }, error: null });
    mocks.revokeAll.mockResolvedValue(1);
    mocks.createSupabaseAdminClient.mockReturnValue({
      auth: { admin: { createUser: mocks.createUser, deleteUser: mocks.deleteUser, updateUserById: mocks.updateUserById } },
    });
  });

  it("links the new Auth user through the authenticated admin client and confirms the exact row", async () => {
    const { linkQuery } = setupQueries({
      data: { id: memberId, auth_user_id: authUserId },
      error: null,
    });

    const response = await POST(makeRequest(), { params: Promise.resolve({ id: memberId }) });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(mocks.createUser).toHaveBeenCalledOnce();
      expect(mocks.createUser).toHaveBeenCalledWith({
        email: memberAuthEmail(memberId),
        email_confirm: true,
        password: "temporary-test-password",
        user_metadata: { gym_member: true },
      });
    expect(mocks.adminFrom).toHaveBeenCalledTimes(2);
    expect(linkQuery.update).toHaveBeenCalledWith({ auth_user_id: authUserId });
    expect(linkQuery.is).toHaveBeenCalledWith("auth_user_id", null);
    expect(linkQuery.select).toHaveBeenCalledWith("id,auth_user_id");
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });

  it("returns the generic database error and cleans up the Auth user when linking fails", async () => {
    setupQueries({ data: null, error: { message: "private database detail" } });

    const response = await POST(makeRequest(), { params: Promise.resolve({ id: memberId }) });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "The request could not be completed. Check the Supabase migration and try again.",
    });
    expect(mocks.deleteUser).toHaveBeenCalledWith(authUserId);
    expect(mocks.createSupabaseAdminClient.mock.results[0]?.value).not.toHaveProperty("from");
  });

  it("keeps cleanup failures private and does not report success", async () => {
    setupQueries({ data: null, error: { message: "private database detail" } });
    mocks.deleteUser.mockRejectedValueOnce(new Error("secret cleanup detail"));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await POST(makeRequest(), { params: Promise.resolve({ id: memberId }) });
    const responseBody = await response.text();

    expect(response.status).toBe(500);
    expect(responseBody).not.toContain("private database detail");
    expect(responseBody).not.toContain("secret cleanup detail");
    expect(log).toHaveBeenCalledWith("Member Auth cleanup failed after gym member linking failed.");
    expect(log.mock.calls.flat().join(" ")).not.toContain(authUserId);
    log.mockRestore();
  });

  it("does not create a duplicate Auth user when the member is already linked", async () => {
    setupQueries(null, authUserId);
    const response = await POST(makeRequest(), { params: Promise.resolve({ id: memberId }) });
    expect(response.status).toBe(409);
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(mocks.updateUserById).not.toHaveBeenCalled();
  });

  it("updates the linked Auth user to the internal email and supplied password on reset", async () => {
    const memberQuery = makeQuery();
    memberQuery.maybeSingle.mockResolvedValue({ data: { id: memberId, auth_user_id: authUserId }, error: null });
    mocks.adminFrom.mockReturnValueOnce(memberQuery);

    const response = await PUT(makeRequest("PUT"), { params: Promise.resolve({ id: memberId }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(mocks.updateUserById).toHaveBeenCalledWith(authUserId, {
      email: memberAuthEmail(memberId),
      email_confirm: true,
      password: "temporary-test-password",
    });
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(mocks.revokeAll).toHaveBeenCalledWith(authUserId);
    expect(mocks.updateUserById.mock.invocationCallOrder[0]).toBeLessThan(mocks.revokeAll.mock.invocationCallOrder[0]);
  });

  it("does not report a reset as complete when old-session revocation fails", async () => {
    const memberQuery = makeQuery();
    memberQuery.maybeSingle.mockResolvedValue({ data: { id: memberId, auth_user_id: authUserId }, error: null });
    mocks.adminFrom.mockReturnValueOnce(memberQuery);
    mocks.revokeAll.mockRejectedValueOnce(new Error("private session-store detail"));

    const response = await PUT(makeRequest("PUT"), { params: Promise.resolve({ id: memberId }) });

    expect(response.status).toBe(503);
    const responseText = await response.text();
    expect(responseText).toContain("password was updated");
    expect(responseText).not.toContain("private session-store detail");
  });

  it("does not report a successful password or identity reset if Auth rejects the update", async () => {
    const memberQuery = makeQuery();
    memberQuery.maybeSingle.mockResolvedValue({ data: { id: memberId, auth_user_id: authUserId }, error: null });
    mocks.adminFrom.mockReturnValueOnce(memberQuery);
    mocks.updateUserById.mockResolvedValueOnce({ data: null, error: { message: "private auth detail" } });

    const response = await PUT(makeRequest("PUT"), { params: Promise.resolve({ id: memberId }) });
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain("private auth detail");
    expect(mocks.revokeAll).not.toHaveBeenCalled();
  });
});
