import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  insert: vi.fn(),
  verifyTurnstileToken: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({ rpc: mocks.rpc, from: mocks.from }),
}));
vi.mock("@/lib/turnstile", () => ({ verifyTurnstileToken: mocks.verifyTurnstileToken }));

import { POST } from "./route";
import { createGymFeedbackSession, FEEDBACK_SESSION_COOKIE_NAME, verifyGymFeedbackSession } from "../../../lib/gym-feedback-session";

const appUrl = "https://fitnesspointdude.com";
const signingSecret = "feedback-session-test-secret-at-least-32-bytes-long";
const validBody = {
  name: "A gym member",
  rating: 5,
  message: "The team makes every workout better.",
  publicConsent: true,
  turnstileToken: "mock-verified-turnstile-token",
  website: "",
};

function expectedDigest(purpose: "rate-limit" | "turnstile-replay", value: string) {
  return createHmac("sha256", signingSecret)
    .update(`fitness-point-dude:feedback:${purpose}:v1\0`, "utf8")
    .update(value, "utf8")
    .digest("hex");
}

function makeRequest(options: { body?: Record<string, unknown>; session?: boolean; origin?: string; forwarded?: string } = {}) {
  const headers = new Headers({
    origin: options.origin ?? appUrl,
    "content-type": "application/json",
  });
  if (options.session !== false) {
    const cookie = createGymFeedbackSession();
    if (!cookie) throw new Error("Test session secret was not accepted");
    headers.set("cookie", `${FEEDBACK_SESSION_COOKIE_NAME}=${cookie}`);
  }
  if (options.forwarded) {
    headers.set("x-forwarded-for", options.forwarded);
    headers.set("x-real-ip", options.forwarded);
  }
  return new Request(`${appUrl}/api/feedback`, {
    method: "POST",
    headers,
    body: JSON.stringify(options.body ?? validBody),
  });
}

describe("public feedback API security flow", () => {
  beforeEach(() => {
    vi.stubEnv("APP_URL", appUrl);
    vi.stubEnv("GYM_FEEDBACK_SESSION_SECRET", signingSecret);
    mocks.rpc.mockReset().mockImplementation((name: string) => name === "consume_gym_feedback_submission_limit"
      ? Promise.resolve({ data: [{ allowed: true, retry_after: 600 }], error: null })
      : Promise.resolve({ data: true, error: null }));
    mocks.from.mockReset().mockReturnValue({ insert: mocks.insert });
    mocks.insert.mockReset().mockResolvedValue({ error: null });
    mocks.verifyTurnstileToken.mockReset().mockResolvedValue({ verified: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("accepts a valid session and challenge, rate limits by session HMAC, claims a token digest, and inserts pending fields only", async () => {
    const request = makeRequest({ forwarded: "198.51.100.77" });
    const cookieHeader = request.headers.get("cookie")!;
    const cookieValue = cookieHeader.slice(`${FEEDBACK_SESSION_COOKIE_NAME}=`.length);
    const session = verifyGymFeedbackSession(cookieValue)!;

    const response = await POST(request);
    expect(response.status).toBe(201);
    expect(mocks.verifyTurnstileToken).toHaveBeenCalledWith(validBody.turnstileToken);
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, "consume_gym_feedback_submission_limit", {
      p_fingerprint: expectedDigest("rate-limit", session.id),
    });
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, "claim_gym_feedback_turnstile_token", {
      p_token_digest: expectedDigest("turnstile-replay", validBody.turnstileToken),
    });
    expect(mocks.insert).toHaveBeenCalledWith({
      name: validBody.name,
      rating: validBody.rating,
      message: validBody.message,
      public_consent: validBody.publicConsent,
    });
    expect(mocks.insert.mock.calls[0][0]).not.toHaveProperty("status");
    expect(await response.json()).toMatchObject({ ok: true });
  });

  it("rejects a missing session before database or Turnstile calls", async () => {
    const response = await POST(makeRequest({ session: false }));
    expect(response.status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.verifyTurnstileToken).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("rejects a filled honeypot without verification or insertion", async () => {
    const response = await POST(makeRequest({ body: { ...validBody, website: "bot-filled" } }));
    expect(response.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.verifyTurnstileToken).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("keeps the existing five-per-window limiter ahead of Siteverify", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ allowed: false, retry_after: 30 }], error: null });
    const response = await POST(makeRequest());
    expect(response.status).toBe(429);
    expect(mocks.verifyTurnstileToken).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("fails closed when Turnstile verification fails", async () => {
    mocks.verifyTurnstileToken.mockResolvedValue({ verified: false, reason: "hostname-mismatch" });
    const response = await POST(makeRequest());
    expect(response.status).toBe(403);
    expect(mocks.rpc).toHaveBeenCalledOnce();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("rejects an already-claimed token and never inserts the feedback", async () => {
    mocks.rpc.mockImplementation((name: string) => name === "consume_gym_feedback_submission_limit"
      ? Promise.resolve({ data: [{ allowed: true, retry_after: 600 }], error: null })
      : Promise.resolve({ data: false, error: null }));
    const response = await POST(makeRequest());
    expect(response.status).toBe(409);
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("fails closed on rate-limit, replay-claim, and insert database errors", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: new Error("mock") });
    expect((await POST(makeRequest())).status).toBe(503);
    expect(mocks.verifyTurnstileToken).not.toHaveBeenCalled();

    mocks.rpc.mockImplementation((name: string) => name === "consume_gym_feedback_submission_limit"
      ? Promise.resolve({ data: [{ allowed: true, retry_after: 600 }], error: null })
      : Promise.resolve({ data: null, error: new Error("mock") }));
    expect((await POST(makeRequest())).status).toBe(503);
    expect(mocks.insert).not.toHaveBeenCalled();

    mocks.rpc.mockImplementation((name: string) => name === "consume_gym_feedback_submission_limit"
      ? Promise.resolve({ data: [{ allowed: true, retry_after: 600 }], error: null })
      : Promise.resolve({ data: true, error: null }));
    mocks.insert.mockResolvedValueOnce({ error: new Error("mock") });
    expect((await POST(makeRequest())).status).toBe(503);
  });

  it("rejects a mismatched origin even when forwarded host headers claim the canonical origin", async () => {
    const request = makeRequest({ origin: "https://attacker.example" });
    request.headers.set("x-forwarded-host", "fitnesspointdude.com");
    request.headers.set("x-forwarded-proto", "https");
    const response = await POST(request);
    expect(response.status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
