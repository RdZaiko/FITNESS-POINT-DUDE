import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const ROOT_SECRET_ENV = "GYM_MEMBER_SESSION_ROOT_SECRET";
const PREVIOUS_ROOT_SECRETS_ENV = "GYM_MEMBER_SESSION_PREVIOUS_ROOT_SECRETS";
const ROOT_KEY_BYTES = 32;
const SESSION_COOKIE_BYTES = 32;
const SESSION_COOKIE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ENVELOPE_BYTES = 16_384;
const ENVELOPE_MAGIC = Buffer.from("FPMS", "ascii");
const ENVELOPE_VERSION = 1;
const KEY_ID_BYTES = 8;
const NONCE_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const HEADER_BYTES = ENVELOPE_MAGIC.length + 1 + KEY_ID_BYTES;
const MIN_ENVELOPE_BYTES = HEADER_BYTES + NONCE_BYTES + AUTH_TAG_BYTES + 1;
const ENCRYPTION_INFO = Buffer.from("fitness-point-dude/gym-member-session/aes-256-gcm/v1", "utf8");
const COOKIE_HMAC_INFO = Buffer.from("fitness-point-dude/gym-member-session/cookie-hmac-sha256/v1", "utf8");
const HKDF_SALT = Buffer.from("fitness-point-dude/gym-member-session/root/v1", "utf8");
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type SessionKey = {
  id: string;
  encryptionKey: Buffer;
  cookieHmacKey: Buffer;
};

export type GymMemberAuthTokens = {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: number;
};

export type ResolvedGymMemberSession = {
  memberId: string;
  authUserId: string;
  expiresAt: string;
  tokenVersion: number;
  tokens: GymMemberAuthTokens;
};

export type CreateGymMemberSessionInput = {
  memberId: string;
  authUserId: string;
  expiresAt: Date;
  tokens: GymMemberAuthTokens;
};

type SessionRpcName =
  | "create_gym_member_session"
  | "resolve_gym_member_session"
  | "rotate_gym_member_session"
  | "confirm_gym_member_session_refresh"
  | "claim_gym_member_session_refresh"
  | "mark_gym_member_session_refresh_dispatched"
  | "release_gym_member_session_refresh"
  | "mark_gym_member_session_refresh_uncertain"
  | "revoke_gym_member_session"
  | "revoke_all_gym_member_sessions_for_auth_user"
  | "cleanup_expired_gym_member_sessions";

export type GymMemberSessionCreateStage = "session_encryption" | "session_create_rpc";
export type GymMemberSessionKeyConfigurationCategory =
  | "root_key_format_failure"
  | "previous_key_format_failure"
  | "duplicate_key_identifiers"
  | "key_derivation_failure"
  | "valid_configuration";

type GymMemberSessionKeyConfigurationFailure = Exclude<GymMemberSessionKeyConfigurationCategory, "valid_configuration">;

class GymMemberSessionKeyConfigurationError extends Error {
  readonly category: GymMemberSessionKeyConfigurationFailure;

  constructor(category: GymMemberSessionKeyConfigurationFailure) {
    super("Member session cryptography is not configured correctly.");
    this.name = "GymMemberSessionKeyConfigurationError";
    this.category = category;
  }
}

export class GymMemberSessionRpcError extends Error {
  readonly code?: string;
  readonly status?: number;

  constructor(details: { code?: string; status?: number } = {}) {
    super("Member session storage is unavailable.");
    this.name = "GymMemberSessionRpcError";
    const safeDetails = safeRpcErrorDetails(details);
    this.code = safeDetails.code;
    this.status = safeDetails.status;
  }
}

export class GymMemberSessionCreateRejectedError extends Error {
  constructor() {
    super("Member session could not be created.");
    this.name = "GymMemberSessionCreateRejectedError";
  }
}

function configurationError(category: GymMemberSessionKeyConfigurationFailure): GymMemberSessionKeyConfigurationError {
  return new GymMemberSessionKeyConfigurationError(category);
}

