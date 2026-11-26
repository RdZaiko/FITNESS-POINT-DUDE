"use client";

import { useEffect, useState } from "react";
import { apiJson } from "@/components/admin/admin-data";

type RequestRow = { id: string; attendance_date: string; location_accuracy_m: number | null; camera_permission_granted: boolean; created_at: string; member: { member_code: string; full_name: string; phone_e164: string } | null };

export function AttendanceReviewQueue() {
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  async function load() { try { const result = await apiJson<{ requests: RequestRow[] }>("/api/admin/attendance/requests"); setRows(result.requests); setError(""); } catch (reason) { setError((reason as Error).message); } }
  useEffect(() => { void Promise.resolve().then(load); }, []);
  async function review(row: RequestRow, decision: "approved" | "rejected") {
    const warning = decision === "approved" ? "Confirm you have physically verified this member at the gym. Browser camera permission and GPS accuracy are not proof of presence or identity." : "Reject this attendance request?";
    if (!window.confirm(warning)) return;
    setBusy(row.id); setError("");
    try { await apiJson("/api/admin/attendance/requests", { method: "PATCH", body: JSON.stringify({ id: row.id, decision, note: decision === "approved" ? "Staff verified in person" : "Staff did not verify in person" }) }); await load(); }
    catch (reason) { setError((reason as Error).message); }
    finally { setBusy(""); }
  }
  return <section className="admin-panel admin-table-panel" style={{ marginBottom: 14 }}><div className="admin-panel-top"><div><p className="admin-kicker">MANUAL VERIFICATION FALLBACK</p><h2>Attendance review requests</h2></div></div><p className="admin-table-footnote">Approve only after an in-person staff check. The browser does not prove gym presence, clothing compliance, or liveness.</p>{error&&<div className="admin-notice admin-notice-error" role="alert">{error}</div>}<div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Member</th><th>Date</th><th>Reported checks</th><th>Review</th></tr></thead><tbody>{rows.length===0?<tr><td colSpan={4} className="admin-table-empty">No pending requests.</td></tr>:rows.map(row=><tr key={row.id}><td><b>{row.member?.full_name ?? "Member"}</b><small>{row.member?.member_code}</small></td><td>{row.attendance_date}</td><td>Camera permission: {row.camera_permission_granted?"granted":"not granted"}<small>Reported location accuracy: {row.location_accuracy_m===null?"not available":`${row.location_accuracy_m} m`}</small></td><td><div className="admin-row-actions"><button className="admin-button admin-button-primary admin-button-small" disabled={busy===row.id} onClick={()=>void review(row,"approved")}>Approve</button><button className="admin-button admin-button-quiet admin-button-small" disabled={busy===row.id} onClick={()=>void review(row,"rejected")}>Reject</button></div></td></tr>)}</tbody></table></div></section>;
}
