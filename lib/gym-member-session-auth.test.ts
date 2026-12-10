import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  createClient: vi.fn(),
  getSupabaseConfig: vi.fn(),
  resolve: vi.fn(),
  claim: vi.fn(),
  dispatch: vi.fn(),
  confirm: vi.fn(),
  markUncertain: vi.fn(),
  rotate: vi.fn(),
  release: vi.fn(),
  revoke: vi.fn(),
  getUser: vi.fn(),
  profile: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: mocks.cookies }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/supabase/config", () => ({ getSupabaseConfig: mocks.getSupabaseConfig }));
vi.mock("@/lib/gym-management", () => ({ getIndiaDate: () => "2026-12-07" }));
vi.mock("@/lib/gym-member-session", () => ({
  claimGymMemberSessionRefresh: mocks.claim,
  markGymMemberSessionRefreshDispatched: mocks.dispatch,
  confirmGymMemberSessionRefresh: mocks.confirm,
  markGymMemberSessionRefreshUncertain: mocks.markUncertain,
  releaseGymMemberSessionRefresh: mocks.release,
  revokeGymMemberSession: mocks.revoke,
  resolveGymMemberSession: mocks.resolve,
  rotateGymMemberSession: mocks.rotate,
}));

import { createGymMemberRefreshFetch, getGymMemberAuthContext } from "./gym-member-session-auth";

const memberId = "4ec5fd63-ab85-46fc-abc5-5df4c4e014aa";
const authUserId = "44c48f9e-dc48-4cd1-a8eb-5831c3a1d583";
const activeProfile = {
  id: memberId, member_code: "FPD-123", full_name: "Member", phone_e164: "+919876543210",
  email: null, birth_date: null, membership_plan: "Monthly", membership_start: null,
  membership_end: null, status: "active", profile_photo_path: null,
};
function session(tokenVersion = 2, expiresAt = Math.floor(Date.now() / 1000) + 3600, accessToken = "private-access") {
  return {
    memberId,
    authUserId,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    tokenVersion,
    tokens: { accessToken, refreshToken: "private-refresh", accessTokenExpiresAt: expiresAt },
  };
}

