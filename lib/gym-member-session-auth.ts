import "server-only";

import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { getIndiaDate } from "@/lib/gym-management";
import {
  claimGymMemberSessionRefresh,
  confirmGymMemberSessionRefresh,
  markGymMemberSessionRefreshUncertain,
  markGymMemberSessionRefreshDispatched,
  releaseGymMemberSessionRefresh,
  revokeGymMemberSession,
  resolveGymMemberSession,
  rotateGymMemberSession,
  type ResolvedGymMemberSession,
} from "@/lib/gym-member-session";
import { getSupabaseConfig } from "@/lib/supabase/config";

export const GYM_MEMBER_SESSION_COOKIE = "gym_member_session";
const REFRESH_WINDOW_SECONDS = 60;
const REFRESH_LEASE_SECONDS = 20;
const REFRESH_REQUEST_TIMEOUT_MS = 10_000;

export type GymMemberAuthContext = {
  member: {
    id: string;
    member_code: string;
    full_name: string;
    phone_e164: string;
    email: string | null;
    birth_date: string | null;
    membership_plan: string;
    membership_start: string | null;
    membership_end: string | null;
    status: string;
    profile_photo_path: string | null;
  };
  authUserId: string;
  session: ResolvedGymMemberSession;
  supabase: SupabaseClient;
};

function memberSupabase(accessToken: string): SupabaseClient {
  const { url, publishableKey } = getSupabaseConfig();
  return createSupabaseClient(url, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

function validExpiry(session: ResolvedGymMemberSession): boolean {
  const expiry = session.tokens.accessTokenExpiresAt;
  return Number.isSafeInteger(expiry) && expiry > Math.floor(Date.now() / 1000);
}

/** Bounds the underlying Auth fetch and aborts it before the 20-second DB lease expires. */
export function createGymMemberRefreshFetch(
  timeoutMs = REFRESH_REQUEST_TIMEOUT_MS,
  operationSignal?: AbortSignal,
): typeof fetch {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs >= REFRESH_LEASE_SECONDS * 1000) {
    throw new Error("Invalid member refresh timeout.");
  }
  return async (input, init) => {
    const controller = new AbortController();
    const parentSignals = [init?.signal, operationSignal].filter((signal): signal is AbortSignal => Boolean(signal));
    const abortFromParent = (event: Event) => {
      const signal = event.target as AbortSignal;
      controller.abort(signal.reason);
    };
    for (const signal of parentSignals) {
      if (signal.aborted) controller.abort(signal.reason);
      else signal.addEventListener("abort", abortFromParent, { once: true });
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<Response>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("Member Auth refresh timed out."));
      }, timeoutMs);
    });
    try {
      // Promise.race bounds the application even if a custom fetch ignores abort;
      // the caller treats timeout as uncertain and revokes the session.
      return await Promise.race([
        fetch(input, { ...init, signal: controller.signal }),
        timeout,
      ]);
    } finally {
      if (timer) clearTimeout(timer);
      for (const signal of parentSignals) signal.removeEventListener("abort", abortFromParent);
    }
  };
}

async function revokeUncertainSession(
  cookie: string,
  tokenVersion: number,
  leaseId: string,
): Promise<void> {
  let durablyDenied = false;
  try {
    // The CAS includes both the exact lease claim and token version. Once set,
    // the marker cannot be cleared by release or overwritten by a stale rotate.
    durablyDenied = await markGymMemberSessionRefreshUncertain(cookie, tokenVersion, leaseId);
  } catch {
    // Do not release or broadly revoke on an uncertain CAS failure. Migration
    // 003 makes any uncleared lease terminally unusable, even after expiry.
  }

  if (!durablyDenied) return;
  try {
    // Best-effort cleanup; the durable marker is already authoritative.
    await revokeGymMemberSession(cookie);
  } catch {
    // Keep the durable marker. No token or storage detail is returned or logged.
  }
}

async function releaseUnsentLease(cookie: string, tokenVersion: number, leaseId: string): Promise<void> {
  try {
    await releaseGymMemberSessionRefresh(cookie, tokenVersion, leaseId);
  } catch {
    // No Auth request was issued, so expiry of this short lease is safe.
  }
}

