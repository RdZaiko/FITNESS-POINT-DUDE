import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createServerClient: vi.fn(),
  cookies: vi.fn(),
  cookieSet: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.createServerClient }));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("@/lib/supabase/config", () => ({ getSupabaseConfig: () => ({ url: "https://project.example", publishableKey: "publishable-test-key" }) }));

import { createClient } from "./server";

describe("server Supabase session cookies", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cookies.mockResolvedValue({ getAll: () => [], set: mocks.cookieSet });
    mocks.createServerClient.mockReturnValue({ auth: {} });
  });

  it("forwards Supabase Auth cookie writes through Next's route-compatible cookie store", async () => {
    await createClient();
    const cookieAdapter = mocks.createServerClient.mock.calls[0]?.[2]?.cookies;
    expect(cookieAdapter).toBeTruthy();
    const options = { path: "/", httpOnly: true, secure: true, sameSite: "lax" };
    cookieAdapter.setAll([{ name: "sb-session-test", value: "opaque-session-cookie", options }]);
    expect(mocks.cookieSet).toHaveBeenCalledWith("sb-session-test", "opaque-session-cookie", options);
  });
});
