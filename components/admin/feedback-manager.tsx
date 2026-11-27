"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Eye, EyeOff, MessageSquareText, Pencil, Pin, PinOff, Search, ThumbsDown, Trash2, X } from "lucide-react";
import { PaginationControls } from "@/components/admin/pagination-controls";
import { apiJson } from "@/components/admin/admin-data";
import { moveCursorStack } from "@/lib/gym-pagination";
import { gymFeedbackAdminMutationSchema } from "@/lib/gym-feedback-admin";
import styles from "./feedback-manager.module.css";

type Feedback = {
  id: string; name: string; message: string; rating: number; public_consent: boolean;
  status: "pending" | "approved" | "rejected" | "hidden"; is_pinned: boolean;
  created_at: string; updated_at: string; moderated_by: string | null; moderated_at: string | null;
  moderation_note: string; updated_by: string | null; is_published: boolean;
  published_at: string | null; published_by: string | null;
};
type PageData = { feedback: Feedback[]; page: number; pageSize: number; total: number; hasMore: boolean; nextCursor: { createdAt: string; id: string } | null };
type Mutation = "approve" | "reject" | "publish" | "hide" | "pin" | "unpin";
type EditDraft = { name: string; message: string; rating: number; publicConsent: boolean };
const blankDraft: EditDraft = { name: "", message: "", rating: 5, publicConsent: false };
const actionLabel: Record<Mutation, string> = { approve: "approved", reject: "rejected", publish: "published", hide: "hidden", pin: "pinned", unpin: "unpinned" };

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(value));
}

