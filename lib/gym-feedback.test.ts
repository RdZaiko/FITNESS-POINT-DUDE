import { describe, expect, it } from "vitest";
import { gymFeedbackSubmissionSchema, isSameOriginRequest, readFeedbackBody, trustedFeedbackClientAddress } from "./gym-feedback";

const valid = { name: "A gym member", rating: 5, message: "The team makes every workout better.", publicConsent: true, turnstileToken: "mock-turnstile-token", website: "" };

describe("public gym feedback submission validation", () => {
  it("trims accepted fields and allows private feedback without public consent", () => {
    expect(gymFeedbackSubmissionSchema.parse({ ...valid, name: "  A gym member  ", publicConsent: false }).name).toBe("A gym member");
    expect(gymFeedbackSubmissionSchema.parse({ ...valid, publicConsent: false }).publicConsent).toBe(false);
  });
  it("rejects missing or out-of-range ratings and short or oversized text", () => {
    expect(gymFeedbackSubmissionSchema.safeParse({ ...valid, rating: 0 }).success).toBe(false);
    expect(gymFeedbackSubmissionSchema.safeParse({ ...valid, rating: 6 }).success).toBe(false);
    expect(gymFeedbackSubmissionSchema.safeParse({ ...valid, message: "short" }).success).toBe(false);
    expect(gymFeedbackSubmissionSchema.safeParse({ ...valid, message: "x".repeat(2001) }).success).toBe(false);
  });
  it("requires a bounded Turnstile token and accepts an optional honeypot field", () => {
    expect(gymFeedbackSubmissionSchema.safeParse({ ...valid, turnstileToken: "" }).success).toBe(false);
    expect(gymFeedbackSubmissionSchema.safeParse({ ...valid, turnstileToken: "x".repeat(2049) }).success).toBe(false);
    expect(gymFeedbackSubmissionSchema.safeParse({ ...valid, website: "automated entry" }).success).toBe(true);
    const { website: _website, ...withoutHoneypot } = valid;
    expect(_website).toBe("");
    expect(gymFeedbackSubmissionSchema.safeParse(withoutHoneypot).success).toBe(true);
  });
  it("rejects attempts to set moderation fields or extra data", () => {
    expect(gymFeedbackSubmissionSchema.safeParse({ ...valid, status: "approved" }).success).toBe(false);
    expect(gymFeedbackSubmissionSchema.safeParse({ ...valid, is_pinned: true }).success).toBe(false);
  });
});

describe("feedback submission origin verification", () => {
  const appUrl = "https://fitnesspointdude.com";

  it("accepts the configured production origin", () => {
    const request = new Request("https://internal.example/api/feedback", {
      method: "POST",
      headers: { origin: "https://fitnesspointdude.com" },
    });
    expect(isSameOriginRequest(request, appUrl)).toBe(true);
  });

  it("rejects a mismatched Origin even when forwarded headers claim the canonical origin", () => {
    const request = new Request("https://internal.example/api/feedback", {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        "x-forwarded-host": "fitnesspointdude.com",
        "x-forwarded-proto": "https",
      },
    });
    expect(isSameOriginRequest(request, appUrl)).toBe(false);
  });

  it("does not let forwarded headers change an otherwise matching Origin", () => {
    const request = new Request("https://internal.example/api/feedback", {
      method: "POST",
      headers: {
        origin: "https://fitnesspointdude.com",
        "x-forwarded-host": "attacker.example",
        "x-forwarded-proto": "http",
      },
    });
    expect(isSameOriginRequest(request, appUrl)).toBe(true);
  });

  it("rejects missing or invalid canonical APP_URL values", () => {
    const request = new Request("https://fitnesspointdude.com/api/feedback", {
      method: "POST",
      headers: { origin: "https://fitnesspointdude.com" },
    });
    for (const invalidAppUrl of [undefined, "", "not a URL", "ftp://fitnesspointdude.com", "https://user@fitnesspointdude.com", "https://fitnesspointdude.com/path"]) {
      expect(isSameOriginRequest(request, invalidAppUrl)).toBe(false);
    }
  });

  it("rejects missing, malformed, foreign, or protocol-mismatched Origin values", () => {
    expect(isSameOriginRequest(new Request("https://fitnesspointdude.com/api/feedback", { method: "POST" }), appUrl)).toBe(false);
    expect(isSameOriginRequest(new Request("https://fitnesspointdude.com/api/feedback", { method: "POST", headers: { origin: "https://fitnesspointdude.com/" } }), appUrl)).toBe(false);
    expect(isSameOriginRequest(new Request("https://fitnesspointdude.com/api/feedback", { method: "POST", headers: { origin: "https://fitnesspointdude.com/path" } }), appUrl)).toBe(false);
    expect(isSameOriginRequest(new Request("https://fitnesspointdude.com/api/feedback", { method: "POST", headers: { origin: "https://attacker.example" } }), appUrl)).toBe(false);
    expect(isSameOriginRequest(new Request("https://fitnesspointdude.com/api/feedback", { method: "POST", headers: { origin: "http://fitnesspointdude.com" } }), appUrl)).toBe(false);
  });
});
describe("bounded feedback request body reading", () => {
  it("reads a valid body at the byte limit", async () => {
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode("hello")); controller.close(); } });
    await expect(readFeedbackBody(stream, 5)).resolves.toEqual({ ok: true, text: "hello" });
  });
  it("cancels an oversized stream before reading the rest", async () => {
    let cancelled = false;
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) { pulls += 1; controller.enqueue(new Uint8Array(8)); },
      cancel() { cancelled = true; },
    });
    await expect(readFeedbackBody(stream, 5)).resolves.toEqual({ ok: false, reason: "too-large" });
    expect(cancelled).toBe(true);
    expect(pulls).toBe(1);
  });
  it("rejects invalid UTF-8 and missing streams as malformed", async () => {
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array([0xff])); controller.close(); } });
    await expect(readFeedbackBody(stream, 5)).resolves.toEqual({ ok: false, reason: "malformed" });
    await expect(readFeedbackBody(null, 5)).resolves.toEqual({ ok: false, reason: "malformed" });
  });
});

describe("trusted feedback client IP handling", () => {
  it("does not use forwarding headers unless proxy trust is explicitly enabled", () => {
    const headers = new Headers({ "x-real-ip": "203.0.113.10", "x-forwarded-for": "198.51.100.12, 203.0.113.10" });
    expect(trustedFeedbackClientAddress(headers, false)).toBeNull();
  });
  it("uses a valid configured proxy address and rejects malformed values", () => {
    expect(trustedFeedbackClientAddress(new Headers({ "x-real-ip": "203.0.113.10", "x-forwarded-for": "198.51.100.12" }), true)).toBe("203.0.113.10");
    expect(trustedFeedbackClientAddress(new Headers({ "x-forwarded-for": "198.51.100.12, 203.0.113.10" }), true)).toBe("203.0.113.10");
    expect(trustedFeedbackClientAddress(new Headers({ "x-real-ip": "not-an-ip" }), true)).toBeNull();
  });
});
