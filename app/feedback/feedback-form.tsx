"use client";

import Script from "next/script";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, LoaderCircle, Send, Star } from "lucide-react";
import styles from "./feedback.module.css";

type SubmissionState = { kind: "idle" | "success" | "error"; message: string };
type TurnstileRenderOptions = {
  sitekey: string;
  action: "feedback_submit";
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": () => void;
};
type TurnstileApi = {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";

async function requestFeedbackSession(): Promise<boolean> {
  try {
    const response = await fetch("/api/feedback/session", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function FeedbackForm() {
  const [rating, setRating] = useState(0);
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<SubmissionState>({ kind: "idle", message: "" });
  const [sessionState, setSessionState] = useState<"loading" | "ready" | "error">("loading");
  const [scriptReady, setScriptReady] = useState(false);
  const [widgetState, setWidgetState] = useState<"loading" | "ready" | "error">(turnstileSiteKey ? "loading" : "error");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [challengeMessage, setChallengeMessage] = useState("");
  const widgetContainer = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void requestFeedbackSession().then((ready) => {
      if (!active) return;
      setSessionState(ready ? "ready" : "error");
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!turnstileSiteKey || !scriptReady) return;
    const api = window.turnstile;
    const container = widgetContainer.current;
    if (!api || !container) {
      queueMicrotask(() => setWidgetState("error"));
      return;
    }

    let id: string;
    try {
      id = api.render(container, {
        sitekey: turnstileSiteKey,
        action: "feedback_submit",
        callback: (token) => {
          setTurnstileToken(token);
          setChallengeMessage("");
        },
        "expired-callback": () => {
          setTurnstileToken("");
          setChallengeMessage("Verification expired. Complete the challenge again.");
        },
        "error-callback": () => {
          setTurnstileToken("");
          setChallengeMessage("Verification could not load. Please try again.");
        },
      });
    } catch {
      queueMicrotask(() => setWidgetState("error"));
      return;
    }

    widgetId.current = id;
    queueMicrotask(() => setWidgetState("ready"));
    return () => {
      api.remove(id);
      if (widgetId.current === id) widgetId.current = null;
    };
  }, [scriptReady]);

  function resetChallenge() {
    setTurnstileToken("");
    const id = widgetId.current;
    if (id && window.turnstile) window.turnstile.reset(id);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (sessionState !== "ready") {
      setState({ kind: "error", message: "A secure feedback session is not ready. Refresh the page and try again." });
      return;
    }
    if (!turnstileToken) {
      setState({ kind: "error", message: "Complete the verification challenge before submitting." });
      return;
    }

    const form = event.currentTarget;
    const data = new FormData(form);
    setState({ kind: "idle", message: "" });
    setPending(true);
    try {
      const sessionReady = await requestFeedbackSession();
      if (!sessionReady) {
        setSessionState("error");
        setState({ kind: "error", message: "A secure feedback session could not be refreshed. Reload the page and try again." });
        return;
      }
      setSessionState("ready");

      const response = await fetch("/api/feedback", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: data.get("name"),
          rating,
          message: data.get("message"),
          publicConsent: data.get("publicConsent") === "on",
          turnstileToken,
          website: data.get("website"),
        }),
      });
      const result = await response.json().catch(() => null) as { message?: string; error?: string } | null;
      if (!response.ok) {
        setState({ kind: "error", message: result?.error ?? "We could not submit your feedback. Please try again." });
        return;
      }
      setState({ kind: "success", message: result?.message ?? "Thank you for your feedback." });
      form.reset();
      setRating(0);
    } catch {
      setState({ kind: "error", message: "We could not reach the gym server. Check your connection and try again." });
    } finally {
      resetChallenge();
      setPending(false);
    }
  }

  const canSubmit = !pending && rating > 0 && sessionState === "ready" && widgetState === "ready" && turnstileToken.length > 0;

  return <form className={styles.form} onSubmit={submit}>
    {turnstileSiteKey && <Script
      src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
      strategy="afterInteractive"
      onReady={() => setScriptReady(true)}
      onError={() => setWidgetState("error")}
    />}
    <div className={styles.field}>
      <label htmlFor="feedback-name">Your name</label>
      <input id="feedback-name" name="name" autoComplete="name" minLength={2} maxLength={80} required placeholder="How should we address you?" />
    </div>
    <fieldset className={styles.ratingField}>
      <legend>Your rating</legend>
      <div className={styles.stars} role="radiogroup" aria-label="Rate your experience from 1 to 5 stars">
        {[1, 2, 3, 4, 5].map((value) => <button key={value} type="button" role="radio" aria-checked={rating === value}
          aria-label={`${value} ${value === 1 ? "star" : "stars"}`} className={`${styles.starButton} ${rating >= value ? styles.selectedStar : ""}`}
          onClick={() => setRating(value)} onKeyDown={(event) => {
            if (event.key === "ArrowRight" || event.key === "ArrowUp") { event.preventDefault(); setRating(Math.min(5, value + 1)); }
            if (event.key === "ArrowLeft" || event.key === "ArrowDown") { event.preventDefault(); setRating(Math.max(1, value - 1)); }
          }}><Star size={28} fill={rating >= value ? "currentColor" : "none"} /></button>)}
      </div>
      <span className={styles.ratingHint}>{rating ? `${rating} out of 5` : "Select a star rating"}</span>
    </fieldset>
    <div className={styles.field}>
      <label htmlFor="feedback-message">Your feedback</label>
      <textarea id="feedback-message" name="message" minLength={10} maxLength={2000} rows={6} required placeholder="Tell us about your experience at Fitness Point Dude." />
      <span className={styles.fieldHint}>10–2,000 characters</span>
    </div>
    <label className={styles.consent}>
      <input name="publicConsent" type="checkbox" />
      <span>I give Fitness Point Dude permission to display my name and feedback publicly if it is approved. My feedback can still be sent without public display consent.</span>
    </label>
    <div className={styles.honeypot} aria-hidden="true">
      <label htmlFor="feedback-website">Leave this field blank</label>
      <input id="feedback-website" name="website" type="text" autoComplete="off" tabIndex={-1} />
    </div>
    {!turnstileSiteKey && <p className={styles.error} role="status">Secure verification is not configured. Feedback cannot be submitted right now.</p>}
    {turnstileSiteKey && widgetState === "loading" && <p className={styles.fieldHint} role="status">Loading secure verification…</p>}
    {widgetState === "error" && turnstileSiteKey && <p className={styles.error} role="status">Secure verification could not load. Please reload and try again.</p>}
    {challengeMessage && <p className={styles.error} role="status">{challengeMessage}</p>}
    <div ref={widgetContainer} aria-label="Turnstile security verification" />
    {sessionState === "loading" && <p className={styles.fieldHint} role="status">Preparing a secure feedback session…</p>}
    {sessionState === "error" && <p className={styles.error} role="status">A secure feedback session is unavailable. Reload the page and try again.</p>}
    <button className="button button-red" type="submit" disabled={!canSubmit}>
      {pending ? <LoaderCircle className={styles.spinner} size={17} /> : <Send size={16} />}{pending ? "Submitting…" : "Send feedback"}
    </button>
    {state.message && <p className={`${styles.status} ${state.kind === "success" ? styles.success : styles.error}`} role="status" aria-live="polite">
      {state.kind === "success" && <CheckCircle2 size={17} />}{state.message}
    </p>}
  </form>;
}
