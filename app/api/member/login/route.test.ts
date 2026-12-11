import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createSupabaseAdminClient: vi.fn(),
  createAuthClient: vi.fn(),
  getSupabaseConfig: vi.fn(),
  createGymMemberSession: vi.fn(),
  setCookie: vi.fn(),
  clearLegacy: vi.fn(),
  rpc: vi.fn(),
  signInWithPassword: vi.fn(),
  keyConfigurationCategory: vi.fn(),
  CreateRejectedError: class extends Error {},
  RpcError: class extends Error {
    code?: string;
    status?: number;
    constructor(code?: string, status?: number) {
      super("private provider detail");
      this.code = code;
      this.status = status;
    }
  },
}));

vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createAuthClient }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: mocks.createSupabaseAdminClient }));
vi.mock("@/lib/supabase/config", () => ({ getSupabaseConfig: mocks.getSupabaseConfig }));
vi.mock("@/lib/gym-member-session", () => ({
  createGymMemberSession: mocks.createGymMemberSession,
  getGymMemberSessionKeyConfigurationCategory: mocks.keyConfigurationCategory,
  GymMemberSessionCreateRejectedError: mocks.CreateRejectedError,
  GymMemberSessionRpcError: mocks.RpcError,
}));
vi.mock("@/lib/gym-member-session-cookie", () => ({
  setGymMemberSessionCookie: mocks.setCookie,
  clearLegacySupabaseAuthCookies: mocks.clearLegacy,
}));

import { POST } from "./route";
import { memberAuthEmail } from "@/lib/member-login";

const memberId = "4ec5fd63-ab85-46fc-abc5-5df4c4e014aa";
const authUserId = "44c48f9e-dc48-4cd1-a8eb-5831c3a1d583";
const password = "a-private-test-password";
const genericFailure = "We could not sign you in. Check your registered number and password, or ask the gym administrator for help.";

function makeRequest(body: unknown = { phone: " +91 (98765) 43210 ", password }) {
  return new Request("https://fitnesspointdude.com/api/member/login", {
    method: "POST",
    headers: { origin: "https://fitnesspointdude.com", "content-type": "application/json", cookie: "sb-project-auth-token=legacy" },
    body: JSON.stringify(body),
  });
}

