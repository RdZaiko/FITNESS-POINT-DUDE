"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Activity, CalendarCheck2, CalendarDays, CreditCard, Dumbbell, LayoutDashboard, LogOut, Menu, MessageSquareText, Trophy, Users, X, Weight } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const links = [
  ["Overview", "/admin", LayoutDashboard],
  ["Members", "/admin/members", Users],
  ["Attendance", "/admin/attendance", CalendarCheck2],
  ["Fees", "/admin/fees", CreditCard],
  ["Payment history", "/admin/payments", Activity],
  ["Challenges", "/admin/challenges", Trophy],
  ["Score review", "/admin/scores", Weight],
  ["Feedback", "/admin/feedback", MessageSquareText],
  ["Events & Offers", "/admin/events-offers", CalendarDays],
] as const;

export function AdminShell({ children, email }: { children: React.ReactNode; email: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  async function signOut() {
    setSigningOut(true);
    await createClient().auth.signOut();
    router.replace("/admin/login");
    router.refresh();
  }
  return <div className="admin-app">
    <aside className={`admin-sidebar${mobileOpen?" is-open":""}`}>
      <Link href="/admin" className="admin-brand"><span><Dumbbell size={21}/></span><b>FITNESS POINT<em>DUDE</em></b></Link>
      <p className="admin-nav-label">MANAGEMENT</p>
      <nav className="admin-nav" aria-label="Gym management">{links.map(([label,href,Icon])=><Link key={href} href={href} onClick={()=>setMobileOpen(false)} className={pathname===href?"is-active":""}><Icon size={17}/><span>{label}</span>{href==="/admin"&&<i/>}</Link>)}</nav>
      <div className="admin-sidebar-bottom"><span className="admin-online-dot"/> Secure administrator workspace</div>
    </aside>
    {mobileOpen&&<button className="admin-scrim" aria-label="Close navigation" onClick={()=>setMobileOpen(false)}/>}
    <main className="admin-main">
      <header className="admin-topbar"><button className="admin-mobile-menu" aria-label={mobileOpen?"Close menu":"Open menu"} onClick={()=>setMobileOpen(!mobileOpen)}>{mobileOpen?<X size={20}/>:<Menu size={20}/>}</button><div className="admin-topbar-label"><span className="admin-online-dot"/> LIVE MANAGEMENT</div><div className="admin-user"><span className="admin-user-avatar">{email.slice(0,1).toUpperCase()}</span><span className="admin-user-email">{email}</span><button className="admin-icon-button" onClick={signOut} disabled={signingOut} aria-label="Sign out"><LogOut size={16}/></button></div></header>
      <div className="admin-content">{children}</div>
    </main>
  </div>;
}
