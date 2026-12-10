import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ revoke: vi.fn(), clearSession: vi.fn(), clearLegacy: vi.fn() }));
vi.mock("@/lib/gym-member-session", () => ({ revokeGymMemberSession: mocks.revoke }));
vi.mock("@/lib/gym-member-session-cookie", () => ({
  clearGymMemberSessionCookie: mocks.clearSession,
  clearLegacySupabaseAuthCookies: mocks.clearLegacy,
}));
vi.mock("@/lib/gym-member-session-auth", () => ({ GYM_MEMBER_SESSION_COOKIE: "gym_member_session" }));

import { POST } from "./route";

function makeRequest(cookie = "gym_member_session=opaque-value") {
  return new Request("https://fitnesspointdude.com/api/member/logout", {
    method: "POST",
    headers: { origin: "https://fitnesspointdude.com", cookie },
  });
}

describe("member logout API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.APP_URL = "https://fitnesspointdude.com";
    mocks.revoke.mockResolvedValue(true);
  });

  it("revokes the opaque server session and clears cookies without returning tokens", async () => {
    const request = makeRequest();
    const response = await POST(request);
    expect(response.status).toBe(200);
    expect(mocks.revoke).toHaveBeenCalledWith("opaque-value");
    expect(mocks.clearSession).toHaveBeenCalledWith(response);
    expect(mocks.clearLegacy).toHaveBeenCalledWith(response, request);
    expect(await response.json()).toEqual({ success: true });
  });

  it("fails closed and preserves the cookie if revocation storage fails", async () => {
    mocks.revoke.mockRejectedValue(new Error("private storage detail"));
    const response = await POST(makeRequest());
    expect(response.status).toBe(503);
    expect(mocks.clearSession).not.toHaveBeenCalled();
    expect(await response.text()).not.toContain("private storage detail");
  });

  it("rejects cross-origin logout requests", async () => {
    const request = makeRequest();
    request.headers.set("origin", "https://attacker.example");
    expect((await POST(request)).status).toBe(403);
    expect(mocks.revoke).not.toHaveBeenCalled();
  });
});
