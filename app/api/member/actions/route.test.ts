import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getContext: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
  setSession: vi.fn(),
  updateUser: vi.fn(),
  revokeAll: vi.fn(),
  clearSessionCookie: vi.fn(),
}));
vi.mock("@/lib/gym-member-session-auth", () => ({ getGymMemberAuthContext: mocks.getContext }));
vi.mock("@/lib/gym-management", () => ({ getIndiaDate: () => "2026-12-07" }));
vi.mock("@/lib/gym-member-session", () => ({ revokeAllGymMemberSessionsForAuthUser: mocks.revokeAll }));
vi.mock("@/lib/gym-member-session-cookie", () => ({ clearGymMemberSessionCookie: mocks.clearSessionCookie }));

import { POST } from "./route";

const memberId = "4ec5fd63-ab85-46fc-abc5-5df4c4e014aa";
const authUserId = "44c48f9e-dc48-4cd1-a8eb-5831c3a1d583";
const session = { tokens: { accessToken: "private-access", refreshToken: "private-refresh", accessTokenExpiresAt: 1_900_000_000 } };
const member = { id: memberId, status: "active" };

function makeRequest(body: unknown, cookie = "gym_member_session=opaque-value") {
  return new Request("https://fitnesspointdude.com/api/member/actions", {
    method: "POST",
    headers: { origin: "https://fitnesspointdude.com", "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
}

describe("protected member actions API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.APP_URL = "https://fitnesspointdude.com";
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    mocks.from.mockReturnValue({ insert: vi.fn().mockResolvedValue({ error: null }) });
    mocks.setSession.mockResolvedValue({ data: { user: { id: authUserId } }, error: null });
    mocks.updateUser.mockResolvedValue({ error: null });
    mocks.revokeAll.mockResolvedValue(1);
    mocks.getContext.mockResolvedValue({
      member,
      authUserId,
      session,
      supabase: { from: mocks.from, rpc: mocks.rpc, auth: { setSession: mocks.setSession, updateUser: mocks.updateUser } },
    });
  });

  it("rejects unauthenticated requests before data operations", async () => {
    mocks.getContext.mockResolvedValue(null);
    const response = await POST(makeRequest({ action: "submit-score", exercise: "deadlift", scoreKg: 200 }));
    expect(response.status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("derives member and submitter IDs from the server session", async () => {
    const query = { insert: vi.fn().mockResolvedValue({ error: null }) };
    mocks.from.mockReturnValue(query);
    const response = await POST(makeRequest({ action: "submit-score", exercise: "deadlift", scoreKg: 200 }));
    expect(response.status).toBe(200);
    expect(mocks.from).toHaveBeenCalledWith("gym_workout_scores");
    expect(query.insert).toHaveBeenCalledWith(expect.objectContaining({
      member_id: memberId,
      submitted_by: authUserId,
      exercise: "deadlift",
      score_kg: 200,
      recorded_on: "2026-12-07",
    }));
    expect(JSON.stringify(await response.json())).not.toContain("private-access");
  });

  it("routes attendance, consent, challenge progress, and password change through the authenticated server client", async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    expect((await POST(makeRequest({ action: "attendance-request", locationAccuracyM: 12.5 }))).status).toBe(200);
    expect(mocks.from).toHaveBeenCalledWith("gym_attendance_verification_requests");

    expect((await POST(makeRequest({ action: "score-consent", scoreId: "d8a27f20-912f-4c8d-a73e-2865aa2fc033", consent: true }))).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("set_gym_score_public_consent", { p_score_id: "d8a27f20-912f-4c8d-a73e-2865aa2fc033", p_consent: true });

    expect((await POST(makeRequest({ action: "challenge-progress", participantId: "d8a27f20-912f-4c8d-a73e-2865aa2fc033", progress: "Week one" }))).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("update_gym_challenge_progress", { p_participant_id: "d8a27f20-912f-4c8d-a73e-2865aa2fc033", p_progress: "Week one" });

    expect((await POST(makeRequest({ action: "change-password", password: "a-new-private-password" }))).status).toBe(200);
    expect(mocks.setSession).toHaveBeenCalledWith({ access_token: "private-access", refresh_token: "private-refresh" });
    expect(mocks.updateUser).toHaveBeenCalledWith({ password: "a-new-private-password" });
    expect(mocks.revokeAll).toHaveBeenCalledWith(authUserId);
    expect(mocks.clearSessionCookie).toHaveBeenCalled();
  });

  it("creates challenge join requests using the member-authenticated RPC and never client-supplied identity", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ request_id: "a5c68336-e5c5-4837-a91d-006bcce42e47", request_status: "pending" }], error: null });
    const response = await POST(makeRequest({ action: "challenge-join", challengeId: "d8a27f20-912f-4c8d-a73e-2865aa2fc033" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, requestStatus: "pending" });
    expect(mocks.rpc).toHaveBeenCalledWith("request_gym_challenge_join", { p_challenge_id: "d8a27f20-912f-4c8d-a73e-2865aa2fc033" });
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("does not create a request without the opaque member session or after RPC failure", async () => {
    mocks.getContext.mockResolvedValueOnce(null);
    const unauthenticated = await POST(makeRequest({ action: "challenge-join", challengeId: "d8a27f20-912f-4c8d-a73e-2865aa2fc033" }));
    expect(unauthenticated.status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();

    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    const denied = await POST(makeRequest({ action: "challenge-join", challengeId: "d8a27f20-912f-4c8d-a73e-2865aa2fc033" }));
    expect(denied.status).toBe(403);
    expect((await denied.json()).error).not.toContain("42501");
  });

  it("reports an explicitly unavailable approval workflow when the request RPC is not installed", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: {
      code: "PGRST202",
      message: "Could not find function request_gym_challenge_join in the schema cache",
    } });
    const response = await POST(makeRequest({ action: "challenge-join", challengeId: "d8a27f20-912f-4c8d-a73e-2865aa2fc033" }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Challenge join requests are temporarily unavailable while the approval setup is completed.",
      featureUnavailable: true,
    });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("request_gym_challenge_join", { p_challenge_id: "d8a27f20-912f-4c8d-a73e-2865aa2fc033" });
  });

  it("returns a safe conflict when a challenge request already exists", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "23505" } });
    const response = await POST(makeRequest({ action: "challenge-join", challengeId: "d8a27f20-912f-4c8d-a73e-2865aa2fc033" }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "This challenge request could not be submitted. It may be closed, already requested, or already joined." });
  });

  it("revokes sessions only after password change succeeds and fails safely if revocation fails", async () => {
    mocks.updateUser.mockResolvedValueOnce({ error: { message: "private auth error" } });
    const authFailure = await POST(makeRequest({ action: "change-password", password: "a-new-private-password" }));
    expect(authFailure.status).toBe(400);
    expect(mocks.revokeAll).not.toHaveBeenCalled();

    mocks.updateUser.mockResolvedValueOnce({ error: null });
    mocks.revokeAll.mockRejectedValueOnce(new Error("private session-store detail"));
    const revocationFailure = await POST(makeRequest({ action: "change-password", password: "a-new-private-password" }));
    expect(revocationFailure.status).toBe(503);
    const text = await revocationFailure.text();
    expect(text).toContain("password was updated");
    expect(text).not.toContain("private session-store detail");
    expect(mocks.clearSessionCookie).not.toHaveBeenCalled();
  });

  it("rejects client-supplied member identity, malformed input, and cross-origin writes", async () => {
    const forged = await POST(makeRequest({ action: "submit-score", member_id: "other", exercise: "deadlift", scoreKg: 100 }));
    expect(forged.status).toBe(400);
    expect(mocks.getContext).not.toHaveBeenCalled();
    const request = makeRequest({ action: "challenge-progress", participantId: "d8a27f20-912f-4c8d-a73e-2865aa2fc033", progress: "x" });
    request.headers.set("origin", "https://attacker.example");
    expect((await POST(request)).status).toBe(403);
    expect(mocks.getContext).not.toHaveBeenCalled();
  });
});