function decodeRootSecret(value: string, category: "root_key_format_failure" | "previous_key_format_failure"): Buffer {
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) throw configurationError(category);
  const decoded = Buffer.from(value, "base64url");
  if (decoded.length !== ROOT_KEY_BYTES || decoded.toString("base64url") !== value) {
    decoded.fill(0);
    throw configurationError(category);
  }
  return decoded;
}

function derivePurposeKey(root: Buffer, info: Buffer): Buffer {
  return Buffer.from(hkdfSync("sha256", root, HKDF_SALT, info, 32));
}

function keyIdFor(root: Buffer): string {
  return createHash("sha256").update(root).digest().subarray(0, KEY_ID_BYTES).toString("hex");
}

function loadKeyRing(): SessionKey[] {
  const currentRoot = process.env[ROOT_SECRET_ENV];
  if (!currentRoot) throw configurationError("root_key_format_failure");

  const previousRaw = process.env[PREVIOUS_ROOT_SECRETS_ENV];
  const previousRoots = previousRaw === undefined || previousRaw === ""
    ? []
    : previousRaw.split(",");
  if (previousRoots.length > 4 || previousRoots.some((value) => value.length === 0 || value.trim() !== value)) {
    throw configurationError("previous_key_format_failure");
  }

  const roots = [currentRoot, ...previousRoots];
  const keys: SessionKey[] = [];
  const ids = new Set<string>();
  try {
    for (const [index, encoded] of roots.entries()) {
      const category = index === 0 ? "root_key_format_failure" : "previous_key_format_failure";
      const root = decodeRootSecret(encoded, category);
      try {
        const id = keyIdFor(root);
        if (ids.has(id)) throw configurationError("duplicate_key_identifiers");
        ids.add(id);
        keys.push({
          id,
          encryptionKey: derivePurposeKey(root, ENCRYPTION_INFO),
          cookieHmacKey: derivePurposeKey(root, COOKIE_HMAC_INFO),
        });
      } finally {
        root.fill(0);
      }
    }
    return keys;
  } catch (error) {
    wipeKeyRing(keys);
    throw error instanceof GymMemberSessionKeyConfigurationError
      ? error
      : configurationError("key_derivation_failure");
  }
}

function wipeKeyRing(keys: SessionKey[]): void {
  for (const key of keys) {
    key.encryptionKey.fill(0);
    key.cookieHmacKey.fill(0);
  }
}

function withKeyRing<T>(callback: (keys: SessionKey[]) => T): T {
  const keys = loadKeyRing();
  try {
    return callback(keys);
  } finally {
    wipeKeyRing(keys);
  }
}

/** Validate the configured current and previous keys without returning any key material. */
export function validateGymMemberSessionKeyConfiguration(): boolean {
  return getGymMemberSessionKeyConfigurationCategory() === "valid_configuration";
}

/** Return only a fixed diagnostic category; never return key material or input text. */
export function getGymMemberSessionKeyConfigurationCategory(): GymMemberSessionKeyConfigurationCategory {
  try {
    return withKeyRing(() => "valid_configuration" as const);
  } catch (error) {
    return error instanceof GymMemberSessionKeyConfigurationError ? error.category : "key_derivation_failure";
  }
}

function isValidCookie(cookie: unknown): cookie is string {
  if (typeof cookie !== "string" || !SESSION_COOKIE_PATTERN.test(cookie)) return false;
  const decoded = Buffer.from(cookie, "base64url");
  const valid = decoded.length === SESSION_COOKIE_BYTES && decoded.toString("base64url") === cookie;
  decoded.fill(0);
  return valid;
}

