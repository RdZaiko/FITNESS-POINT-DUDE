"use client";

import { useEffect, useState, type FormEvent } from "react";
import Image from "next/image";
import { Archive, CalendarDays, Edit3, Eye, EyeOff, Image as ImageIcon, Pin, PinOff, Plus, Tag, Trash2, X } from "lucide-react";
import { apiJson } from "@/components/admin/admin-data";
import { gymEventOfferDraftSchema, type GymEventOfferStatus } from "@/lib/gym-events-offers-admin";
import type { PublicGymEventOffer } from "@/lib/gym-events-offers";
import styles from "./events-offers-manager.module.css";

type EventOffer = PublicGymEventOffer & { status: GymEventOfferStatus };
type Draft = Omit<PublicGymEventOffer, "id" | "is_pinned" | "created_at">;
type StatusFilter = "all" | GymEventOfferStatus;
const blankDraft = (): Draft => ({ title: "", description: "", image_url: "", event_type: "event", start_date: "", end_date: "" });
const statusLabels: Record<GymEventOfferStatus, string> = { draft: "Draft", published: "Published", hidden: "Hidden", archived: "Archived" };

type EventsResponse = { events: EventOffer[] };

export function EventsOffersManager() {
  const [rows, setRows] = useState<EventOffer[]>([]);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<EventOffer | null>(null);
  const [draft, setDraft] = useState<Draft>(blankDraft());
  const [formError, setFormError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      try {
        const result = await apiJson<EventsResponse>(`/api/admin/events-offers?status=${status}`, { signal: controller.signal });
        if (!controller.signal.aborted) setRows(result.events);
      } catch (cause) {
        if (!controller.signal.aborted) setError((cause as Error).message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [status, reload]);

  function openEditor(row?: EventOffer) {
    setEditing(row ?? null);
    setDraft(row ? {
      title: row.title,
      description: row.description,
      image_url: row.image_url,
      event_type: row.event_type,
      start_date: row.start_date,
      end_date: row.end_date,
    } : blankDraft());
    setFormError("");
    setModal(true);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = gymEventOfferDraftSchema.safeParse(draft);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Check the event or offer details.");
      return;
    }
    setBusy("form");
    setFormError("");
    setError("");
    setNotice("");
    try {
      if (editing) {
        await apiJson(`/api/admin/events-offers/${editing.id}`, { method: "PATCH", body: JSON.stringify({ action: "edit", id: editing.id, ...parsed.data }) });
        setNotice("Event or offer updated.");
      } else {
        await apiJson("/api/admin/events-offers", { method: "POST", body: JSON.stringify(parsed.data) });
        setNotice("Event or offer saved as a draft.");
      }
      setModal(false);
      setReload((value) => value + 1);
    } catch (cause) {
      setFormError((cause as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function mutate(row: EventOffer, action: "publish" | "hide" | "pin" | "unpin" | "archive") {
    if (action === "archive" && !window.confirm(`Archive “${row.title}”? It will no longer appear in public listings.`)) return;
    setBusy(row.id);
    setError("");
    setNotice("");
    try {
      await apiJson(`/api/admin/events-offers/${row.id}`, { method: "PATCH", body: JSON.stringify({ action, id: row.id }) });
      const labels = { publish: "published", hide: "hidden", pin: "pinned", unpin: "unpinned", archive: "archived" };
      setNotice(`“${row.title}” ${labels[action]}.`);
      setReload((value) => value + 1);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function remove(row: EventOffer) {
    if (!window.confirm(`Delete “${row.title}” permanently? This cannot be undone.`)) return;
    setBusy(row.id);
    setError("");
    setNotice("");
    try {
      await apiJson(`/api/admin/events-offers/${row.id}`, { method: "DELETE", body: JSON.stringify({ id: row.id }) });
      setNotice("Event or offer deleted.");
      setReload((value) => value + 1);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy("");
    }
  }

  return <>
    <div className="admin-page-heading">
      <div><p className="admin-kicker">PUBLIC UPDATES</p><h1>Events &amp; Offers</h1><p>Create gym events and offers. Only published entries within their dates appear publicly.</p></div>
      <button className="admin-button admin-button-primary" type="button" onClick={() => openEditor()}><Plus size={16} /> New entry</button>
    </div>
    {error && <p className="admin-notice admin-notice-error" role="alert">{error}</p>}
    {notice && <p className="admin-notice admin-notice-success" role="status">{notice}</p>}
    <section className={`admin-panel admin-table-panel ${styles.panel}`}>
      <div className={`admin-toolbar ${styles.toolbar}`}>
        <label className={styles.filter}>Status<select className="admin-select-compact" value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)}><option value="all">All statuses</option><option value="draft">Draft</option><option value="published">Published</option><option value="hidden">Hidden</option><option value="archived">Archived</option></select></label>
        <span className="admin-result-count">{rows.length} {rows.length === 1 ? "entry" : "entries"} · latest 200</span>
      </div>
      {loading ? <p className={styles.empty} role="status">Loading events and offers…</p>
        : rows.length === 0 ? <div className={styles.empty}><CalendarDays size={25} /><b>No entries found.</b><span>Create an event or offer to get started.</span></div>
          : <div className={styles.list}>{rows.map((row) => <article className={styles.card} key={row.id}>
            <div className={styles.thumbnail}>
              {row.image_url ? <><Image src={row.image_url} alt="" width={320} height={160} unoptimized /></> : <ImageIcon size={19} aria-hidden="true" />}
            </div>
            <div className={styles.details}>
              <div className={styles.cardTop}><div className={styles.titleLine}><span className={styles.type}><Tag size={13} />{row.event_type}</span><span className={`${styles.status} ${styles[`status_${row.status}`]}`}>{statusLabels[row.status]}</span>{row.is_pinned && <span className={styles.pinned}><Pin size={12} fill="currentColor" />Pinned</span>}</div><h2>{row.title}</h2></div>
              <p className={styles.description}>{row.description}</p>
              <div className={styles.date}><CalendarDays size={14} />{row.start_date} – {row.end_date}</div>
              <div className={styles.actions}>
                {row.status !== "published" && <button className="admin-button admin-button-primary admin-button-small" type="button" disabled={Boolean(busy)} onClick={() => void mutate(row, "publish")}><Eye size={14} />Publish</button>}
                {row.status !== "hidden" && row.status !== "archived" && <button className="admin-button admin-button-small" type="button" disabled={Boolean(busy)} onClick={() => void mutate(row, "hide")}><EyeOff size={14} />Hide</button>}
                {row.status === "published" && !row.is_pinned && <button className="admin-button admin-button-small" type="button" disabled={Boolean(busy)} onClick={() => void mutate(row, "pin")}><Pin size={14} />Pin</button>}
                {row.is_pinned && <button className="admin-button admin-button-small" type="button" disabled={Boolean(busy)} onClick={() => void mutate(row, "unpin")}><PinOff size={14} />Unpin</button>}
                {row.status !== "archived" && <button className="admin-button admin-button-small" type="button" disabled={Boolean(busy)} onClick={() => void mutate(row, "archive")}><Archive size={14} />Archive</button>}
                <button className="admin-button admin-button-small" type="button" disabled={Boolean(busy)} onClick={() => openEditor(row)}><Edit3 size={14} />Edit</button>
                <button className="admin-button admin-button-small admin-icon-danger" type="button" disabled={Boolean(busy)} onClick={() => void remove(row)}><Trash2 size={14} />Delete</button>
              </div>
            </div>
          </article>)}</div>}
      {!loading && rows.length >= 200 && <p className="admin-table-footnote">Showing the 200 most recently created entries. Use the status filter to narrow the list.</p>}
    </section>
    {modal && <div className="admin-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setModal(false); }}><section className={`admin-modal ${styles.modal}`} role="dialog" aria-modal="true" aria-labelledby="event-offer-title">
      <header><div><p className="admin-kicker">EVENT DETAILS</p><h2 id="event-offer-title">{editing ? "Edit entry" : "Create an event or offer"}</h2><p className="admin-modal-subtitle">New entries are saved as drafts and remain private until published.</p></div><button className="admin-icon-button" type="button" onClick={() => setModal(false)} aria-label="Close editor"><X size={18} /></button></header>
      <form className={`admin-form ${styles.form}`} onSubmit={save}>
        <label>Title<input required minLength={3} maxLength={120} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
        <label>Type<select value={draft.event_type} onChange={(event) => setDraft({ ...draft, event_type: event.target.value as Draft["event_type"] })}><option value="event">Event</option><option value="offer">Offer</option></select></label>
        <label className={styles.wide}>Description<textarea required maxLength={5000} rows={5} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
        <label className={styles.wide}>Image URL <span className="admin-optional">Optional · HTTPS or site-relative path</span><input type="text" inputMode="url" maxLength={1000} placeholder="https://… or /images/…" value={draft.image_url} onChange={(event) => setDraft({ ...draft, image_url: event.target.value })} /></label>
        <label>Start date<input required type="date" value={draft.start_date} onChange={(event) => setDraft({ ...draft, start_date: event.target.value, end_date: event.target.value && event.target.value > draft.end_date ? event.target.value : draft.end_date })} /></label>
        <label>End date<input required type="date" min={draft.start_date || undefined} value={draft.end_date} onChange={(event) => setDraft({ ...draft, end_date: event.target.value })} /></label>
        {formError && <p className={`admin-form-error ${styles.wide}`} role="alert">{formError}</p>}
        <div className={`admin-form-actions ${styles.wide}`}><button type="button" className="admin-button admin-button-quiet" disabled={Boolean(busy)} onClick={() => setModal(false)}>Cancel</button><button className="admin-button admin-button-primary" disabled={Boolean(busy)}>{busy ? "Saving…" : editing ? "Save changes" : "Save draft"}</button></div>
      </form>
    </section></div>}
  </>;
}