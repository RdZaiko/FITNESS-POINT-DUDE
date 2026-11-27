import { describe, expect, it } from "vitest";
import { readAdminJsonBody } from "./gym-admin-body";

function requestFrom(stream: ReadableStream<Uint8Array> | null, headers = new Headers()): Pick<Request, "headers" | "body"> {
  return { headers, body: stream as unknown as Request["body"] };
}

function streamOf(value: string | Uint8Array): ReadableStream<Uint8Array> {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } });
}

describe("bounded admin JSON request bodies", () => {
  it("parses a valid JSON body within the byte limit", async () => {
    await expect(readAdminJsonBody(requestFrom(streamOf('{"ok":true}')), 32))
      .resolves.toEqual({ ok: true, value: { ok: true } });
  });

  it("rejects oversized declared and streamed bodies", async () => {
    await expect(readAdminJsonBody(requestFrom(streamOf("{}"), new Headers({ "content-length": "100" })), 32))
      .resolves.toEqual({ ok: false, reason: "too-large" });

    let cancelled = false;
    const oversizedStream = new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new Uint8Array(33)); },
      cancel() { cancelled = true; },
    });
    await expect(readAdminJsonBody(requestFrom(oversizedStream), 32))
      .resolves.toEqual({ ok: false, reason: "too-large" });
    expect(cancelled).toBe(true);
  });

  it("rejects malformed JSON, invalid UTF-8 and malformed content lengths", async () => {
    await expect(readAdminJsonBody(requestFrom(streamOf("{")), 32))
      .resolves.toEqual({ ok: false, reason: "malformed" });
    await expect(readAdminJsonBody(requestFrom(streamOf(new Uint8Array([0xff]))), 32))
      .resolves.toEqual({ ok: false, reason: "malformed" });
    await expect(readAdminJsonBody(requestFrom(streamOf("{}"), new Headers({ "content-length": "-1" })), 32))
      .resolves.toEqual({ ok: false, reason: "malformed" });
    await expect(readAdminJsonBody(requestFrom(null), 32))
      .resolves.toEqual({ ok: false, reason: "malformed" });
  });
});