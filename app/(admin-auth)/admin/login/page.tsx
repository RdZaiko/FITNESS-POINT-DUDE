"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Dumbbell, LoaderCircle, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import "../../../admin/admin.css";

export default function GymAdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const supabase = createClient();
      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signInError || !data.user) {
        setError("That email and password could not sign in. Check your details and try again.");
        return;
      }
      const { data: admin, error: adminError } = await supabase
        .from("gym_admins")
        .select("user_id")
        .eq("user_id", data.user.id)
        .maybeSingle();
      if (adminError || !admin) {
        await supabase.auth.signOut();
        setError("This account is not on the gym administrator allow-list.");
        return;
      }
      router.replace("/admin");
      router.refresh();
    } catch {
      setError("Unable to connect to Supabase. Check the website's Supabase settings and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="gym-admin-login-wrap">
    <section className="gym-admin-login-card">
      <Link className="gym-admin-login-brand" href="/" aria-label="Fitness Point Dude home"><span><Dumbbell size={22}/></span><b>FITNESS POINT <em>DUDE</em></b></Link>
      <div className="admin-login-icon"><ShieldCheck size={24}/></div>
      <p className="admin-kicker">STAFF PORTAL</p>
      <h1>Administrator sign in</h1>
      <p className="admin-login-copy">Sign in with an account that has been authorized for gym management.</p>
      <form className="admin-form" onSubmit={submit}>
        <label>Email address<input autoComplete="username" type="email" value={email} onChange={(event)=>setEmail(event.target.value)} required maxLength={254}/></label>
        <label>Password<input autoComplete="current-password" type="password" value={password} onChange={(event)=>setPassword(event.target.value)} required maxLength={256}/></label>
        {error && <p className="admin-form-error" role="alert">{error}</p>}
        <button className="admin-button admin-button-primary admin-button-wide" type="submit" disabled={busy}>{busy?<LoaderCircle size={16} className="admin-spin"/>:<ShieldCheck size={16}/>} Sign in securely</button>
      </form>
      <Link href="/" className="admin-back-link">← Return to the public website</Link>
    </section>
  </main>;
}
