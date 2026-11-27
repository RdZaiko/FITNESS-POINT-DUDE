import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createGymFeedbackSession,
  FEEDBACK_SESSION_TTL_SECONDS,
  verifyGymFeedbackSession,
} from "./gym-feedback-session";

const secret = "unit-test-session-secret-with-at-least-32-bytes";
const issuedAtMs = Date.parse("2026-11-28T12:00:00.000Z");

describe("signed anonymous gym feedback sessions", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("creates cryptographically random identifiers and verifies a valid session", () => {
    vi.stubEnv("GYM_FEEDBACK_SESSION_SECRET", secret);

    const first = createGymFeedbackSession(issuedAtMs);
    const second = createGymFeedbackSession(issuedAtMs);
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first).not.toBe(second);
    expect(first).toMatch(/^v1\.[A-Za-z0-9_-]{43}\.\d+\.\d+\.[A-Za-z0-9_-]{43}$/);

    const session = verifyGymFeedbackSession(first, issuedAtMs + 1000);
    expect(session).toEqual({
      id: first!.split(".")[1],
      issuedAt: Math.floor(issuedAtMs / 1000),
      expiresAt: Math.floor(issuedAtMs / 1000) + FEEDBACK_SESSION_TTL_SECONDS,
    });
  });

  it("rejects an expired session at its exact expiry time", () => {
    vi.stubEnv("GYM_FEEDBACK_SESSION_SECRET", secret);
    const value = createGymFeedbackSession(issuedAtMs);
    expect(value).not.toBeNull();
    const expiryMs = (Math.floor(issuedAtMs / 1000) + FEEDBACK_SESSION_TTL_SECONDS) * 1000;
    expect(verifyGymFeedbackSession(value, expiryMs)).toBeNull();
  });

  it("rejects a cookie with an invalid signature", () => {
    vi.stubEnv("GYM_FEEDBACK_SESSION_SECRET", secret);
    const value = createGymFeedbackSession(issuedAtMs)!;
    const parts = value.split(".");
    parts[4] = `${parts[4].startsWith("A") ? "B" : "A"}${parts[4].slice(1)}`;
    expect(verifyGymFeedbackSession(parts.join("."), issuedAtMs + 1000)).toBeNull();
  });

  it("rejects a non-canonical alternate encoding of the signature", () => {
    vi.stubEnv("GYM_FEEDBACK_SESSION_SECRET", secret);
    const value = createGymFeedbackSession(issuedAtMs)!;
    const parts = value.split(".");
    const originalSignature = Buffer.from(parts[4], "base64url");
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const alternate = [...alphabet].find((character) => character !== parts[4].at(-1)
      && Buffer.from(`${parts[4].slice(0, -1)}${character}`, "base64url").equals(originalSignature));
    expect(alternate).toBeDefined();
    parts[4] = `${parts[4].slice(0, -1)}${alternate}`;
    expect(verifyGymFeedbackSession(parts.join("."), issuedAtMs + 1000)).toBeNull();
  });

  it("rejects a tampered session identifier even if the old signature is retained", () => {
    vi.stubEnv("GYM_FEEDBACK_SESSION_SECRET", secret);
    const value = createGymFeedbackSession(issuedAtMs)!;
    const parts = value.split(".");
    parts[1] = `${parts[1].startsWith("A") ? "B" : "A"}${parts[1].slice(1)}`;
    expect(verifyGymFeedbackSession(parts.join("."), issuedAtMs + 1000)).toBeNull();
  });

  it("rejects missing, malformed, and future-issued cookies", () => {
    vi.stubEnv("GYM_FEEDBACK_SESSION_SECRET", secret);
    const value = createGymFeedbackSession(issuedAtMs)!;
    expect(verifyGymFeedbackSession(undefined, issuedAtMs)).toBeNull();
    expect(verifyGymFeedbackSession("", issuedAtMs)).toBeNull();
    expect(verifyGymFeedbackSession("not-a-session", issuedAtMs)).toBeNull();
    expect(verifyGymFeedbackSession(value, issuedAtMs - 1000)).toBeNull();
  });

  it("fails closed when the dedicated signing secret is missing or too short", () => {
    vi.stubEnv("GYM_FEEDBACK_SESSION_SECRET", "");
    expect(createGymFeedbackSession(issuedAtMs)).toBeNull();
    expect(verifyGymFeedbackSession("v1.invalid", issuedAtMs)).toBeNull();

    vi.stubEnv("GYM_FEEDBACK_SESSION_SECRET", "short");
    expect(createGymFeedbackSession(issuedAtMs)).toBeNull();
  });
});
