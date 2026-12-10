import { describe, expect, it } from "vitest";
import { memberAuthEmail, memberLoginRateLimitFingerprint, normalizeMemberPhone } from "./member-login";

const memberId = "4ec5fd63-ab85-46fc-abc5-5df4c4e014aa";

describe("member login identifiers", () => {
  it("normalizes supported phone punctuation to canonical E.164 without guessing a country", () => {
    expect(normalizeMemberPhone(" +91 (98765) 43210 ")).toBe("+919876543210");
    expect(normalizeMemberPhone("9876543210")).toBeNull();
    expect(normalizeMemberPhone("+019876543210")).toBeNull();
  });

  it("derives a stable synthetic email only from the member UUID", () => {
    const email = memberAuthEmail(memberId);
    expect(email).toBe(`member-${memberId}@login.fitnesspointdude.invalid`);
    expect(memberAuthEmail(memberId.toUpperCase())).toBe(email);
    expect(email).not.toContain("9876543210");
    expect(() => memberAuthEmail("not-a-uuid")).toThrow();
  });

  it("produces purpose-separated HMAC limiter keys without embedding the phone", () => {
    const secret = "s".repeat(32);
    const fingerprint = memberLoginRateLimitFingerprint(secret, "+919876543210");
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprint).not.toContain("919876543210");
    expect(memberLoginRateLimitFingerprint(secret, "+919876543211")).not.toBe(fingerprint);
    expect(memberLoginRateLimitFingerprint("short", "+919876543210")).toBeNull();
  });
});
