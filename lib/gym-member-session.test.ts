import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash, createHmac, hkdfSync } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createSupabaseAdminClient: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: mocks.createSupabaseAdminClient,
}));

import {
  claimGymMemberSessionRefresh,
  cleanupExpiredGymMemberSessions,
  confirmGymMemberSessionRefresh,
  createGymMemberSession,
  GymMemberSessionCreateRejectedError,
  GymMemberSessionRpcError,
  decryptGymMemberTokenEnvelope,
  digestGymMemberSessionCookie,
  encryptGymMemberTokenEnvelope,
  generateGymMemberSessionCookie,
  getGymMemberSessionKeyConfigurationCategory,
  markGymMemberSessionRefreshDispatched,
  markGymMemberSessionRefreshUncertain,
  releaseGymMemberSessionRefresh,
  resolveGymMemberSession,
  revokeAllGymMemberSessionsForAuthUser,
  revokeGymMemberSession,
  rotateGymMemberSession,
  validateGymMemberSessionKeyConfiguration,
} from "./gym-member-session";

const ROOT_A = Buffer.alloc(32, 0x5a).toString("base64url");
const ROOT_B = Buffer.alloc(32, 0x2b).toString("base64url");
const MEMBER_ID = "4ec5fd63-ab85-46fc-abc5-5df4c4e014aa";
const AUTH_USER_ID = "44c48f9e-dc48-4cd1-a8eb-5831c3a1d583";
const TOKENS = {
  accessToken: "private-access-token-value",
  refreshToken: "private-refresh-token-value",
  accessTokenExpiresAt: 1_900_000_000,
};

function makeSessionCookie() {
  return Buffer.alloc(32, 0x11).toString("base64url");
}

function byteaBytes(value: string) {
  return Buffer.from(value.slice(2), "hex");
}