async function refreshedSession(cookie: string, current: ResolvedGymMemberSession): Promise<ResolvedGymMemberSession | null> {
  if (!Number.isSafeInteger(current.tokens.accessTokenExpiresAt) || current.tokens.accessTokenExpiresAt <= 0) return null;
  const secondsLeft = current.tokens.accessTokenExpiresAt - Math.floor(Date.now() / 1000);
  if (secondsLeft > REFRESH_WINDOW_SECONDS) return validExpiry(current) ? current : null;

  const leaseId = await claimGymMemberSessionRefresh(cookie, current.tokenVersion, REFRESH_LEASE_SECONDS);
  if (!leaseId) {
    const latest = await resolveGymMemberSession(cookie);
    const candidate = latest && latest.tokenVersion > current.tokenVersion ? latest : current;
    return validExpiry(candidate) && candidate.tokens.accessTokenExpiresAt - Math.floor(Date.now() / 1000) > 5
      ? candidate
      : null;
  }

  let authClient: SupabaseClient;
  const refreshController = new AbortController();
  try {
    const { url, publishableKey } = getSupabaseConfig();
    authClient = createSupabaseClient(url, publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: { fetch: createGymMemberRefreshFetch(REFRESH_REQUEST_TIMEOUT_MS, refreshController.signal) },
    }) as SupabaseClient;
  } catch {
    // Configuration/client construction failed before any Auth request began;
    // release only this exact claim so another request can safely retry.
    await releaseUnsentLease(cookie, current.tokenVersion, leaseId);
    return null;
  }

  let dispatchStarted: boolean;
  try {
    dispatchStarted = await markGymMemberSessionRefreshDispatched(cookie, current.tokenVersion, leaseId);
  } catch {
    // The RPC may have committed despite a lost response. Recheck the exact
    // claim through the durable uncertainty CAS before trying conditional
    // release. If dispatch-start committed, release is rejected by PostgreSQL;
    // if it did not, no Auth request has been sent and release is safe.
    await revokeUncertainSession(cookie, current.tokenVersion, leaseId);
    await releaseUnsentLease(cookie, current.tokenVersion, leaseId);
    return null;
  }
  if (!dispatchStarted) {
    await releaseUnsentLease(cookie, current.tokenVersion, leaseId);
    return null;
  }

  let refreshed: Awaited<ReturnType<typeof authClient.auth.refreshSession>>;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    // No await or unrelated work may occur between the durable dispatch marker
    // and starting the Auth refresh request.
    const refreshRequest = authClient.auth.refreshSession({ refresh_token: current.tokens.refreshToken });
    const deadline = new Promise<never>((_resolve, reject) => {
      refreshTimer = setTimeout(() => {
        refreshController.abort();
        reject(new Error("Member Auth refresh timed out."));
      }, REFRESH_REQUEST_TIMEOUT_MS);
    });
    refreshed = await Promise.race([refreshRequest, deadline]);
  } catch {
    // The overall Supabase refresh operation is bounded, even if Auth retries
    // internally. A dispatched request may have consumed the token, so revoke.
    await revokeUncertainSession(cookie, current.tokenVersion, leaseId);
    return null;
  } finally {
    if (refreshTimer) clearTimeout(refreshTimer);
  }

  try {
    const { data, error } = refreshed;
    if (error || !data.session || !data.user || data.user.id !== current.authUserId) {
      // Any error after dispatch is uncertain: Auth may have consumed the
      // single-use token. Revoke instead of releasing/reusing it.
      await revokeUncertainSession(cookie, current.tokenVersion, leaseId);
      return null;
    }
    const newTokens = {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      accessTokenExpiresAt: data.session.expires_at ?? 0,
    };
    const rotated = await rotateGymMemberSession(cookie, current.tokenVersion, leaseId, newTokens);
    if (rotated) {
      const confirmed = await confirmGymMemberSessionRefresh(cookie, current.tokenVersion + 1, leaseId);
      if (confirmed) {
        return {
          ...current,
          tokenVersion: current.tokenVersion + 1,
          tokens: newTokens,
        };
      }
      await revokeUncertainSession(cookie, current.tokenVersion, leaseId);
      return null;
    }

    const latest = await resolveGymMemberSession(cookie);
    if (latest && latest.tokenVersion > current.tokenVersion && validExpiry(latest)) return latest;
    await revokeUncertainSession(cookie, current.tokenVersion, leaseId);
    return null;
  } catch {
    // A dispatched refresh or rotation may have succeeded despite a lost
    // response. Revoke the row so neither this nor another claimant can reuse it.
    await revokeUncertainSession(cookie, current.tokenVersion, leaseId);
    return null;
  }
}

export async function getGymMemberAuthContext(): Promise<GymMemberAuthContext | null> {
  const cookieStore = await cookies();
  const cookie = cookieStore.get(GYM_MEMBER_SESSION_COOKIE)?.value;
  if (!cookie) return null;

  try {
    let session = await resolveGymMemberSession(cookie);
    if (!session) return null;
    session = await refreshedSession(cookie, session) as ResolvedGymMemberSession | null;
    if (!session || !validExpiry(session)) return null;

    const supabase = memberSupabase(session.tokens.accessToken);
    const { data: { user }, error: userError } = await supabase.auth.getUser(session.tokens.accessToken);
    if (userError || !user || user.id !== session.authUserId) return null;

    const { data: member, error: profileError } = await supabase.rpc("gym_member_profile");
    const profile = member && typeof member === "object" && !Array.isArray(member)
      ? member as GymMemberAuthContext["member"]
      : null;
    if (
      profileError || !profile || typeof profile.id !== "string" || profile.id !== session.memberId || profile.status !== "active" ||
      (typeof profile.membership_end === "string" && profile.membership_end < getIndiaDate())
    ) return null;

    return { member: profile, authUserId: user.id, session, supabase };
  } catch {
    return null;
  }
}
