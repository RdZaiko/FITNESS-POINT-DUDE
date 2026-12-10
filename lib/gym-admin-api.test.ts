import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getGymAdmin: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/lib/gym-admin", () => ({ getGymAdmin: mocks.getGymAdmin }));
vi.mock("@/lib/gym-rate-limit", () => ({
  apiRateLimitResponse: vi.fn(() => Response.json({ error: "Rate limited." }, { status: 429 })),
}));

import { requireGymAdminResponse } from "./gym-admin-api";

const canonicalAppUrl = "https://fitnesspointdude.com";

function makeRequest(method: string, origin?: string, extraHeaders: Record<string, string> = {}): Request {
  const headers = new Headers(extraHeaders);
  if (origin !== undefined) headers.set("origin", origin);
  return new Request("https://internal-host.invalid/api/admin/members", { method, headers });
}

function configureAuthorizedAdmin() {
  mocks.rpc.mockResolvedValue({ data: [{ allowed: true, retry_after: 0 }], error: null });
  mocks.getGymAdmin.mockResolvedValue({ supabase: { rpc: mocks.rpc } });
}

describe("requireGymAdminResponse origin validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.APP_URL = canonicalAppUrl;
    configureAuthorizedAdmin();
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("%s accepts the canonical APP_URL origin", async (method) => {
    const result = await requireGymAdminResponse(makeRequest(method, canonicalAppUrl));

    expect(result.response).toBeNull();
    expect(result.admin).not.toBeNull();
    expect(mocks.getGymAdmin).toHaveBeenCalledOnce();
    expect(mocks.rpc).toHaveBeenCalledWith("consume_gym_api_limit", { p_operation: "write" });
  });

  it("rejects a foreign origin before admin authorization or rate limiting", async () => {
    const result = await requireGymAdminResponse(makeRequest("POST", "https://attacker.example"));

    expect(result.admin).toBeNull();
    expect(result.response?.status).toBe(403);
    expect(mocks.getGymAdmin).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("does not let forged forwarding headers authorize a foreign origin", async () => {
    const result = await requireGymAdminResponse(makeRequest("POST", "https://attacker.example", {
      "x-forwarded-host": "attacker.example",
      "x-forwarded-proto": "https",
    }));

    expect(result.admin).toBeNull();
    expect(result.response?.status).toBe(403);
    expect(mocks.getGymAdmin).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["missing APP_URL", undefined],
    ["malformed APP_URL", "not a URL"],
    ["APP_URL containing a path", "https://fitnesspointdude.com/admin"],
  ])("rejects requests with %s", async (_label, appUrl) => {
    if (appUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = appUrl;

    const result = await requireGymAdminResponse(makeRequest("PATCH", canonicalAppUrl));

    expect(result.admin).toBeNull();
    expect(result.response?.status).toBe(403);
    expect(mocks.getGymAdmin).not.toHaveBeenCalled();
  });

  it("rejects a missing Origin header", async () => {
    const result = await requireGymAdminResponse(makeRequest("DELETE"));

    expect(result.admin).toBeNull();
    expect(result.response?.status).toBe(403);
    expect(mocks.getGymAdmin).not.toHaveBeenCalled();
  });
});
