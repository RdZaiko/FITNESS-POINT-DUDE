"use client";

import { useEffect, useState } from "react";
import { CalendarDays, ImageOff, Pin, RefreshCw, Tag } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loadPublicGymEventsOffers, type PublicGymEventOffer } from "@/lib/gym-events-offers";
import styles from "./events-offers.module.css";

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; entries: PublicGymEventOffer[] };

function formatDate(value: string) {
  const date = new Date(`${value}T12:00:00+05:30`);
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

export function EventsOffersList() {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const entries = await loadPublicGymEventsOffers(createClient());
        if (active) setState({ status: "ready", entries });
      } catch {
        if (active) setState({ status: "error" });
      }
    }

    void load();
    return () => { active = false; };
  }, [attempt]);

  if (state.status === "loading") {
    return <div className={`gym-public-panel ${styles.state}`} role="status" aria-live="polite">Loading current events and offers…</div>;
  }

  if (state.status === "error") {
    return (
      <div className={`gym-public-panel ${styles.state}`} role="alert">
        <b>Events and offers couldn’t be loaded.</b>
        <p>Please try again in a moment.</p>
        <button className="button button-outline" type="button" onClick={() => { setState({ status: "loading" }); setAttempt((value) => value + 1); }}>
          <RefreshCw size={15} /> Try again
        </button>
      </div>
    );
  }

  if (state.entries.length === 0) {
    return (
      <div className={`gym-public-panel ${styles.state}`}>
        <div className={styles.emptyIcon}><CalendarDays size={22} /></div>
        <h2>Nothing scheduled right now</h2>
        <p>There are no active events or offers at the moment. Check back soon for the next update.</p>
      </div>
    );
  }

  return (
    <div className={styles.grid}>
      {state.entries.map((entry) => (
        <article className={`gym-public-panel ${styles.card}`} key={entry.id}>
          {entry.image_url ? (
            <div className={styles.imageFrame}>
              {/* Public image URLs can use gym-owned storage or a supplied HTTPS image host. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={entry.image_url} alt={entry.title} loading="lazy" />
            </div>
          ) : (
            <div className={styles.imagePlaceholder} aria-hidden="true"><ImageOff size={25} /></div>
          )}
          <div className={styles.cardBody}>
            <div className={styles.badges}>
              <span className={styles.type}><Tag size={13} />{entry.event_type === "event" ? "EVENT" : "OFFER"}</span>
              {entry.is_pinned && <span className={styles.pinned}><Pin size={12} fill="currentColor" />FEATURED</span>}
            </div>
            <h2>{entry.title}</h2>
            <p className={styles.description}>{entry.description}</p>
            <div className={styles.dates}><CalendarDays size={15} /><span>{formatDate(entry.start_date)}{entry.start_date === entry.end_date ? "" : ` – ${formatDate(entry.end_date)}`}</span></div>
          </div>
        </article>
      ))}
    </div>
  );
}