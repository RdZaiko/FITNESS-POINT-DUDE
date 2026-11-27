import { isIP } from "node:net";
import { z } from "zod";

export const gymFeedbackSubmissionSchema = z.object({
  name: z.string().trim().min(2).max(80),
  rating: z.number().int().min(1).max(5),
  message: z.string().trim().min(10).max(2000),
  publicConsent: z.boolean(),
  turnstileToken: z.string().min(1).max(2048),
  website: z.string().max(200).default(""),
}).strict();

function parseCanonicalOrigin(value: string | undefined): string | null {
  if (!value?.trim()) return null;
  const normalizedValue = value.trim();
  if (!/^https?:\/\/[^/?#]+\/?$/i.test(normalizedValue)) return null;
  try {
    const configured = new URL(normalizedValue);
    if (configured.protocol !== "https:" && configured.protocol !== "http:") return null;
    if (!configured.hostname || configured.username || configured.password) return null;
    if (configured.pathname !== "/" || configured.search || configured.hash) return null;
    if (configured.protocol === "http:" && configured.hostname !== "localhost") return null;
    return configured.origin;
  } catch {
    return null;
  }
}

export function isSameOriginRequest(request: Request, appUrl: string | undefined): boolean {
  const expectedOrigin = parseCanonicalOrigin(appUrl);
  const origin = request.headers.get("origin");
  if (!expectedOrigin || !origin) return false;
  if (!/^https?:\/\/[^/?#]+$/i.test(origin)) return false;
  try {
    const incoming = new URL(origin);
    if (incoming.protocol !== "https:" && incoming.protocol !== "http:") return false;
    if (!incoming.hostname || incoming.username || incoming.password) return false;
    if (incoming.pathname !== "/" || incoming.search || incoming.hash) return false;
    return incoming.origin === expectedOrigin;
  } catch {
    return false;
  }
}
export type FeedbackBodyReadResult =
  | { ok: true; text: string }
  | { ok: false; reason: "too-large" | "malformed" };

export async function readFeedbackBody(
  stream: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<FeedbackBodyReadResult> {
  if (!stream || !Number.isSafeInteger(maxBytes) || maxBytes < 1) return { ok: false, reason: "malformed" };
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) return { ok: false, reason: "malformed" };
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "too-large" };
      }
      chunks.push(value);
    }
    const body = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(body) };
  } catch {
    await reader.cancel().catch(() => undefined);
    return { ok: false, reason: "malformed" };
  } finally {
    reader.releaseLock();
  }
}

/** Trust forwarded IP headers only after Hostinger's CDN and origin access are verified. */
export function trustedFeedbackClientAddress(headers: Headers, trustProxyHeaders: boolean): string | null {
  if (!trustProxyHeaders) return null;
  const realIp = headers.get("x-real-ip")?.trim();
  const forwarded = headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  const candidate = realIp || forwarded;
  return candidate && candidate.length <= 64 && isIP(candidate) ? candidate : null;
}