function validateTokens(value: unknown): GymMemberAuthTokens {
  if (!value || typeof value !== "object") throw new Error("Invalid member Auth token envelope.");
  const tokens = value as Partial<GymMemberAuthTokens>;
  if (
    typeof tokens.accessToken !== "string" || tokens.accessToken.length < 1 || tokens.accessToken.length > 8192 ||
    typeof tokens.refreshToken !== "string" || tokens.refreshToken.length < 1 || tokens.refreshToken.length > 4096 ||
    !Number.isSafeInteger(tokens.accessTokenExpiresAt) || Number(tokens.accessTokenExpiresAt) <= 0
  ) {
    throw new Error("Invalid member Auth token envelope.");
  }
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    accessTokenExpiresAt: Number(tokens.accessTokenExpiresAt),
  };
}

function encryptWithKey(tokens: GymMemberAuthTokens, key: SessionKey): string {
  const plaintext = Buffer.from(JSON.stringify({ version: 1, ...tokens }), "utf8");
  if (plaintext.length + HEADER_BYTES + NONCE_BYTES + AUTH_TAG_BYTES > MAX_ENVELOPE_BYTES) {
    plaintext.fill(0);
    throw new Error("Member Auth token envelope is too large.");
  }

  const header = Buffer.concat([
    ENVELOPE_MAGIC,
    Buffer.from([ENVELOPE_VERSION]),
    Buffer.from(key.id, "hex"),
  ]);
  const nonce = randomBytes(NONCE_BYTES);
  try {
    const cipher = createCipheriv("aes-256-gcm", key.encryptionKey, nonce);
    cipher.setAAD(header);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const envelope = Buffer.concat([header, nonce, cipher.getAuthTag(), ciphertext]);
    return `\\x${envelope.toString("hex")}`;
  } finally {
    plaintext.fill(0);
    nonce.fill(0);
  }
}

function byteaToBuffer(value: unknown): Buffer | null {
  if (Buffer.isBuffer(value)) {
    return value.length >= MIN_ENVELOPE_BYTES && value.length <= MAX_ENVELOPE_BYTES
      ? Buffer.from(value)
      : null;
  }
  if (typeof value !== "string" || !/^\\x(?:[0-9a-f]{2}){42,16384}$/i.test(value)) return null;
  const bytes = Buffer.from(value.slice(2), "hex");
  return bytes.length >= MIN_ENVELOPE_BYTES && bytes.length <= MAX_ENVELOPE_BYTES ? bytes : null;
}

function decryptWithKeys(envelopeValue: unknown, keys: SessionKey[]): GymMemberAuthTokens | null {
  const envelope = byteaToBuffer(envelopeValue);
  if (!envelope) return null;
  try {
    if (
      envelope.length < HEADER_BYTES + NONCE_BYTES + AUTH_TAG_BYTES + 1 ||
      !envelope.subarray(0, ENVELOPE_MAGIC.length).equals(ENVELOPE_MAGIC) ||
      envelope[ENVELOPE_MAGIC.length] !== ENVELOPE_VERSION
    ) return null;

    const keyIdStart = ENVELOPE_MAGIC.length + 1;
    const keyId = envelope.subarray(keyIdStart, HEADER_BYTES).toString("hex");
    const key = keys.find((candidate) => candidate.id === keyId);
    if (!key) return null;

    const nonceStart = HEADER_BYTES;
    const tagStart = nonceStart + NONCE_BYTES;
    const ciphertextStart = tagStart + AUTH_TAG_BYTES;
    const header = envelope.subarray(0, HEADER_BYTES);
    const nonce = envelope.subarray(nonceStart, tagStart);
    const authTag = envelope.subarray(tagStart, ciphertextStart);
    const ciphertext = envelope.subarray(ciphertextStart);
    let plaintext: Buffer | undefined;
    try {
      const decipher = createDecipheriv("aes-256-gcm", key.encryptionKey, nonce);
      decipher.setAAD(header);
      decipher.setAuthTag(authTag);
      plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      const parsed: unknown = JSON.parse(plaintext.toString("utf8"));
      if (!parsed || typeof parsed !== "object" || (parsed as { version?: unknown }).version !== 1) return null;
      return validateTokens(parsed);
    } catch {
      return null;
    } finally {
      plaintext?.fill(0);
    }
  } finally {
    envelope.fill(0);
  }
}

