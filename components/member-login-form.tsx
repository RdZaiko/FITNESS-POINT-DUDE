"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

export function MemberLoginForm({ redirectTo = "/member" }: { redirectTo?: "/member" | "/challenges" }) {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const normalized = phone.trim().replace(/[\s()-]/g, "");
    if (!/^\+[1-9]\d{7,14}$/.test(normalized)) { setError("Enter your registered mobile number with country code, such as +919876543210."); setBusy(false); return; }
    try {
      const response = await fetch("/api/member/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: normalized, password }),
      });
      if (response.status === 429) { setError("Too many attempts. Please wait briefly and try again."); return; }
      if (!response.ok) {
        setError(response.status >= 500
          ? "Member sign-in is temporarily unavailable. Please try again later."
          : "We could not sign you in. Check your registered number and password, or ask the gym administrator for help.");
        return;
      }
      router.replace(redirectTo); router.refresh();
    } catch { setError("Member sign-in is temporarily unavailable. Please try again later."); }
    finally { setBusy(false); }
  }
  return <form className="admin-form" onSubmit={submit}>
    <label>Registered mobile number<input autoComplete="username" type="tel" inputMode="tel" value={phone} onChange={event=>setPhone(event.target.value)} required maxLength={22} placeholder="+91…"/></label>
    <label>Password<input autoComplete="current-password" type="password" value={password} onChange={event=>setPassword(event.target.value)} required maxLength={128}/></label>
    {error&&<p className="admin-form-error" role="alert">{error}</p>}
    <button className="admin-button admin-button-primary admin-button-wide" disabled={busy}>{busy?"Signing in…":"Sign in to your account"}</button>
  </form>;
}
