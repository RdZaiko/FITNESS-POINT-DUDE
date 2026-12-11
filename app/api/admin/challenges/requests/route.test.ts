import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ admin: vi.fn(), from: vi.fn(), rpc: vi.fn(), body: vi.fn() }));
vi.mock("@/lib/gym-admin-api", () => ({
  requireGymAdminResponse: mocks.admin,
  databaseError: () => Response.json({ error: "database error" }, { status: 500 }),
  invalidRequest: () => Response.json({ error: "invalid request" }, { status: 400 }),
}));
vi.mock("@/lib/gym-admin-body", () => ({ readAdminJsonBody: mocks.body }));

import { GET, PATCH } from "./route";

const requestId = "a5c68336-e5c5-4837-a91d-006bcce42e47";

function makeQuery(result: unknown) {
  const query = { select: vi.fn(), eq: vi.fn(), order: vi.fn(), limit: vi.fn().mockResolvedValue(result) };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.order.mockReturnValue(query);
  return query;
}

describe("admin challenge request compatibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.admin.mockResolvedValue({ admin: { user: { id: "admin-id" }, supabase: { from: mocks.from, rpc: mocks.rpc } }, response: null });
    mocks.body.mockResolvedValue({ ok: true, value: { id: requestId, decision: "approved" } });
  });

  it("keeps the admin challenge page usable before migration 001 and marks review unavailable", async () => {
    mocks.from.mockReturnValue(makeQuery({ data: null, error: {
      code: "PGRST205",
      message: "Could not find the table 'public.gym_challenge_join_requests' in the schema cache",
    } }));
    const response = await GET(new Request("https://fitnesspointdude.com/api/admin/challenges/requests"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ requests: [], available: false });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("does not mislabel authorization or other database failures as a missing migration", async () => {
    mocks.from.mockReturnValue(makeQuery({ data: null, error: { code: "42501", message: "permission denied" } }));
    const response = await GET(new Request("https://fitnesspointdude.com/api/admin/challenges/requests"));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "database error" });
  });

  it("uses the new review RPC after migration 001 and reports a missing RPC explicitly", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: {
      code: "PGRST202",
      message: "Could not find function review_gym_challenge_join_request in schema cache",
    } });
    const response = await PATCH(new Request("https://fitnesspointdude.com/api/admin/challenges/requests", { method: "PATCH" }));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ featureUnavailable: true });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("review_gym_challenge_join_request", { p_request_id: requestId, p_decision: "approved" });
  });

  it("keeps review authorization failures distinct from missing RPCs", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "not authorized" } });
    const response = await PATCH(new Request("https://fitnesspointdude.com/api/admin/challenges/requests", { method: "PATCH" }));
    expect(response.status).toBe(403);
  });

  it("returns the approved status only after the review RPC succeeds", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: "approved", error: null });
    const response = await PATCH(new Request("https://fitnesspointdude.com/api/admin/challenges/requests", { method: "PATCH" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, status: "approved" });
  });
});