function digestWithKey(cookie: string, key: SessionKey): string {
  return createHmac("sha256", key.cookieHmacKey).update(cookie, "utf8").digest("hex");
}

function digestCandidates(cookie: unknown): string[] {
  if (!isValidCookie(cookie)) throw new Error("Invalid member session cookie.");
  return withKeyRing((keys) => keys.map((key) => digestWithKey(cookie, key)));
}

function safeUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

async function callSessionRpc<T>(name: SessionRpcName, args?: Record<string, unknown>): Promise<T> {
  try {
    const client = createSupabaseAdminClient();
    const { data, error } = await client.rpc(name, args);
    if (error) throw new GymMemberSessionRpcError(safeRpcErrorDetails(error));
    return data as T;
  } catch (error) {
    if (error instanceof GymMemberSessionRpcError) throw error;
    throw new GymMemberSessionRpcError(safeRpcErrorDetails(error));
  }
}

function safeRpcErrorDetails(error: unknown): { code?: string; status?: number } {
  if (!error || typeof error !== "object") return {};
  const candidate = error as { code?: unknown; status?: unknown };
  const details: { code?: string; status?: number } = {};
  if (typeof candidate.code === "string" && /^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/.test(candidate.code)) {
    details.code = candidate.code;
  }
  if (Number.isInteger(candidate.status) && Number(candidate.status) >= 400 && Number(candidate.status) <= 599) {
    details.status = Number(candidate.status);
  }
  return details;
}

function parseResolvedRow(value: unknown): {
  memberId: string;
  authUserId: string;
  encryptedTokenEnvelope: unknown;
  expiresAt: string;
  tokenVersion: number;
} | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (
    typeof row.member_id !== "string" || !safeUuid(row.member_id) ||
    typeof row.auth_user_id !== "string" || !safeUuid(row.auth_user_id) ||
    typeof row.expires_at !== "string" || !Number.isFinite(Date.parse(row.expires_at)) ||
    !Number.isSafeInteger(Number(row.token_version)) || Number(row.token_version) < 0
  ) return null;
  return {
    memberId: row.member_id,
    authUserId: row.auth_user_id,
    encryptedTokenEnvelope: row.encrypted_token_envelope,
    expiresAt: row.expires_at,
    tokenVersion: Number(row.token_version),
  };
}

/** Generate a random opaque cookie value. This value must only be placed in a server-set HttpOnly cookie. */
export function generateGymMemberSessionCookie(): string {
  return withKeyRing(() => randomBytes(SESSION_COOKIE_BYTES).toString("base64url"));
}

/** Return the stable SHA-256 HMAC lookup digest. The raw cookie is never sent to Supabase. */
export function digestGymMemberSessionCookie(cookie: string): string {
  if (!isValidCookie(cookie)) throw new Error("Invalid member session cookie.");
  return withKeyRing((keys) => digestWithKey(cookie, keys[0]));
}

/** Encrypt the token envelope as versioned AES-256-GCM ciphertext in PostgreSQL bytea hex format. */
export function encryptGymMemberTokenEnvelope(tokensInput: GymMemberAuthTokens): string {
  const tokens = validateTokens(tokensInput);
  return withKeyRing((keys) => encryptWithKey(tokens, keys[0]));
}

/** Decrypt a stored envelope in server memory; malformed, tampered, or unknown-key data fails closed. */
export function decryptGymMemberTokenEnvelope(value: unknown): GymMemberAuthTokens | null {
  return withKeyRing((keys) => decryptWithKeys(value, keys));
}