describe("opaque member login API", () => {
  afterEach(() => vi.restoreAllMocks());

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.APP_URL = "https://fitnesspointdude.com";
    process.env.GYM_MEMBER_LOGIN_RATE_LIMIT_SECRET = "r".repeat(32);
    mocks.getSupabaseConfig.mockReturnValue({ url: "https://project.supabase.co", publishableKey: "public-key" });
    mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
      if (name === "consume_gym_feedback_submission_limit") return { data: [{ allowed: true, retry_after: 0 }], error: null };
      if (name === "resolve_active_gym_member_login" && args.p_phone_e164 === "+919876543210") {
        return { data: [{ member_id: memberId, auth_user_id: authUserId }], error: null };
      }
      return { data: [], error: null };
    });
    mocks.createSupabaseAdminClient.mockReturnValue({ rpc: mocks.rpc });
    mocks.createAuthClient.mockReturnValue({ auth: { signInWithPassword: mocks.signInWithPassword } });
    mocks.signInWithPassword.mockResolvedValue({
      data: { user: { id: authUserId }, session: { access_token: "private-access", refresh_token: "private-refresh", expires_at: 1_900_000_000 } },
      error: null,
    });
    mocks.createGymMemberSession.mockResolvedValue({ cookie: "opaque-cookie", expiresAt: new Date(Date.now() + 60_000).toISOString() });
    mocks.createGymMemberSession.mockImplementation(async (_input: unknown, onStage?: (stage: string) => void) => {
      onStage?.("session_encryption");
      onStage?.("session_create_rpc");
      return { cookie: "opaque-cookie", expiresAt: new Date(Date.now() + 60_000).toISOString() };
    });
    mocks.keyConfigurationCategory.mockReturnValue("valid_configuration");
  });

  it("authenticates with the internal UUID email, persists only opaque session state, and returns no credentials", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const request = makeRequest();
    const response = await POST(request);
    expect(response.status).toBe(200);
    const responseBody = await response.json();
    expect(responseBody).toEqual({ success: true });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.rpc).toHaveBeenCalledWith("consume_gym_feedback_submission_limit", { p_fingerprint: expect.any(String) });
    expect(mocks.rpc).toHaveBeenCalledWith("resolve_active_gym_member_login", { p_phone_e164: "+919876543210" });
    expect(mocks.signInWithPassword).toHaveBeenCalledWith({ email: memberAuthEmail(memberId), password });
    expect(mocks.createGymMemberSession).toHaveBeenCalledWith(expect.objectContaining({
      memberId,
      authUserId,
      tokens: { accessToken: "private-access", refreshToken: "private-refresh", accessTokenExpiresAt: 1_900_000_000 },
    }), expect.any(Function));
    expect(info).toHaveBeenCalledWith("[member-login] session key validation", {
      stage: "session_key_validation",
      category: "valid_configuration",
    });
    expect(mocks.setCookie).toHaveBeenCalledWith(response, "opaque-cookie", expect.any(String));
    expect(mocks.clearLegacy).toHaveBeenCalledWith(response, request);
    const serialized = JSON.stringify(responseBody);
    expect(serialized).not.toContain("fitnesspointdude.invalid");
    expect(serialized).not.toContain("private-access");
    expect(serialized).not.toContain("private-refresh");
  });

  it("returns the same generic failure for unknown phone, duplicate mapping, and wrong password", async () => {
    mocks.rpc.mockImplementation(async (name: string) => name === "consume_gym_feedback_submission_limit"
      ? { data: [{ allowed: true, retry_after: 0 }], error: null }
      : { data: [], error: null });
    const unknown = await POST(makeRequest());
    expect(unknown.status).toBe(401);
    expect(await unknown.json()).toEqual({ error: genericFailure });
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();

    mocks.rpc.mockImplementation(async (name: string) => name === "consume_gym_feedback_submission_limit"
      ? { data: [{ allowed: true, retry_after: 0 }], error: null }
      : { data: [{ member_id: memberId, auth_user_id: authUserId }, { member_id: "other", auth_user_id: "other" }], error: null });
    expect((await POST(makeRequest())).status).toBe(401);

    mocks.rpc.mockImplementation(async (name: string) => name === "consume_gym_feedback_submission_limit"
      ? { data: [{ allowed: true, retry_after: 0 }], error: null }
      : { data: [{ member_id: memberId, auth_user_id: authUserId }], error: null });
    mocks.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: new Error("invalid credentials") });
    const wrongPassword = await POST(makeRequest());
    expect(wrongPassword.status).toBe(401);
    expect(await wrongPassword.json()).toEqual({ error: genericFailure });
  });

  it("fails closed on rate limit, mismatched Auth link, missing configuration, and storage failure", async () => {
    mocks.rpc.mockImplementation(async (name: string) => name === "consume_gym_feedback_submission_limit"
      ? { data: [{ allowed: false, retry_after: 48 }], error: null }
      : { data: [{ member_id: memberId, auth_user_id: authUserId }], error: null });
    const limited = await POST(makeRequest());
    expect(limited.status).toBe(429);
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();

    mocks.rpc.mockImplementation(async (name: string) => name === "consume_gym_feedback_submission_limit"
      ? { data: [{ allowed: true, retry_after: 0 }], error: null }
      : { data: [{ member_id: memberId, auth_user_id: "88c48f9e-dc48-4cd1-a8eb-5831c3a1d888" }], error: null });
    mocks.signInWithPassword.mockResolvedValue({ data: { user: { id: "another-user" }, session: { access_token: "x" } }, error: null });
    expect((await POST(makeRequest())).status).toBe(401);
    expect(mocks.createGymMemberSession).not.toHaveBeenCalled();

    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    delete process.env.GYM_MEMBER_LOGIN_RATE_LIMIT_SECRET;
    expect((await POST(makeRequest())).status).toBe(503);
    expect(logger).toHaveBeenLastCalledWith("[member-login] service unavailable", {
      stage: "rate_limit_response",
      category: "missing_configuration",
    });
    process.env.GYM_MEMBER_LOGIN_RATE_LIMIT_SECRET = "r".repeat(32);
    mocks.rpc.mockImplementation(async (name: string) => name === "consume_gym_feedback_submission_limit"
      ? { data: [{ allowed: true, retry_after: 0 }], error: null }
      : { data: [{ member_id: memberId, auth_user_id: authUserId }], error: null });
    mocks.signInWithPassword.mockResolvedValue({
      data: { user: { id: authUserId }, session: { access_token: "private-access", refresh_token: "private-refresh", expires_at: 1_900_000_000 } },
      error: null,
    });
    mocks.createGymMemberSession.mockImplementation(async (_input: unknown, onStage?: (stage: string) => void) => {
      onStage?.("session_encryption");
      onStage?.("session_create_rpc");
      throw new Error("private database detail");
    });
    const unavailable = await POST(makeRequest());
    expect(unavailable.status).toBe(503);
    expect(await unavailable.text()).not.toContain("private database detail");
    expect(logger).toHaveBeenLastCalledWith("[member-login] service unavailable", {
      stage: "session_create_rpc",
      category: "exception",
    });
    const diagnosticText = JSON.stringify(logger.mock.calls);
    for (const privateValue of ["+919876543210", password, memberAuthEmail(memberId), "private-access", "private-refresh", "opaque-cookie", "private database detail"]) {
      expect(diagnosticText).not.toContain(privateValue);
    }
  });

  it("labels an unexpected rate-limit response-processing exception accurately", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    const unexpectedResponse = Object.defineProperty({}, "allowed", {
      get() { throw new Error("private response detail"); },
    });
    mocks.rpc.mockResolvedValueOnce({ data: [unexpectedResponse], error: null });

    const response = await POST(makeRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Member sign-in is temporarily unavailable. Please try again later." });
    expect(logger).toHaveBeenLastCalledWith("[member-login] service unavailable", {
      stage: "rate_limit_response",
      category: "exception",
    });
    expect(JSON.stringify(logger.mock.calls)).not.toContain("private response detail");
  });

  it.each([
    "root_key_format_failure",
    "previous_key_format_failure",
    "duplicate_key_identifiers",
  ] as const)("logs safe session key category %s without values", async (category) => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.keyConfigurationCategory.mockReturnValue(category);

    const response = await POST(makeRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Member sign-in is temporarily unavailable. Please try again later." });
    expect(logger).toHaveBeenLastCalledWith("[member-login] service unavailable", {
      stage: "session_key_validation",
      category,
    });
    expect(JSON.stringify(logger.mock.calls)).not.toContain("private response detail");
    expect(mocks.createGymMemberSession).not.toHaveBeenCalled();
  });

  it("reports encryption failures without including exception data", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.createGymMemberSession.mockImplementation(async (_input: unknown, onStage?: (stage: string) => void) => {
      onStage?.("session_encryption");
      throw new Error("private token and key details");
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(503);
    expect(logger).toHaveBeenLastCalledWith("[member-login] service unavailable", {
      stage: "session_encryption",
      category: "exception",
    });
    expect(JSON.stringify(logger.mock.calls)).not.toContain("private token and key details");
  });

  it("distinguishes a false session-create RPC result from an RPC exception", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.createGymMemberSession.mockImplementation(async (_input: unknown, onStage?: (stage: string) => void) => {
      onStage?.("session_create_rpc");
      throw new mocks.CreateRejectedError("private details");
    });

    expect((await POST(makeRequest())).status).toBe(503);
    expect(logger).toHaveBeenLastCalledWith("[member-login] service unavailable", {
      stage: "session_create_rpc",
      category: "returned_false",
    });

    mocks.createGymMemberSession.mockImplementation(async (_input: unknown, onStage?: (stage: string) => void) => {
      onStage?.("session_create_rpc");
      throw new mocks.RpcError("PGRST202", 404);
    });
    expect((await POST(makeRequest())).status).toBe(503);
    expect(logger).toHaveBeenLastCalledWith("[member-login] service unavailable", {
      stage: "session_create_rpc",
      category: "exception",
      code: "PGRST202",
      status: 404,
    });
    expect(JSON.stringify(logger.mock.calls)).not.toContain("private provider detail");
  });

  it("reports cookie setup failure as its own stage", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.setCookie.mockImplementation(() => { throw new Error("private cookie detail"); });

    expect((await POST(makeRequest())).status).toBe(503);
    expect(logger).toHaveBeenLastCalledWith("[member-login] service unavailable", {
      stage: "session_cookie",
      category: "exception",
    });
    expect(JSON.stringify(logger.mock.calls)).not.toContain("private cookie detail");
  });

  it("rejects malformed and cross-origin requests before any RPC", async () => {
    expect((await POST(makeRequest({ phone: "9876543210", password }))).status).toBe(401);
    const request = makeRequest();
    request.headers.set("origin", "https://attacker.example");
    expect((await POST(request)).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
