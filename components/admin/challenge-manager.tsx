"use client";

import { FormEvent, useEffect, useState } from "react";
import { Edit3, Plus, X } from "lucide-react";
import { apiJson, localDate } from "@/components/admin/admin-data";

type Challenge = { id: string; name: string; description: string; starts_on: string; ends_on: string; rules: string; rewards: string; status: "draft" | "published" | "closed"; participants?: { id: string; status: string; progress: string; member: { full_name: string; member_code: string } | null }[] };
type RequestChallenge = { name: string };
type RequestMember = { full_name: string; member_code: string };
type JoinRequest = { id: string; challenge_id: string; member_id: string; status: "pending"; created_at: string; challenge: RequestChallenge | RequestChallenge[] | null; member: RequestMember | RequestMember[] | null };
type RequestsResponse = { requests: JoinRequest[]; available: boolean; message?: string };
type Draft = Omit<Challenge, "id" | "participants">;
const blank = (): Draft => ({ name: "", description: "", starts_on: localDate(), ends_on: localDate(), rules: "", rewards: "", status: "draft" });

function firstRelation<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

export function ChallengeManager() {
  const [rows, setRows] = useState<Challenge[]>([]);
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [requestsAvailable, setRequestsAvailable] = useState(true);
  const [requestError, setRequestError] = useState("");
  const [draft, setDraft] = useState<Draft>(blank());
  const [editing, setEditing] = useState<Challenge | null>(null);
  const [modal, setModal] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const [challengeResult, requestResult] = await Promise.allSettled([
        apiJson<{ challenges: Challenge[] }>("/api/admin/challenges"),
        apiJson<RequestsResponse>("/api/admin/challenges/requests"),
      ]);
      if (challengeResult.status === "fulfilled") {
        setRows(challengeResult.value.challenges);
        setError("");
      } else {
        setError(challengeResult.reason instanceof Error ? challengeResult.reason.message : "Challenges could not be loaded.");
      }
      if (requestResult.status === "fulfilled") {
        setRequests(requestResult.value.requests);
        setRequestsAvailable(requestResult.value.available);
        setRequestError(requestResult.value.available ? "" : requestResult.value.message || "Challenge request review is temporarily unavailable.");
      } else {
        setRequests([]);
        setRequestsAvailable(false);
        setRequestError(requestResult.reason instanceof Error ? requestResult.reason.message : "Challenge requests could not be loaded.");
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void Promise.resolve().then(load); }, []);

  function open(row?: Challenge) {
    setEditing(row ?? null);
    setDraft(row ? { name: row.name, description: row.description, starts_on: row.starts_on, ends_on: row.ends_on, rules: row.rules, rewards: row.rewards, status: row.status } : blank());
    setError("");
    setModal(true);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("form");
    setError("");
    try {
      await apiJson(editing ? `/api/admin/challenges/${editing.id}` : "/api/admin/challenges", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify(draft),
      });
      setModal(false);
      setSuccess(editing ? "Challenge updated." : "Challenge created.");
      await load();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function close(row: Challenge) {
    if (!window.confirm(`Close “${row.name}”? Its request and participant history will be kept.`)) return;
    setBusy(row.id);
    setError("");
    try {
      await apiJson(`/api/admin/challenges/${row.id}`, { method: "DELETE" });
      setSuccess("Challenge closed. Request and participant records were preserved.");
      await load();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function review(request: JoinRequest, decision: "approved" | "rejected") {
    const memberName = firstRelation(request.member)?.full_name ?? "this member";
    const challengeName = firstRelation(request.challenge)?.name ?? "this challenge";
    if (!window.confirm(`${decision === "approved" ? "Approve" : "Reject"} ${memberName}’s request for “${challengeName}”?`)) return;
    setBusy(request.id);
    setError("");
    setSuccess("");
    try {
      await apiJson("/api/admin/challenges/requests", {
        method: "PATCH",
        body: JSON.stringify({ id: request.id, decision }),
      });
      setSuccess(`Join request ${decision}.`);
      await load();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy("");
    }
  }

  return <>
    <div className="admin-page-heading"><div><p className="admin-kicker">MEMBER ENGAGEMENT</p><h1>Challenges</h1><p>Create and publish gym challenges. Approve member requests before participation begins.</p></div><button className="admin-button admin-button-primary" onClick={() => open()}><Plus size={16}/> New challenge</button></div>
    {error && !modal && <div className="admin-notice admin-notice-error" role="alert">{error}</div>}{success && <div className="admin-notice admin-notice-success" role="status">{success}</div>}

    <section className="admin-panel admin-table-panel"><div className="admin-toolbar"><div><p className="admin-kicker">JOIN REQUESTS</p><h2>Pending approval</h2></div><span className="admin-result-count">{requestsAvailable ? `${requests.length} pending` : "Unavailable"}</span></div>{requestError && <p className="admin-notice admin-notice-error" role="alert">{requestError}</p>}<div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Member</th><th>Challenge</th><th>Requested</th><th>Decision</th></tr></thead><tbody>{loading ? <tr><td colSpan={4} className="admin-table-empty">Loading join requests…</td></tr> : !requestsAvailable ? <tr><td colSpan={4} className="admin-table-empty">Request review is unavailable. Challenge catalog management remains available below.</td></tr> : requests.length === 0 ? <tr><td colSpan={4} className="admin-table-empty">No pending join requests.</td></tr> : requests.map(request => { const member = firstRelation(request.member); const challenge = firstRelation(request.challenge); return <tr key={request.id}><td><b>{member?.full_name ?? "Member"}</b><small>{member?.member_code ?? "Member record"}</small></td><td>{challenge?.name ?? "Challenge"}</td><td>{new Date(request.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}</td><td><div className="admin-row-actions"><button className="admin-button admin-button-primary admin-button-small" disabled={Boolean(busy)} onClick={() => void review(request, "approved")}>Approve</button><button className="admin-button admin-button-quiet admin-button-small" disabled={Boolean(busy)} onClick={() => void review(request, "rejected")}>Reject</button></div></td></tr>;})}</tbody></table></div><p className="admin-table-footnote">Approval creates the participant record. Rejected requests remain recorded; members cannot create duplicate requests for the same challenge.</p></section>

    <section className="admin-panel admin-table-panel" style={{ marginTop: 16 }}><div className="admin-panel-heading"><div><p className="admin-kicker">CHALLENGE CATALOG</p><h2>Challenges</h2></div></div><div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Challenge</th><th>Dates</th><th>Status</th><th>Participants</th><th>Actions</th></tr></thead><tbody>{loading ? <tr><td colSpan={5} className="admin-table-empty">Loading challenges…</td></tr> : rows.length === 0 ? <tr><td colSpan={5} className="admin-table-empty">No challenges created yet.</td></tr> : rows.map(row => <tr key={row.id}><td><b>{row.name}</b><small>{row.description}</small></td><td>{row.starts_on}<small>to {row.ends_on}</small></td><td>{row.status}</td><td>{row.participants?.length ?? 0}</td><td><div className="admin-row-actions"><button className="admin-icon-button" aria-label={`Edit ${row.name}`} onClick={() => open(row)} disabled={row.status === "closed"}><Edit3 size={15}/></button>{row.status !== "closed" && <button className="admin-button admin-button-quiet admin-button-small" onClick={() => void close(row)} disabled={Boolean(busy)}>Close</button>}</div></td></tr>)}</tbody></table></div><p className="admin-table-footnote">Only active, linked members can request to join. Closing a challenge preserves request and participant history.</p></section>

    {modal && <div className="admin-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setModal(false); }}><section className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="challenge-title"><header><div><p className="admin-kicker">CHALLENGE DETAILS</p><h2 id="challenge-title">{editing ? "Edit challenge" : "Create a challenge"}</h2></div><button className="admin-icon-button" type="button" onClick={() => setModal(false)} aria-label="Close"><X size={18}/></button></header><form className="admin-form admin-member-form" onSubmit={save}><label>Name<input required minLength={3} maxLength={120} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })}/></label><label>Status<select value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value as Draft["status"] })}><option value="draft">Draft</option><option value="published">Published</option><option value="closed">Closed</option></select></label><label>Start date<input required type="date" value={draft.starts_on} onChange={event => setDraft({ ...draft, starts_on: event.target.value })}/></label><label>End date<input required type="date" min={draft.starts_on} value={draft.ends_on} onChange={event => setDraft({ ...draft, ends_on: event.target.value })}/></label><label className="admin-form-wide">Description<textarea rows={3} maxLength={4000} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })}/></label><label>Rules<textarea rows={3} maxLength={4000} value={draft.rules} onChange={event => setDraft({ ...draft, rules: event.target.value })}/></label><label>Rewards<textarea rows={3} maxLength={1000} value={draft.rewards} onChange={event => setDraft({ ...draft, rewards: event.target.value })}/></label>{error && <p className="admin-form-error admin-form-wide" role="alert">{error}</p>}<div className="admin-form-actions admin-form-wide"><button type="button" className="admin-button admin-button-quiet" onClick={() => setModal(false)}>Cancel</button><button className="admin-button admin-button-primary" disabled={busy === "form"}>{busy === "form" ? "Saving…" : "Save challenge"}</button></div></form></section></div>}
  </>;
}
