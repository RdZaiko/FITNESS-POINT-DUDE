"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Activity, ArrowRight, CalendarCheck2, CreditCard, IndianRupee, Users } from "lucide-react";
import { apiJson, inr } from "@/components/admin/admin-data";

type Overview = { members: number; activeMembers: number; pastMembers: number; archivedMembers: number; attendanceToday: number; pendingFees: number; overdueFees: number; outstanding: number; paidFees: number; collectedToday: number; today: string };

export function AdminOverview() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { apiJson<Overview>("/api/admin/overview").then(setData).catch((reason:Error)=>setError(reason.message)); }, []);
  return <>
    <div className="admin-page-heading"><div><p className="admin-kicker">FITNESS POINT DUDE · ADMIN</p><h1>Good day. Let’s get moving.</h1><p>Here’s the gym at a glance{data?` · ${new Date(`${data.today}T12:00:00`).toLocaleDateString("en-IN",{weekday:"long",day:"numeric",month:"long"})}`:"."}</p></div><Link href="/admin/members" className="admin-button admin-button-primary"><Users size={16}/> Manage members</Link></div>
    {error&&<div className="admin-notice admin-notice-error" role="alert">{error}</div>}
    <div className="admin-stat-grid">
      <Stat icon={<Users/>} label="Active members" value={data?.activeMembers} detail="Current active roster" accent="red"/>
      <Stat icon={<Users/>} label="Past members" value={data?.pastMembers} detail={`${data?.archivedMembers??"—"} archived`} accent="blue"/>
      <Stat icon={<CalendarCheck2/>} label="Present today" value={data?.attendanceToday} detail="India local date" accent="blue"/>
      <Stat icon={<CreditCard/>} label="Paid fees" value={data?.paidFees} detail="Fully settled invoices" accent="green"/>
      <Stat icon={<CreditCard/>} label="Pending fees" value={data?.pendingFees} detail="Not yet overdue" accent="amber"/>
      <Stat icon={<CreditCard/>} label="Overdue fees" value={data?.overdueFees} detail="Past due date" accent="red"/>
      <Stat icon={<IndianRupee/>} label="Collected today" value={data?inr(data.collectedToday):undefined} detail="Recorded payments" accent="green"/>
      <Stat icon={<CreditCard/>} label="Outstanding fees" value={data?inr(data.outstanding):undefined} detail={`${data?.overdueFees??"—"} overdue · ${data?.pendingFees??"—"} pending`} accent="amber"/>
    </div>
    <div className="admin-overview-grid">
      <section className="admin-panel admin-welcome-panel"><div className="admin-panel-top"><div><p className="admin-kicker">DAILY OPERATIONS</p><h2>Your gym, in rhythm.</h2></div><Activity size={22}/></div><p>Keep your member list up to date, take attendance at the front desk, and record fee payments as they come in.</p><div className="admin-quick-links"><QuickLink href="/admin/attendance" icon={<CalendarCheck2/>} title="Take attendance" detail="Mark today's check-ins"/><QuickLink href="/admin/fees" icon={<CreditCard/>} title="Manage fees" detail="Review balances and reminders"/><QuickLink href="/admin/payments" icon={<IndianRupee/>} title="Payment history" detail="Browse and export collections"/></div></section>
      <section className="admin-panel admin-fee-summary"><div className="admin-panel-top"><div><p className="admin-kicker">MEMBERSHIP FEES</p><h2>Fee status</h2></div><Link href="/admin/fees" aria-label="Open fees"><ArrowRight size={18}/></Link></div><div className="fee-summary-row"><span className="status-pill status-paid"/><span>Paid</span><b>{data?.paidFees??"—"}</b></div><div className="fee-summary-row"><span className="status-pill status-pending"/><span>Pending</span><b>{data?.pendingFees??"—"}</b></div><div className="fee-summary-row"><span className="status-pill status-overdue"/><span>Overdue</span><b>{data?.overdueFees??"—"}</b></div><Link href="/admin/fees" className="admin-text-link">View all fees <ArrowRight size={14}/></Link></section>
    </div>
  </>;
}

function Stat({icon,label,value,detail,accent}:{icon:React.ReactNode;label:string;value?:string|number;detail:string;accent:string}) { return <article className={`admin-stat-card stat-${accent}`}><span className="admin-stat-icon">{icon}</span><span className="admin-stat-label">{label}</span><strong>{value??<i className="admin-skeleton"/>}</strong><small>{detail}</small></article>; }
function QuickLink({href,icon,title,detail}:{href:string;icon:React.ReactNode;title:string;detail:string}) { return <Link href={href} className="admin-quick-link"><span>{icon}</span><div><b>{title}</b><small>{detail}</small></div><ArrowRight size={15}/></Link>; }
