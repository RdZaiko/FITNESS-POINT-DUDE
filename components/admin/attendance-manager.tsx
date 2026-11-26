"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarCheck2, Check, Download, Search, Undo2 } from "lucide-react";
import { apiJson, downloadCsv, GymMember } from "@/components/admin/admin-data";
import { PaginationControls } from "@/components/admin/pagination-controls";
import { AttendancePeriod, attendancePeriodRange, getIndiaDate } from "@/lib/gym-management";
import { moveCursorStack } from "@/lib/gym-pagination";
import { AttendanceReviewQueue } from "@/components/admin/attendance-review-queue";

type CheckIn = { id: string; member_id: string; attendance_date: string; checked_in_at: string };
type Member = Pick<GymMember, "id" | "member_code" | "full_name" | "phone_e164" | "membership_plan" | "status">;
type AttendanceResponse = { attendance: CheckIn[]; reportAttendance: CheckIn[]; members: Member[]; date: string; attendanceTotal:number; reportTotal:number; totalMembers:number; dailyCounts:{day:string;count:number}[]; page:number; pageSize:number; hasMore:boolean; nextCursor:{fullName:string;id:string}|null };

export function AttendanceManager() {
  const [date, setDate] = useState(getIndiaDate());
  const [period, setPeriod] = useState<AttendancePeriod>("daily");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<AttendanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [cursorStack, setCursorStack] = useState<(string|null)[]>([null]);
  const page = cursorStack.length;
  const pageSize = 50;
  const range = useMemo(() => attendancePeriodRange(date, period), [date, period]);

  async function load(nextCursor=cursorStack.at(-1),nextPage=page) {
    setLoading(true);
    try {
      const params=new URLSearchParams({date,from:range.from,to:range.to,q:search,page:String(nextPage),pageSize:String(pageSize)});if(nextCursor)params.set("cursor",nextCursor);
      const result = await apiJson<AttendanceResponse>(`/api/admin/attendance?${params}`);
      setData(result);
      setError("");
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    const params=new URLSearchParams({date,from:range.from,to:range.to,q:search,page:String(page),pageSize:String(pageSize)});const cursor=cursorStack.at(-1);if(cursor)params.set("cursor",cursor);
    apiJson<AttendanceResponse>(`/api/admin/attendance?${params}`)
      .then((result) => { if (!cancelled) { setData(result); setError(""); } })
      .catch((reason) => { if (!cancelled) setError((reason as Error).message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [date, range.from, range.to, search, cursorStack, page]);

  const members = data?.members ?? [];
  const memberById = new Map((data?.members ?? []).map((member) => [member.id, member]));
  const dailyCounts = data?.dailyCounts ?? [];

  async function checkIn(member: Member) {
    setBusyId(member.id); setError(""); setSuccess("");
    try {
      await apiJson("/api/admin/attendance", { method: "POST", body: JSON.stringify({ member_id: member.id, attendance_date: date }) });
      setSuccess(`${member.full_name} checked in.`);
      await load();
    } catch (reason) {
      setError((reason as Error).message);
      await load();
    } finally { setBusyId(""); }
  }

  async function correctCheckIn(checkIn: CheckIn) {
    const memberName = memberById.get(checkIn.member_id)?.full_name ?? "this member";
    if (!window.confirm(`Remove the check-in for ${memberName} on ${checkIn.attendance_date}? You can then mark the correct attendance.`)) return;
    setBusyId(checkIn.id); setError(""); setSuccess("");
    try {
      await apiJson("/api/admin/attendance", { method: "DELETE", body: JSON.stringify({ id: checkIn.id }) });
      setSuccess(`The incorrect check-in for ${memberName} was removed.`);
      await load();
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusyId(""); }
  }

  function exportReport() {
    void apiJson<{attendance:CheckIn[];members:Record<string,{member_code:string;full_name:string;phone_e164:string}>}>(`/api/admin/attendance?date=${encodeURIComponent(date)}&from=${range.from}&to=${range.to}&export=1`)
      .then((result)=>downloadCsv(`fitness-point-attendance-${range.from}-to-${range.to}.csv`,[["Member ID","Member name","Phone","Check-in date","Check-in time"],...result.attendance.map((checkIn)=>{const member=result.members[checkIn.member_id];return[member?.member_code??"",member?.full_name??"Archived member",member?.phone_e164??"",checkIn.attendance_date,new Date(checkIn.checked_in_at).toLocaleTimeString("en-IN")];})]))
      .catch((reason)=>setError((reason as Error).message));
  }

  return <>
    <AttendanceReviewQueue />
    <div className="admin-page-heading"><div><p className="admin-kicker">FRONT DESK</p><h1>Attendance</h1><p>Mark today&apos;s visit, review past check-ins, or export a daily, weekly, or monthly report.</p></div><button className="admin-button admin-button-quiet" onClick={exportReport} disabled={!data?.reportTotal}><Download size={16}/> Export report</button></div>
    {error && <div className="admin-notice admin-notice-error" role="alert">{error}</div>}{success && <div className="admin-notice admin-notice-success" role="status">{success}</div>}
    <section className="admin-panel admin-table-panel"><div className="admin-toolbar">
      <label className="admin-date-control"><span>Anchor date</span><input type="date" value={date} max={getIndiaDate()} onChange={(event) => {setDate(event.target.value);setCursorStack([null]);}} /></label>
      <label className="admin-date-control"><span>Report period</span><select className="admin-select-compact" value={period} onChange={(event) => {setPeriod(event.target.value as AttendancePeriod);setCursorStack([null]);}}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label>
      <label className="admin-search"><Search size={16}/><input placeholder="Find a member" value={search} onChange={(event) => {setSearch(event.target.value);setCursorStack([null]);}} /></label>
      <div className="admin-attendance-count"><CalendarCheck2 size={17}/><b>{data?.attendanceTotal ?? "—"}</b><span>on selected day</span></div>
    </div>
    <div className="admin-attendance-report" aria-live="polite"><div><span>{period[0].toUpperCase() + period.slice(1)} report</span><b>{range.from} – {range.to}</b></div><div><span>Total check-ins</span><b>{data?.reportTotal ?? "—"}</b></div></div>
    {period !== "daily" && <div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Date</th><th>Check-ins</th></tr></thead><tbody>{loading ? <tr><td colSpan={2} className="admin-table-empty">Preparing report…</td></tr> : dailyCounts.length === 0 ? <tr><td colSpan={2} className="admin-table-empty">No attendance records in this period.</td></tr> : dailyCounts.map(({day,count}) => <tr key={day}><td>{new Date(`${day}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</td><td>{count}</td></tr>)}</tbody></table></div>}
    <div className="admin-toolbar"><span className="admin-result-count">Daily check-ins for {new Date(`${date}T12:00:00`).toLocaleDateString("en-IN")}</span></div>
    <div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Member</th><th>Plan</th><th>Check-in</th><th><span className="sr-only">Attendance action</span></th></tr></thead><tbody>
      {loading ? <tr><td colSpan={4} className="admin-table-empty">Loading attendance…</td></tr> : members.length === 0 ? <tr><td colSpan={4} className="admin-table-empty">No active members match this search.</td></tr> : members.map((member) => {
        const record = data?.attendance.find((item) => item.member_id === member.id);
        return <tr key={member.id}><td><div className="admin-member-cell"><span className="admin-member-avatar">{member.full_name.slice(0, 1).toUpperCase()}</span><span><b>{member.full_name}</b><small>{member.member_code} · {member.phone_e164}</small></span></div></td><td>{member.membership_plan}</td><td>{record ? <span className="admin-checkin-time"><Check size={14}/>{new Date(record.checked_in_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span> : <span className="admin-muted">Not checked in</span>}</td><td className="admin-action-cell">{record ? <button className="admin-button admin-button-quiet admin-checkin-button" disabled={busyId === record.id} onClick={() => void correctCheckIn(record)}><Undo2 size={14}/>{busyId === record.id ? "Saving…" : "Correct"}</button> : <button className="admin-button admin-button-primary admin-checkin-button" disabled={busyId === member.id || date !== getIndiaDate()} onClick={() => void checkIn(member)}>{busyId === member.id ? "Saving…" : "Mark present"}</button>}</td></tr>;
      })}
    </tbody></table></div><PaginationControls page={page} pageSize={pageSize} total={data?.totalMembers ?? 0} hasMore={data?.hasMore} onPageChange={next=>setCursorStack(stack=>moveCursorStack(stack,next,data?.hasMore?data.nextCursor:null))}/><p className="admin-table-footnote">The database prevents duplicate check-ins. Corrections remove the incorrect row so the correct attendance can be recorded.</p>
    </section>
  </>;
}
