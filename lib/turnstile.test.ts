import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstileToken } from "./turnstile";

const token = "mock-turnstile-token";
const secret = "mock-server-secret-not-production";
const now = Date.parse("2026-11-28T12:00:00.000Z");

function siteverifyResponse(overrides: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({
    success: true,
    hostname: "fitnesspointdude.com",
    action: "feedback_submit",
    challenge_ts: new Date(now - 60_000).toISOString(),
    ...overrides,
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

function mockSiteverify(response: Response) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("server-side Turnstile verification", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("accepts a fresh successful token for the exact hostname and action without sending remoteip", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", secret);
    vi.spyOn(Date, "now").mockReturnValue(now);
    const fetchMock = mockSiteverify(siteverifyResponse());

    await expect(verifyTurnstileToken(token)).resolves.toEqual({ verified: true });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(init?.method).toBe("POST");
    const body = new URLSearchParams(String(init?.body));
    expect(body.get("secret")).toBe(secret);
    expect(body.get("response")).toBe(token);
    expect(body.has("remoteip")).toBe(false);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("rejects an unsuccessful Siteverify result", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", secret);
    mockSiteverify(siteverifyResponse({ success: false }));
    await expect(verifyTurnstileToken(token)).resolves.toEqual({ verified: false, reason: "verification-rejected" });
  });

  it("rejects a different hostname or action", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", secret);
    mockSiteverify(siteverifyResponse({ hostname: "attacker.example" }));
    await expect(verifyTurnstileToken(token)).resolves.toEqual({ verified: false, reason: "hostname-mismatch" });

    mockSiteverify(siteverifyResponse({ action: "login" }));
    await expect(verifyTurnstileToken(token)).resolves.toEqual({ verified: false, reason: "action-mismatch" });
  });

  it("rejects missing, malformed, future, and older-than-five-minute timestamps", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", secret);
    vi.spyOn(Date, "now").mockReturnValue(now);

    mockSiteverify(siteverifyResponse({ challenge_ts: undefined }));
    await expect(verifyTurnstileToken(token)).resolves.toEqual({ verified: false, reason: "missing-timestamp" });

    mockSiteverify(siteverifyResponse({ challenge_ts: "not-a-timestamp" }));
    await expect(verifyTurnstileToken(token)).resolves.toEqual({ verified: false, reason: "invalid-timestamp" });

    mockSiteverify(siteverifyResponse({ challenge_ts: new Date(now + 1).toISOString() }));
    await expect(verifyTurnstileToken(token)).resolves.toEqual({ verified: false, reason: "future-timestamp" });

    mockSiteverify(siteverifyResponse({ challenge_ts: new Date(now - 300_001).toISOString() }));
    await expect(verifyTurnstileToken(token)).resolves.toEqual({ verified: false, reason: "expired-token" });
  });

  it("fails closed when the server secret is missing", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    await expect(verifyTurnstileToken(token)).resolves.toEqual({ verified: false, reason: "missing-configuration" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects malformed or oversized tokens without calling Siteverify", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", secret);
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    await expect(verifyTurnstileToken(" ")).resolves.toEqual({ verified: false, reason: "invalid-token" });
    await expect(verifyTurnstileToken("x".repeat(2049))).resolves.toEqual({ verified: false, reason: "invalid-token" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed when Siteverify times out", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", secret);
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }));
    vi.stubGlobal("fetch", fetchMock);

    const verification = verifyTurnstileToken(token);
    await vi.advanceTimersByTimeAsync(5001);
    await expect(verification).resolves.toEqual({ verified: false, reason: "timeout" });
  });

  it("fails closed on Siteverify network errors", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", secret);
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new TypeError("mock network error")));

    await expect(verifyTurnstileToken(token)).resolves.toEqual({ verified: false, reason: "network-error" });
  });

  it("fails closed on non-JSON or structurally malformed Siteverify responses", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", secret);
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response("not json", { status: 200 })));
    await expect(verifyTurnstileToken(token)).resolves.toEqual({ verified: false, reason: "malformed-response" });

    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ hostname: "fitnesspointdude.com" }), { status: 200 })));
    await expect(verifyTurnstileToken(token)).resolves.toEqual({ verified: false, reason: "malformed-response" });
  });
});
