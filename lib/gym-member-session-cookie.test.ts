import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/gym-member-session-auth", () => ({ GYM_MEMBER_SESSION_COOKIE: "gym_member_session" }));

import { clearGymMemberSessionCookie, clearLegacySupabaseAuthCookies, setGymMemberSessionCookie } from "./gym-member-session-cookie";

function responseStub() {
  const set = vi.fn();
  return { response: { cookies: { set } } as never, set };
}

describe("member session cookie attributes", () => {
  it("sets an opaque HttpOnly SameSite cookie with production Secure, root scope, and server expiry", () => {
    vi.stubEnv("NODE_ENV", "production");
    const { response, set } = responseStub();
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    setGymMemberSessionCookie(response, "opaque", expiresAt);
    expect(set).toHaveBeenCalledWith("gym_member_session", "opaque", expect.objectContaining({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      expires: new Date(expiresAt),
      maxAge: expect.any(Number),
    }));
    vi.unstubAllEnvs();
  });

  it("clears only the opaque member cookie and legacy Supabase auth cookie names", () => {
    const { response, set } = responseStub();
    clearGymMemberSessionCookie(response);
    clearLegacySupabaseAuthCookies(response, new Request("https://fitnesspointdude.com", {
      headers: { cookie: "sb-project-auth-token=secret; sb-project-auth-token.0=chunk; other=value" },
    }));
    expect(set).toHaveBeenCalledWith("gym_member_session", "", expect.objectContaining({ maxAge: 0 }));
    expect(set).toHaveBeenCalledWith("sb-project-auth-token", "", expect.objectContaining({ maxAge: 0 }));
    expect(set).toHaveBeenCalledWith("sb-project-auth-token.0", "", expect.objectContaining({ maxAge: 0 }));
    expect(set).not.toHaveBeenCalledWith("other", expect.anything(), expect.anything());
  });
});
