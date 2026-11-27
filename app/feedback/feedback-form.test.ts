import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(resolve(process.cwd(), "app/feedback/feedback-form.tsx"), "utf8");

describe("feedback form security integration contract", () => {
  it("requires a server-issued session before enabling feedback submission", () => {
    expect(source).toContain('fetch("/api/feedback/session"');
    expect(source).toContain('credentials: "same-origin"');
    expect(source).toContain('sessionState === "ready"');
    expect(source).toContain('sessionState !== "ready"');
  });

  it("renders the configured public Turnstile widget with the required action and submits its token", () => {
    expect(source).toContain("NEXT_PUBLIC_TURNSTILE_SITE_KEY");
    expect(source).toContain("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit");
    expect(source).toContain('action: "feedback_submit"');
    expect(source).toContain("turnstileToken,");
    expect(source).toContain("turnstile.reset(id)");
  });

  it("resets the one-use challenge in the submission finally block and includes the honeypot", () => {
    expect(source).toContain("finally {");
    expect(source).toContain("resetChallenge();");
    expect(source).toContain('name="website"');
    expect(source).toContain("aria-hidden=\"true\"");
    expect(source).toContain("tabIndex={-1}");
  });
});