describe("server-side member session authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cookies.mockResolvedValue({ get: () => ({ value: "opaque-cookie" }) });
    mocks.getSupabaseConfig.mockReturnValue({ url: "https://project.supabase.co", publishableKey: "public-key" });
    mocks.createClient.mockImplementation((_url: string, _key: string, options: { global?: { headers?: unknown; fetch?: typeof fetch } }) =>
      options.global?.headers
        ? { auth: { getUser: mocks.getUser }, rpc: mocks.profile }
        : { auth: { refreshSession: mocks.refresh } });
    mocks.getUser.mockResolvedValue({ data: { user: { id: authUserId } }, error: null });
    mocks.profile.mockResolvedValue({ data: activeProfile, error: null });
    mocks.claim.mockResolvedValue(null);
    mocks.dispatch.mockResolvedValue(true);
    mocks.confirm.mockResolvedValue(true);
    mocks.markUncertain.mockResolvedValue(true);
    mocks.revoke.mockResolvedValue(true);
    mocks.release.mockResolvedValue(true);
  });

  it("resolves the opaque cookie and requires a matching Auth user and active linked profile", async () => {
    mocks.resolve.mockResolvedValue(session());
    const context = await getGymMemberAuthContext();
    expect(context?.member.id).toBe(memberId);
    expect(context?.authUserId).toBe(authUserId);
    expect(mocks.getUser).toHaveBeenCalledWith("private-access");
    expect(mocks.profile).toHaveBeenCalledWith("gym_member_profile");
  });

  it("fails closed for absent, mismatched, or inactive session identity", async () => {
    mocks.resolve.mockResolvedValue(null);
    expect(await getGymMemberAuthContext()).toBeNull();

    mocks.resolve.mockResolvedValue(session());
    mocks.getUser.mockResolvedValue({ data: { user: { id: "88c48f9e-dc48-4cd1-a8eb-5831c3a1d888" } }, error: null });
    expect(await getGymMemberAuthContext()).toBeNull();

    mocks.getUser.mockResolvedValue({ data: { user: { id: authUserId } }, error: null });
    mocks.profile.mockResolvedValue({ data: { ...activeProfile, status: "inactive" }, error: null });
    expect(await getGymMemberAuthContext()).toBeNull();
  });

  it("refreshes only under the database lease and rotates with the exact claim ID", async () => {
    const previous = session(2, Math.floor(Date.now() / 1000) + 10);
    const rotatedSession = session(3, Math.floor(Date.now() / 1000) + 3600, "new-private-access");
    mocks.resolve.mockResolvedValueOnce(previous);
    mocks.claim.mockResolvedValue("c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    mocks.refresh.mockResolvedValue({
      data: { user: { id: authUserId }, session: { access_token: "new-private-access", refresh_token: "new-private-refresh", expires_at: rotatedSession.tokens.accessTokenExpiresAt } },
      error: null,
    });
    mocks.rotate.mockResolvedValue(true);

    const context = await getGymMemberAuthContext();
    expect(context?.session.tokenVersion).toBe(3);
    expect(mocks.claim).toHaveBeenCalledWith("opaque-cookie", 2, 20);
    expect(mocks.rotate).toHaveBeenCalledWith("opaque-cookie", 2, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a", {
      accessToken: "new-private-access",
      refreshToken: "new-private-refresh",
      accessTokenExpiresAt: rotatedSession.tokens.accessTokenExpiresAt,
    });
    expect(mocks.confirm).toHaveBeenCalledWith("opaque-cookie", 3, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    expect(mocks.dispatch).toHaveBeenCalledWith("opaque-cookie", 2, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    expect(mocks.dispatch.mock.invocationCallOrder[0]).toBeLessThan(mocks.refresh.mock.invocationCallOrder[0]);
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("bounds the refresh fetch before the lease deadline and aborts the request", async () => {
    vi.useFakeTimers();
    let capturedSignal: AbortSignal | undefined;
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
      capturedSignal = init?.signal as AbortSignal;
      return new Promise<Response>(() => {});
    });
    try {
      const fetcher = createGymMemberRefreshFetch(100);
      const pending = fetcher("https://refresh.test.invalid/auth/v1/token", {}).catch(error => error as Error);
      await vi.advanceTimersByTimeAsync(100);
      const result = await pending;
      expect(result).toBeInstanceOf(Error);
      expect((result as Error).message).toContain("timed out");
      expect(capturedSignal?.aborted).toBe(true);
    } finally {
      spy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("releases only a lease whose Auth request was never dispatched", async () => {
    const previous = session(2, Math.floor(Date.now() / 1000) + 10);
    mocks.resolve.mockResolvedValue(previous);
    mocks.claim.mockResolvedValue("c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    mocks.getSupabaseConfig.mockImplementation(() => { throw new Error("private config detail"); });

    expect(await getGymMemberAuthContext()).toBeNull();
    expect(mocks.release).toHaveBeenCalledWith("opaque-cookie", 2, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(mocks.revoke).not.toHaveBeenCalled();
  });

  it("does not send Auth refresh when dispatch-start is refused", async () => {
    mocks.resolve.mockResolvedValue(session(2, Math.floor(Date.now() / 1000) + 10));
    mocks.claim.mockResolvedValue("c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    mocks.dispatch.mockResolvedValue(false);

    expect(await getGymMemberAuthContext()).toBeNull();
    expect(mocks.dispatch).toHaveBeenCalledWith("opaque-cookie", 2, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledWith("opaque-cookie", 2, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
  });

  it("durably denies an exact claim when dispatch-start storage has an uncertain result", async () => {
    mocks.resolve.mockResolvedValue(session(2, Math.floor(Date.now() / 1000) + 10));
    mocks.claim.mockResolvedValue("c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    mocks.dispatch.mockRejectedValue(new Error("database response unavailable"));

    expect(await getGymMemberAuthContext()).toBeNull();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.markUncertain).toHaveBeenCalledWith("opaque-cookie", 2, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    expect(mocks.revoke).toHaveBeenCalledWith("opaque-cookie");
    expect(mocks.release).toHaveBeenCalledWith("opaque-cookie", 2, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
  });

  it("conditionally releases after a failed dispatch-start recheck when no marker exists", async () => {
    mocks.resolve.mockResolvedValue(session(2, Math.floor(Date.now() / 1000) + 10));
    mocks.claim.mockResolvedValue("c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    mocks.dispatch.mockRejectedValue(new Error("response lost before commit"));
    mocks.markUncertain.mockResolvedValue(false);

    expect(await getGymMemberAuthContext()).toBeNull();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.markUncertain).toHaveBeenCalledWith("opaque-cookie", 2, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    expect(mocks.revoke).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledWith("opaque-cookie", 2, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
  });

  it("times out the complete Auth refresh operation and durably denies its exact session generation", async () => {
    vi.useFakeTimers();
    try {
      mocks.resolve.mockResolvedValue(session(2, Math.floor(Date.now() / 1000) + 10));
      mocks.claim.mockResolvedValue("c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
      mocks.refresh.mockImplementation(() => new Promise(() => {}));

      const pending = getGymMemberAuthContext();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await pending).toBeNull();
      expect(mocks.markUncertain).toHaveBeenCalledWith("opaque-cookie", 2, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
      expect(mocks.revoke).toHaveBeenCalledWith("opaque-cookie");
      expect(mocks.rotate).not.toHaveBeenCalled();
      expect(mocks.release).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("durably denies and then revokes after an uncertain Auth refresh outcome", async () => {
    const previous = session(2, Math.floor(Date.now() / 1000) + 10);
    mocks.resolve.mockResolvedValue(previous);
    mocks.claim.mockResolvedValue("c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    mocks.refresh.mockRejectedValue(new Error("refresh request timed out"));

    expect(await getGymMemberAuthContext()).toBeNull();
    expect(mocks.markUncertain).toHaveBeenCalledWith("opaque-cookie", 2, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    expect(mocks.revoke).toHaveBeenCalledWith("opaque-cookie");
    expect(mocks.rotate).not.toHaveBeenCalled();
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("keeps the durable denial when best-effort revoke fails and later resolve and claim are denied", async () => {
    const previous = session(2, Math.floor(Date.now() / 1000) + 10);
    let denied = false;
    mocks.resolve.mockImplementation(async () => denied ? null : previous);
    mocks.claim.mockResolvedValue("c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    mocks.refresh.mockRejectedValue(new Error("uncertain refresh outcome"));
    mocks.markUncertain.mockImplementation(async () => { denied = true; return true; });
    mocks.revoke.mockRejectedValue(new Error("storage unavailable"));

    expect(await getGymMemberAuthContext()).toBeNull();
    expect(mocks.markUncertain).toHaveBeenCalledWith("opaque-cookie", 2, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    expect(mocks.revoke).toHaveBeenCalledOnce();
    expect(await getGymMemberAuthContext()).toBeNull();
    expect(mocks.resolve).toHaveBeenCalledTimes(2);
    // A denied resolution prevents the application from attempting a new claim.
    expect(mocks.claim).toHaveBeenCalledOnce();
    expect(mocks.rotate).not.toHaveBeenCalled();
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("does not revoke or alter a replacement generation when the stale claim cannot mark it", async () => {
    const previous = session(2, Math.floor(Date.now() / 1000) + 10);
    mocks.resolve.mockResolvedValue(previous);
    mocks.claim.mockResolvedValue("c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    mocks.refresh.mockRejectedValue(new Error("uncertain refresh outcome"));
    mocks.markUncertain.mockResolvedValue(false);

    expect(await getGymMemberAuthContext()).toBeNull();
    expect(mocks.markUncertain).toHaveBeenCalledWith("opaque-cookie", 2, "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a");
    expect(mocks.revoke).not.toHaveBeenCalled();
    expect(mocks.release).not.toHaveBeenCalled();
    expect(mocks.rotate).not.toHaveBeenCalled();
  });

  it("marks a committed rotation unusable when the rotation RPC response is lost", async () => {
    const previous = session(2, Math.floor(Date.now() / 1000) + 10);
    const leaseId = "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a";
    let rotationCommitted = false;
    let denied = false;
    mocks.resolve.mockImplementation(async () => denied ? null : previous);
    mocks.claim.mockResolvedValue(leaseId);
    mocks.refresh.mockResolvedValue({
      data: { user: { id: authUserId }, session: { access_token: "new-access", refresh_token: "new-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600 } },
      error: null,
    });
    mocks.rotate.mockImplementation(async () => {
      rotationCommitted = true;
      throw new Error("response lost after commit");
    });
    mocks.markUncertain.mockImplementation(async () => {
      if (rotationCommitted) denied = true;
      return denied;
    });

    expect(await getGymMemberAuthContext()).toBeNull();
    expect(rotationCommitted).toBe(true);
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.markUncertain).toHaveBeenCalledWith("opaque-cookie", 2, leaseId);
    expect(mocks.revoke).toHaveBeenCalledWith("opaque-cookie");
    expect(await getGymMemberAuthContext()).toBeNull();
    expect(mocks.claim).toHaveBeenCalledOnce();
  });

  it("fails closed if rotation confirmation is lost and marks only its own rotated generation", async () => {
    const previous = session(2, Math.floor(Date.now() / 1000) + 10);
    const leaseId = "c8347aaf-3bad-4b88-9c0f-6d5db2e7625a";
    mocks.resolve.mockResolvedValue(previous);
    mocks.claim.mockResolvedValue(leaseId);
    mocks.refresh.mockResolvedValue({
      data: { user: { id: authUserId }, session: { access_token: "new-access", refresh_token: "new-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600 } },
      error: null,
    });
    mocks.rotate.mockResolvedValue(true);
    mocks.confirm.mockRejectedValue(new Error("confirmation response lost"));

    expect(await getGymMemberAuthContext()).toBeNull();
    expect(mocks.confirm).toHaveBeenCalledWith("opaque-cookie", 3, leaseId);
    expect(mocks.markUncertain).toHaveBeenCalledWith("opaque-cookie", 2, leaseId);
    expect(mocks.revoke).toHaveBeenCalledWith("opaque-cookie");
  });
});