export async function createGymMemberSession(
  input: CreateGymMemberSessionInput,
  onStage?: (stage: GymMemberSessionCreateStage) => void,
): Promise<{ cookie: string; expiresAt: string }> {
  if (!safeUuid(input.memberId) || !safeUuid(input.authUserId) || !(input.expiresAt instanceof Date)) {
    throw new Error("Invalid member session details.");
  }
  const now = Date.now();
  const expiryMs = input.expiresAt.getTime();
  if (!Number.isFinite(expiryMs) || expiryMs <= now || expiryMs > now + MAX_SESSION_LIFETIME_MS) {
    throw new Error("Invalid member session expiry.");
  }
  onStage?.("session_encryption");
  const cookie = generateGymMemberSessionCookie();
  const sessionDigest = digestGymMemberSessionCookie(cookie);
  const encryptedTokenEnvelope = encryptGymMemberTokenEnvelope(input.tokens);
  onStage?.("session_create_rpc");
  const inserted = await callSessionRpc<boolean>("create_gym_member_session", {
    p_session_digest: sessionDigest,
    p_member_id: input.memberId,
    p_auth_user_id: input.authUserId,
    p_encrypted_token_envelope: encryptedTokenEnvelope,
    p_expires_at: input.expiresAt.toISOString(),
  });
  if (inserted !== true) throw new GymMemberSessionCreateRejectedError();
  const result = { cookie, expiresAt: input.expiresAt.toISOString() };
  Object.defineProperty(result, "cookie", { enumerable: false, writable: false, configurable: false });
  return result;
}

export async function resolveGymMemberSession(cookie: string): Promise<ResolvedGymMemberSession | null> {
  const digests = digestCandidates(cookie);
  for (const digest of digests) {
    const data = await callSessionRpc<unknown>("resolve_gym_member_session", { p_session_digest: digest });
    if (!Array.isArray(data)) return null;
    if (data.length === 0) continue;
    if (data.length !== 1) return null;
    const row = parseResolvedRow(data[0]);
    if (!row || Date.parse(row.expiresAt) <= Date.now()) return null;
    const tokens = decryptGymMemberTokenEnvelope(row.encryptedTokenEnvelope);
    if (!tokens) return null;
    const resolved = {
      memberId: row.memberId,
      authUserId: row.authUserId,
      expiresAt: row.expiresAt,
      tokenVersion: row.tokenVersion,
      tokens,
    };
    Object.defineProperty(resolved, "tokens", { enumerable: false, writable: false, configurable: false });
    return resolved;
  }
  return null;
}

export async function rotateGymMemberSession(
  cookie: string,
  expectedTokenVersion: number,
  leaseId: string,
  tokensInput: GymMemberAuthTokens,
): Promise<boolean> {
  if (!Number.isSafeInteger(expectedTokenVersion) || expectedTokenVersion < 0 || !safeUuid(leaseId)) return false;
  const encryptedTokenEnvelope = encryptGymMemberTokenEnvelope(tokensInput);
  for (const digest of digestCandidates(cookie)) {
    const rotated = await callSessionRpc<boolean>("rotate_gym_member_session", {
      p_session_digest: digest,
      p_expected_token_version: expectedTokenVersion,
      p_lease_id: leaseId,
      p_encrypted_token_envelope: encryptedTokenEnvelope,
    });
    if (rotated === true) return true;
  }
  return false;
}

/** A committed rotation stays unresolvable until its exact claimant confirms it. */
export async function confirmGymMemberSessionRefresh(
  cookie: string,
  rotatedTokenVersion: number,
  leaseId: string,
): Promise<boolean> {
  if (!Number.isSafeInteger(rotatedTokenVersion) || rotatedTokenVersion < 1 || !safeUuid(leaseId)) return false;
  for (const digest of digestCandidates(cookie)) {
    const confirmed = await callSessionRpc<boolean>("confirm_gym_member_session_refresh", {
      p_session_digest: digest,
      p_expected_token_version: rotatedTokenVersion,
      p_lease_id: leaseId,
    });
    if (confirmed === true) return true;
  }
  return false;
}

