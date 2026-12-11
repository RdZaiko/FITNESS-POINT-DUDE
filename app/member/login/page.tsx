import Link from "next/link";
import { Dumbbell } from "lucide-react";
import { MemberLoginForm } from "@/components/member-login-form";
import "../../admin/admin.css";

export const metadata = { title: "Member Sign In | Fitness Point Dude", robots: { index: false, follow: false } };

export default async function MemberLoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const params = await searchParams;
  const redirectTo = params.next === "/challenges" ? "/challenges" : "/member";
  return <main className="gym-admin-login-wrap"><section className="gym-admin-login-card">
    <Link className="gym-admin-login-brand" href="/" aria-label="Fitness Point Dude home"><span><Dumbbell size={22}/></span><b>FITNESS POINT <em>DUDE</em></b></Link>
    <p className="admin-kicker">MEMBER PORTAL</p><h1>Your fitness dashboard</h1>
    <p className="admin-login-copy">Sign in with the mobile number and password given to you by the gym team. Member accounts are created by an administrator.</p>
    <MemberLoginForm redirectTo={redirectTo} />
    <Link href="/" className="admin-back-link">← Return to the public website</Link>
  </section></main>;
}