export function FeedbackManager() {
  const [rows, setRows] = useState<Feedback[]>([]);
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [rating, setRating] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const page = cursorStack.length;
  const [nextCursor, setNextCursor] = useState<PageData["nextCursor"]>(null);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<Feedback | null>(null);
  const [draft, setDraft] = useState<EditDraft>(blankDraft);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      const params = new URLSearchParams({ q: search, status, rating, from, to, page: String(page), pageSize: "25" });
      const cursor = cursorStack.at(-1);
      if (cursor) params.set("cursor", cursor);
      try {
        const result = await apiJson<PageData>(`/api/admin/feedback?${params}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setRows(result.feedback);
        setTotal(result.total);
        setHasMore(result.hasMore);
        setNextCursor(result.nextCursor);
      } catch (cause) {
        if (!controller.signal.aborted) setError((cause as Error).message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [search, status, rating, from, to, page, cursorStack, reload]);

  function resetPage() { setCursorStack([null]); }
  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(searchDraft.trim());
    resetPage();
  }

  async function mutate(row: Feedback, action: Mutation) {
    setBusyId(row.id); setError(""); setNotice("");
    try {
      await apiJson("/api/admin/feedback", { method: "PATCH", body: JSON.stringify({ id: row.id, action }) });
      setNotice(`Feedback ${actionLabel[action]} successfully.`);
      setReload((value) => value + 1);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusyId(""); }
  }

  function openEdit(row: Feedback) {
    setEditing(row);
    setDraft({ name: row.name, message: row.message, rating: row.rating, publicConsent: row.public_consent });
    setError(""); setNotice("");
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const parsed = gymFeedbackAdminMutationSchema.safeParse({ id: editing.id, action: "edit", ...draft });
    if (!parsed.success) { setError("Enter a name, 1–5 star rating, and feedback of 10–2,000 characters."); return; }
    setBusyId(editing.id); setError("");
    try {
      await apiJson("/api/admin/feedback", { method: "PATCH", body: JSON.stringify(parsed.data) });
      setEditing(null); setNotice("Feedback updated."); setReload((value) => value + 1);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusyId(""); }
  }

  async function deleteFeedback(row: Feedback) {
    if (!window.confirm(`Permanently delete feedback from ${row.name}? This cannot be undone.`)) return;
    setBusyId(row.id); setError(""); setNotice("");
    try {
      await apiJson("/api/admin/feedback", { method: "DELETE", body: JSON.stringify({ id: row.id }) });
      setNotice("Feedback deleted."); setReload((value) => value + 1);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusyId(""); }
  }

  return <>
    <div className="admin-page-heading"><div><p className="admin-kicker">COMMUNITY VOICE</p><h1>Feedback management</h1><p>Review submissions, approve and publish with consent, and manage featured feedback.</p></div></div>
    {error && <p className="admin-notice admin-notice-error" role="alert">{error}</p>}
    {notice && <p className="admin-notice admin-notice-success" role="status">{notice}</p>}
    <section className={`admin-panel admin-table-panel ${styles.panel}`}>
      <form className={`${styles.filters} admin-toolbar`} onSubmit={applySearch}>
        <label className={`admin-search ${styles.search}`}><Search size={16}/><span className="sr-only">Search by feedback name or text</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Search name or feedback text" maxLength={120}/></label>
        <button className="admin-button admin-button-primary admin-button-small" type="submit">Search</button>
        <label className={styles.filterLabel}>Status<select className="admin-select-compact" value={status} onChange={(event) => { setStatus(event.target.value); resetPage(); }}><option value="all">All statuses</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="hidden">Hidden</option></select></label>
        <label className={styles.filterLabel}>Rating<select className="admin-select-compact" value={rating} onChange={(event) => { setRating(event.target.value); resetPage(); }}><option value="all">All ratings</option>{[5,4,3,2,1].map((value) => <option key={value} value={value}>{value} star{value === 1 ? "" : "s"}</option>)}</select></label>
        <label className={`admin-date-control ${styles.date}`}>From<input type="date" value={from} onChange={(event) => { setFrom(event.target.value); resetPage(); }}/></label>
        <label className={`admin-date-control ${styles.date}`}>To<input type="date" value={to} onChange={(event) => { setTo(event.target.value); resetPage(); }}/></label>
        <span className="admin-result-count">{total} submissions</span>
      </form>
      {loading ? <p className={styles.empty} role="status">Loading feedback…</p>
        : rows.length === 0 ? <div className={styles.empty}><MessageSquareText size={25}/><b>No feedback matches these filters.</b><span>Try another status, rating, date range, or search.</span></div>
          : <div className={styles.list}>{rows.map((row) => <article className={styles.card} key={row.id}>
            <header className={styles.cardHeader}><div className={styles.identity}><strong>{row.name}</strong><span>Submitted {dateLabel(row.created_at)}</span></div><div className={styles.badges}><span className={`${styles.status} ${styles[`status_${row.status}`]}`}>{row.status}</span><span className={styles.rating}>{"★".repeat(row.rating)}<span>{"★".repeat(5-row.rating)}</span></span></div></header>
            <p className={styles.message}>{row.message}</p>
            <div className={styles.meta}><span>{row.public_consent ? "Public display consent given" : "Private · no public-display consent"}</span><span>{row.is_published ? `Published ${row.published_at ? dateLabel(row.published_at) : ""}` : "Not published"}</span>{row.is_pinned && <span className={styles.featured}>Pinned</span>}{row.moderated_at && <span>Last moderated {dateLabel(row.moderated_at)}</span>}</div>
            <div className={styles.actions}>
              {row.status !== "approved" && <button className="admin-button admin-button-small" disabled={Boolean(busyId)} onClick={() => void mutate(row,"approve")}><Check size={14}/>Approve</button>}
              {row.status !== "rejected" && <button className="admin-button admin-button-small" disabled={Boolean(busyId)} onClick={() => void mutate(row,"reject")}><ThumbsDown size={14}/>Reject</button>}
              {row.status === "approved" && !row.is_published && <button className="admin-button admin-button-primary admin-button-small" disabled={Boolean(busyId)||!row.public_consent} title={!row.public_consent ? "Public-display consent is required." : undefined} onClick={() => void mutate(row,"publish")}><Eye size={14}/>Publish</button>}
              {row.status !== "hidden" && <button className="admin-button admin-button-small" disabled={Boolean(busyId)} onClick={() => void mutate(row,"hide")}><EyeOff size={14}/>Hide</button>}
              {row.is_published && !row.is_pinned && <button className="admin-button admin-button-small" disabled={Boolean(busyId)} onClick={() => void mutate(row,"pin")}><Pin size={14}/>Pin</button>}
              {row.is_pinned && <button className="admin-button admin-button-small" disabled={Boolean(busyId)} onClick={() => void mutate(row,"unpin")}><PinOff size={14}/>Unpin</button>}
              <button className="admin-button admin-button-small" disabled={Boolean(busyId)} onClick={() => openEdit(row)}><Pencil size={14}/>Edit</button>
              <button className="admin-button admin-button-small admin-icon-danger" disabled={Boolean(busyId)} onClick={() => void deleteFeedback(row)}><Trash2 size={14}/>Delete</button>
            </div>
          </article>)}</div>}
      {!loading && total > 0 && <PaginationControls page={page} pageSize={25} total={total} hasMore={hasMore} onPageChange={(target) => setCursorStack((stack) => moveCursorStack(stack,target,nextCursor))}/>}
    </section>
    {editing && <div className="admin-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditing(null); }}><section className={`admin-modal ${styles.editModal}`} role="dialog" aria-modal="true" aria-labelledby="feedback-edit-title"><header><div><p className="admin-kicker">EDIT SUBMISSION</p><h2 id="feedback-edit-title">Feedback from {editing.name}</h2><p className="admin-modal-subtitle">Editing does not change approval status. Removing consent unpublishes the feedback.</p></div><button className="admin-icon-button" onClick={() => setEditing(null)} aria-label="Close edit dialog"><X size={18}/></button></header><form className="admin-form" onSubmit={saveEdit}>
      <label>Name<input required minLength={2} maxLength={80} value={draft.name} onChange={(event) => setDraft({...draft,name:event.target.value})}/></label>
      <label>Rating<select value={draft.rating} onChange={(event) => setDraft({...draft,rating:Number(event.target.value)})}>{[5,4,3,2,1].map((value)=><option key={value} value={value}>{value} star{value===1?"":"s"}</option>)}</select></label>
      <label className={styles.wide}>Feedback<textarea required minLength={10} maxLength={2000} rows={6} value={draft.message} onChange={(event) => setDraft({...draft,message:event.target.value})}/></label>
      <label className={styles.consent}><input type="checkbox" checked={draft.publicConsent} onChange={(event) => setDraft({...draft,publicConsent:event.target.checked})}/>Public display consent given</label>
      {error && <p className="admin-form-error" role="alert">{error}</p>}
      <div className="admin-form-actions"><button type="button" className="admin-button admin-button-quiet" onClick={() => setEditing(null)}>Cancel</button><button className="admin-button admin-button-primary" disabled={Boolean(busyId)}>{busyId?"Saving…":"Save feedback"}</button></div>
    </form></section></div>}
  </>;
}