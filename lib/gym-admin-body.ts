export const MAX_ADMIN_JSON_BODY_BYTES = 32 * 1024;

export type AdminJsonBodyResult =
  | { ok: true; value: unknown }
  | { ok: false; reason: "too-large" | "malformed" };

export async function readAdminJsonBody(
  request: Pick<Request, "headers" | "body">,
  maxBytes = MAX_ADMIN_JSON_BODY_BYTES,
): Promise<AdminJsonBodyResult> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) return { ok: false, reason: "malformed" };

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) return { ok: false, reason: "malformed" };
    if (Number(contentLength) > maxBytes) return { ok: false, reason: "too-large" };
  }

  if (!request.body) return { ok: false, reason: "malformed" };
  const reader = request.body.getReader();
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

    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }

    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    try {
      return { ok: true, value: JSON.parse(text) as unknown };
    } catch {
      return { ok: false, reason: "malformed" };
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return { ok: false, reason: "malformed" };
  } finally {
    reader.releaseLock();
  }
}