export async function claimGymMemberSessionRefresh(
  cookie: string,
  expectedTokenVersion: number,
  leaseSeconds = 15,
): Promise<string | null> {
  if (!Number.isSafeInteger(expectedTokenVersion) || expectedTokenVersion < 0 || !Number.isInteger(leaseSeconds) || leaseSeconds < 5 || leaseSeconds > 30) {
    return null;
  }
  const leaseId = randomUUID();
  for (const digest of digestCandidates(cookie)) {
    const claimed = await callSessionRpc<boolean>("claim_gym_member_session_refresh", {
      p_session_digest: digest,
      p_expected_token_version: expectedTokenVersion,
      p_lease_id: leaseId,
      p_lease_seconds: leaseSeconds,
    });
    if (claimed === true) return leaseId;
  }
  return null;
}

/** Persists the exact claimant's dispatch intent before any Auth refresh HTTP request. */
export async function markGymMemberSessionRefreshDispatched(
  cookie: string,
  expectedTokenVersion: number,
  leaseId: string,
): Promise<boolean> {
  if (!Number.isSafeInteger(expectedTokenVersion) || expectedTokenVersion < 0 || !safeUuid(leaseId)) return false;
  for (const digest of digestCandidates(cookie)) {
    const dispatched = await callSessionRpc<boolean>("mark_gym_member_session_refresh_dispatched", {
      p_session_digest: digest,
      p_expected_token_version: expectedTokenVersion,
      p_lease_id: leaseId,
    });
    if (dispatched === true) return true;
  }
  return false;
}

export async function releaseGymMemberSessionRefresh(
  cookie: string,
  expectedTokenVersion: number,
  leaseId: string,
): Promise<boolean> {
  if (!Number.isSafeInteger(expectedTokenVersion) || expectedTokenVersion < 0 || !safeUuid(leaseId)) return false;
  for (const digest of digestCandidates(cookie)) {
    const released = await callSessionRpc<boolean>("release_gym_member_session_refresh", {
      p_session_digest: digest,
      p_expected_token_version: expectedTokenVersion,
      p_lease_id: leaseId,
    });
    if (released === true) return true;
  }
  return false;
}

/** Permanently denies this token generation after a dispatched refresh is uncertain. */
export async function markGymMemberSessionRefreshUncertain(
  cookie: string,
  expectedTokenVersion: number,
  leaseId: string,
): Promise<boolean> {
  if (!Number.isSafeInteger(expectedTokenVersion) || expectedTokenVersion < 0 || !safeUuid(leaseId)) return false;
  for (const digest of digestCandidates(cookie)) {
    const marked = await callSessionRpc<boolean>("mark_gym_member_session_refresh_uncertain", {
      p_session_digest: digest,
      p_expected_token_version: expectedTokenVersion,
      p_lease_id: leaseId,
    });
    if (marked === true) return true;
  }
  return false;
}

export async function revokeGymMemberSession(cookie: string): Promise<boolean> {
  let revoked = false;
  for (const digest of digestCandidates(cookie)) {
    revoked = await callSessionRpc<boolean>("revoke_gym_member_session", { p_session_digest: digest });
    if (revoked) return true;
  }
  return revoked;
}

export async function revokeAllGymMemberSessionsForAuthUser(authUserId: string): Promise<number> {
  if (!safeUuid(authUserId)) throw new Error("Invalid Auth user ID.");
  const result = await callSessionRpc<number>("revoke_all_gym_member_sessions_for_auth_user", {
    p_auth_user_id: authUserId,
  });
  if (!Number.isSafeInteger(result) || result < 0) throw new Error("Invalid member session revocation result.");
  return result;
}

export async function cleanupExpiredGymMemberSessions(): Promise<number> {
  const result = await callSessionRpc<number>("cleanup_expired_gym_member_sessions");
  if (!Number.isSafeInteger(result) || result < 0 || result > 500) {
    throw new Error("Invalid member session cleanup result.");
  }
  return result;
}