describe("server-side gym member session primitives", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GYM_MEMBER_SESSION_ROOT_SECRET = ROOT_A;
    delete process.env.GYM_MEMBER_SESSION_PREVIOUS_ROOT_SECRETS;
    mocks.createSupabaseAdminClient.mockReturnValue({ rpc: mocks.rpc });
  });

  it("keeps service-role access server-only and limited to session RPC calls", () => {
    const source = readFileSync(resolve(process.cwd(), "lib/gym-member-session.ts"), "utf8");
    expect(source.startsWith('import "server-only";')).toBe(true);
    expect(source).toContain("client.rpc(name, args)");
    expect(source).not.toContain("client.from(");
    expect(source).not.toContain("NEXT_PUBLIC_");
    expect(source).not.toContain("console.log");
    expect(source).not.toContain("console.warn");
    expect(source).not.toContain("console.error");
  });

  it("generates an opaque 256-bit cookie and a stable keyed lookup digest", () => {
    const cookie = generateGymMemberSessionCookie();
    expect(cookie).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(cookie, "base64url")).toHaveLength(32);
    const digest = digestGymMemberSessionCookie(cookie);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digestGymMemberSessionCookie(cookie)).toBe(digest);
    expect(digest).not.toBe(createHash("sha256").update(cookie).digest("hex"));
    expect(() => digestGymMemberSessionCookie("not-a-cookie")).toThrow("Invalid member session cookie.");
  });

  it("encrypts and decrypts a versioned AES-256-GCM token envelope", () => {
    const envelope = encryptGymMemberTokenEnvelope(TOKENS);
    const bytes = byteaBytes(envelope);
    expect(envelope.startsWith("\\x")).toBe(true);
    expect(bytes.subarray(0, 4).toString("ascii")).toBe("FPMS");
    expect(bytes[4]).toBe(1);
    expect(decryptGymMemberTokenEnvelope(envelope)).toEqual(TOKENS);
    expect(envelope).not.toContain(TOKENS.accessToken);
    expect(envelope).not.toContain(TOKENS.refreshToken);
  });

  it("uses separate HKDF contexts for HMAC lookup and encryption keys", () => {
    const root = Buffer.from(ROOT_A, "base64url");
    const salt = Buffer.from("fitness-point-dude/gym-member-session/root/v1");
    const encKey = Buffer.from(hkdfSync(
      "sha256", root, salt, Buffer.from("fitness-point-dude/gym-member-session/aes-256-gcm/v1"), 32,
    ));
    const hmacKey = Buffer.from(hkdfSync(
      "sha256", root, salt, Buffer.from("fitness-point-dude/gym-member-session/cookie-hmac-sha256/v1"), 32,
    ));
    expect(encKey.equals(hmacKey)).toBe(false);
    const cookie = makeSessionCookie();
    expect(digestGymMemberSessionCookie(cookie)).toBe(createHmac("sha256", hmacKey).update(cookie).digest("hex"));
    root.fill(0);
    encKey.fill(0);
    hmacKey.fill(0);
  });

  it("rejects tampered ciphertext and decrypts valid data with a previous rotation key", () => {
    process.env.GYM_MEMBER_SESSION_ROOT_SECRET = ROOT_B;
    const encryptedWithPrevious = encryptGymMemberTokenEnvelope(TOKENS);
    const tampered = byteaBytes(encryptedWithPrevious);
    tampered[tampered.length - 1] ^= 1;
    expect(decryptGymMemberTokenEnvelope("\\x" + tampered.toString("hex"))).toBeNull();

    process.env.GYM_MEMBER_SESSION_ROOT_SECRET = ROOT_A;
    process.env.GYM_MEMBER_SESSION_PREVIOUS_ROOT_SECRETS = ROOT_B;
    expect(decryptGymMemberTokenEnvelope(encryptedWithPrevious)).toEqual(TOKENS);
    delete process.env.GYM_MEMBER_SESSION_PREVIOUS_ROOT_SECRETS;
    expect(decryptGymMemberTokenEnvelope(encryptedWithPrevious)).toBeNull();
  });

  it("fails closed for missing, malformed, or duplicate root-secret configuration", () => {
    delete process.env.GYM_MEMBER_SESSION_ROOT_SECRET;
    expect(() => generateGymMemberSessionCookie()).toThrow("Member session cryptography is not configured correctly.");

    process.env.GYM_MEMBER_SESSION_ROOT_SECRET = "too-short";
    expect(() => encryptGymMemberTokenEnvelope(TOKENS)).toThrow("Member session cryptography is not configured correctly.");

    process.env.GYM_MEMBER_SESSION_ROOT_SECRET = ROOT_A;
    process.env.GYM_MEMBER_SESSION_PREVIOUS_ROOT_SECRETS = "bad-key";
    expect(() => digestGymMemberSessionCookie(makeSessionCookie())).toThrow("Member session cryptography is not configured correctly.");
    process.env.GYM_MEMBER_SESSION_PREVIOUS_ROOT_SECRETS = ROOT_A;
    expect(() => digestGymMemberSessionCookie(makeSessionCookie())).toThrow("Member session cryptography is not configured correctly.");
  });

  it("returns fixed categories for current and previous key-ring validation outcomes", () => {
    expect(validateGymMemberSessionKeyConfiguration()).toBe(true);
    expect(getGymMemberSessionKeyConfigurationCategory()).toBe("valid_configuration");
    process.env.GYM_MEMBER_SESSION_PREVIOUS_ROOT_SECRETS = `${ROOT_B},${ROOT_A}`;
    expect(validateGymMemberSessionKeyConfiguration()).toBe(false);
    expect(getGymMemberSessionKeyConfigurationCategory()).toBe("duplicate_key_identifiers");
    process.env.GYM_MEMBER_SESSION_PREVIOUS_ROOT_SECRETS = ROOT_B;
    expect(validateGymMemberSessionKeyConfiguration()).toBe(true);
    expect(getGymMemberSessionKeyConfigurationCategory()).toBe("valid_configuration");
    process.env.GYM_MEMBER_SESSION_PREVIOUS_ROOT_SECRETS = `${ROOT_B}, ${ROOT_A}`;
    expect(validateGymMemberSessionKeyConfiguration()).toBe(false);
    expect(getGymMemberSessionKeyConfigurationCategory()).toBe("previous_key_format_failure");
    process.env.GYM_MEMBER_SESSION_PREVIOUS_ROOT_SECRETS = "bad-key";
    expect(getGymMemberSessionKeyConfigurationCategory()).toBe("previous_key_format_failure");
    process.env.GYM_MEMBER_SESSION_PREVIOUS_ROOT_SECRETS = ROOT_B.slice(0, 38);
    expect(getGymMemberSessionKeyConfigurationCategory()).toBe("previous_key_format_failure");
    delete process.env.GYM_MEMBER_SESSION_PREVIOUS_ROOT_SECRETS;
    process.env.GYM_MEMBER_SESSION_ROOT_SECRET = "malformed";
    expect(getGymMemberSessionKeyConfigurationCategory()).toBe("root_key_format_failure");
    delete process.env.GYM_MEMBER_SESSION_ROOT_SECRET;
    expect(getGymMemberSessionKeyConfigurationCategory()).toBe("root_key_format_failure");
  });

  it("creates a session using only a digest and ciphertext in the database payload", async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    const stages: string[] = [];
    const result = await createGymMemberSession({
      memberId: MEMBER_ID,
      authUserId: AUTH_USER_ID,
      expiresAt: new Date(Date.now() + 60_000),
      tokens: TOKENS,
    }, (stage) => stages.push(stage));
    expect(stages).toEqual(["session_encryption", "session_create_rpc"]);
    const [name, args] = mocks.rpc.mock.calls[0] as [string, Record<string, unknown>];
    expect(name).toBe("create_gym_member_session");
    expect(args.p_session_digest).toMatch(/^[0-9a-f]{64}$/);
    expect(args.p_session_digest).not.toBe(result.cookie);
    expect(args.p_encrypted_token_envelope).toMatch(/^\\x[0-9a-f]+$/);
    const payload = JSON.stringify(args);
    expect(payload).not.toContain(result.cookie);
    expect(payload).not.toContain(TOKENS.accessToken);
    expect(payload).not.toContain(TOKENS.refreshToken);
    expect(JSON.stringify(result)).not.toContain(result.cookie);
  });

  it("resolves one valid row in memory and fails closed for expired or ambiguous rows", async () => {
    const envelope = encryptGymMemberTokenEnvelope(TOKENS);
    const row = {
      member_id: MEMBER_ID,
      auth_user_id: AUTH_USER_ID,
      encrypted_token_envelope: envelope,
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      token_version: 3,
    };
    mocks.rpc.mockResolvedValue({ data: [row], error: null });
    const cookie = makeSessionCookie();
    const resolved = await resolveGymMemberSession(cookie);
    expect(resolved).toMatchObject({
      memberId: MEMBER_ID,
      authUserId: AUTH_USER_ID,
      expiresAt: expect.any(String),
      tokenVersion: 3,
    });
    expect(resolved?.tokens).toEqual(TOKENS);
    expect(JSON.stringify(resolved)).not.toContain(TOKENS.accessToken);
    expect(JSON.stringify(resolved)).not.toContain(TOKENS.refreshToken);
    expect(JSON.stringify(mocks.rpc.mock.calls[0][1])).not.toContain(cookie);

    mocks.rpc.mockResolvedValue({ data: [{ ...row, expires_at: new Date(Date.now() - 1000).toISOString() }], error: null });
    expect(await resolveGymMemberSession(cookie)).toBeNull();
    mocks.rpc.mockResolvedValue({ data: [row, row], error: null });
    expect(await resolveGymMemberSession(cookie)).toBeNull();
  });

  it("allows only the current lease claimant to release or rotate after lease takeover", async () => {
    const cookie = makeSessionCookie();
    let activeLeaseId: string | null = null;
    let leaseExpiresAt = 0;
    let tokenVersion = 7;

    mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
      if (name === "claim_gym_member_session_refresh") {
        if (Number(args.p_expected_token_version) !== tokenVersion || leaseExpiresAt > Date.now()) {
          return { data: false, error: null };
        }
        activeLeaseId = String(args.p_lease_id);
        leaseExpiresAt = Date.now() + Number(args.p_lease_seconds) * 1000;
        return { data: true, error: null };
      }

      if (name === "release_gym_member_session_refresh") {
        if (args.p_lease_id !== activeLeaseId || Number(args.p_expected_token_version) !== tokenVersion || leaseExpiresAt <= Date.now()) {
          return { data: false, error: null };
        }
        activeLeaseId = null;
        leaseExpiresAt = 0;
        return { data: true, error: null };
      }

      if (name === "rotate_gym_member_session") {
        if (args.p_lease_id !== activeLeaseId || Number(args.p_expected_token_version) !== tokenVersion || leaseExpiresAt <= Date.now()) {
          return { data: false, error: null };
        }
        tokenVersion += 1;
        activeLeaseId = null;
        leaseExpiresAt = 0;
        return { data: true, error: null };
      }

      return { data: null, error: new Error("Unexpected RPC") };
    });

    const firstLeaseId = await claimGymMemberSessionRefresh(cookie, tokenVersion, 5);
    expect(firstLeaseId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(activeLeaseId).toBe(firstLeaseId);

    // Model the first lease expiring before its slow refresh request completes.
    leaseExpiresAt = 0;
    const replacementLeaseId = await claimGymMemberSessionRefresh(cookie, tokenVersion, 5);
    expect(replacementLeaseId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(replacementLeaseId).not.toBe(firstLeaseId);
    expect(activeLeaseId).toBe(replacementLeaseId);

    expect(await releaseGymMemberSessionRefresh(cookie, tokenVersion, firstLeaseId!)).toBe(false);
    expect(await rotateGymMemberSession(cookie, tokenVersion, firstLeaseId!, TOKENS)).toBe(false);
    expect(activeLeaseId).toBe(replacementLeaseId);

    expect(await rotateGymMemberSession(cookie, tokenVersion, replacementLeaseId!, TOKENS)).toBe(true);
    expect(tokenVersion).toBe(8);
    expect(activeLeaseId).toBeNull();
  });

  it("parses and resolves valid encrypted envelopes larger than 8,192 bytes", async () => {
    const largeTokens = {
      ...TOKENS,
      accessToken: `a${"x".repeat(6_999)}`,
      refreshToken: `r${"y".repeat(1_999)}`,
    };
    const envelope = encryptGymMemberTokenEnvelope(largeTokens);
    expect(byteaBytes(envelope).length).toBeGreaterThan(8_192);
    expect(byteaBytes(envelope).length).toBeLessThanOrEqual(16_384);

    mocks.rpc.mockResolvedValue({
      data: [{
        member_id: MEMBER_ID,
        auth_user_id: AUTH_USER_ID,
        encrypted_token_envelope: envelope,
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        token_version: 0,
      }],
      error: null,
    });
    const resolved = await resolveGymMemberSession(makeSessionCookie());
    expect(resolved?.tokens).toEqual(largeTokens);
  });

  it("matches migration RPC argument names for rotation, lease, revoke, revoke-all and cleanup", async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: 2, error: null })
      .mockResolvedValueOnce({ data: 500, error: null });
    const cookie = makeSessionCookie();
    const digest = digestGymMemberSessionCookie(cookie);
    const leaseId = await claimGymMemberSessionRefresh(cookie, 4, 15);
    expect(leaseId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(mocks.rpc.mock.calls[0]).toEqual(["claim_gym_member_session_refresh", {
      p_session_digest: digest, p_expected_token_version: 4, p_lease_id: leaseId, p_lease_seconds: 15,
    }]);
    expect(await rotateGymMemberSession(cookie, 4, leaseId!, TOKENS)).toBe(true);
    expect(mocks.rpc.mock.calls[1][0]).toBe("rotate_gym_member_session");
    expect(mocks.rpc.mock.calls[1][1]).toMatchObject({
      p_session_digest: digest,
      p_expected_token_version: 4,
      p_lease_id: leaseId,
    });
    const releaseLeaseId = await claimGymMemberSessionRefresh(cookie, 4, 15);
    expect(releaseLeaseId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(mocks.rpc.mock.calls[2][1]).toMatchObject({ p_lease_id: releaseLeaseId });
    expect(await releaseGymMemberSessionRefresh(cookie, 4, releaseLeaseId!)).toBe(true);
    expect(mocks.rpc.mock.calls[3]).toEqual(["release_gym_member_session_refresh", {
      p_session_digest: digest, p_expected_token_version: 4, p_lease_id: releaseLeaseId,
    }]);
    expect(await revokeGymMemberSession(cookie)).toBe(true);
    expect(mocks.rpc.mock.calls[4]).toEqual(["revoke_gym_member_session", { p_session_digest: digest }]);
    expect(await revokeAllGymMemberSessionsForAuthUser(AUTH_USER_ID)).toBe(2);
    expect(mocks.rpc.mock.calls[5]).toEqual(["revoke_all_gym_member_sessions_for_auth_user", { p_auth_user_id: AUTH_USER_ID }]);
    expect(await cleanupExpiredGymMemberSessions()).toBe(500);
    expect(mocks.rpc.mock.calls[6]).toEqual(["cleanup_expired_gym_member_sessions", undefined]);
  });

  it("marks only the expected token version and exact refresh lease uncertain", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: true, error: null });
    const cookie = makeSessionCookie();
    const leaseId = "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a";

    expect(await markGymMemberSessionRefreshUncertain(cookie, 4, leaseId)).toBe(true);
    expect(mocks.rpc).toHaveBeenCalledWith("mark_gym_member_session_refresh_uncertain", {
      p_session_digest: digestGymMemberSessionCookie(cookie),
      p_expected_token_version: 4,
      p_lease_id: leaseId,
    });

    expect(await markGymMemberSessionRefreshUncertain(cookie, 4, "not-a-uuid")).toBe(false);
    expect(mocks.rpc).toHaveBeenCalledOnce();
  });

  it("marks dispatch only for the exact token version and lease claim", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: true, error: null });
    const cookie = makeSessionCookie();
    const leaseId = "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a";
    expect(await markGymMemberSessionRefreshDispatched(cookie, 4, leaseId)).toBe(true);
    expect(mocks.rpc).toHaveBeenCalledWith("mark_gym_member_session_refresh_dispatched", {
      p_session_digest: digestGymMemberSessionCookie(cookie),
      p_expected_token_version: 4,
      p_lease_id: leaseId,
    });
  });

  it("fails closed when the database refuses a refresh claim after an uncertain outcome", async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: false, error: null });
    const cookie = makeSessionCookie();
    const leaseId = "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a";

    expect(await markGymMemberSessionRefreshUncertain(cookie, 4, leaseId)).toBe(true);
    expect(await claimGymMemberSessionRefresh(cookie, 4, 15)).toBeNull();
    expect(mocks.rpc.mock.calls[1][0]).toBe("claim_gym_member_session_refresh");
  });

  it("confirms only the exact committed token version and rotation claim", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: true, error: null });
    const cookie = makeSessionCookie();
    const leaseId = "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a";

    expect(await confirmGymMemberSessionRefresh(cookie, 5, leaseId)).toBe(true);
    expect(mocks.rpc).toHaveBeenCalledWith("confirm_gym_member_session_refresh", {
      p_session_digest: digestGymMemberSessionCookie(cookie),
      p_expected_token_version: 5,
      p_lease_id: leaseId,
    });
  });

  it("fails closed on storage errors or refused session creation", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: false, error: null });
    await expect(createGymMemberSession({
      memberId: MEMBER_ID,
      authUserId: AUTH_USER_ID,
      expiresAt: new Date(Date.now() + 60_000),
      tokens: TOKENS,
    })).rejects.toBeInstanceOf(GymMemberSessionCreateRejectedError);

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "PGRST202", status: 404, message: "private database detail" },
    });
    await expect(createGymMemberSession({
      memberId: MEMBER_ID,
      authUserId: AUTH_USER_ID,
      expiresAt: new Date(Date.now() + 60_000),
      tokens: TOKENS,
    })).rejects.toMatchObject({
      name: "GymMemberSessionRpcError",
      code: "PGRST202",
      status: 404,
      message: "Member session storage is unavailable.",
    });

    mocks.rpc.mockResolvedValueOnce({ data: null, error: new Error("private database detail") });
    await expect(resolveGymMemberSession(makeSessionCookie())).rejects.toThrow("Member session storage is unavailable.");
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toContain("private database detail");
    expect(new GymMemberSessionRpcError({ code: "unsafe secret text", status: 700 }).code).toBeUndefined();
    expect(new GymMemberSessionRpcError({ code: "unsafe secret text", status: 700 }).status).toBeUndefined();
  });
});
