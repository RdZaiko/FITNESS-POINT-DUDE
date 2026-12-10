import { Suspense } from "react";
import { connection } from "next/server";
import { Star } from "lucide-react";
import { GymNav } from "@/components/gym-nav";
import { createClient } from "@/lib/supabase/server";
import { FeedbackForm } from "./feedback-form";
import styles from "./feedback.module.css";

export const metadata = {
  title: "Share Your Feedback | Fitness Point Dude",
  description: "Share your experience at Fitness Point Dude. Public feedback is shown only with your consent and after gym review.",
};

type Feedback = { id: string; name: string; message: string; rating: number; is_pinned: boolean; created_at: string };

async function FeedbackReviews() {
  // Supabase SSR session loading may read Date.now() internally. Keep it out
  // of the Cache Components prerender and render it only for a real request.
  await connection();

  let entries: Feedback[] = [];
  let configured = true;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("gym_feedback_public")
      .select("id,name,message,rating,is_pinned,created_at")
      .order("is_pinned", { ascending: false }).order("created_at", { ascending: false }).limit(30);
    if (error) configured = false;
    else entries = (data ?? []) as Feedback[];
  } catch { configured = false; }

  return <>
    {!configured ? <div className="gym-public-panel" role="status"><b>Feedback is being set up.</b><p>The feedback database migration and Supabase connection must be ready before reviews can be listed. You can still contact the gym directly.</p></div>
      : entries.length === 0 ? <div className="gym-public-panel"><p>Approved community feedback will appear here with permission from the person who shared it.</p></div>
        : <div className={styles.reviewGrid}>{entries.map((entry) => <article className={`gym-public-panel ${styles.review}`} key={entry.id}>
          {entry.is_pinned && <span className={styles.pinned}>FEATURED</span>}
          <div className={styles.reviewStars} aria-label={`${entry.rating} out of 5 stars`}>{Array.from({ length: 5 }, (_, index) => <Star key={index} size={15} fill={index < entry.rating ? "currentColor" : "none"} />)}</div>
          <blockquote>{entry.message}</blockquote>
          <footer><strong>{entry.name}</strong><time dateTime={entry.created_at}>{new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(entry.created_at))}</time></footer>
        </article>)}</div>}
  </>;
}

export default function FeedbackPage() {
  return <main className={`gym-subpage ${styles.page}`}>
    <GymNav home />
    <section className="section"><div className="container">
      <div className="section-top">
        <div><div className="eyebrow"><span />YOUR EXPERIENCE MATTERS</div><h1>Tell us how we’re doing.<br /><em>Help us get stronger.</em></h1></div>
        <p>Your honest feedback helps us make every visit better. Every submission is reviewed by our team before anything is displayed.</p>
      </div>
      <div className={styles.layout}>
        <section className={`gym-public-panel ${styles.formPanel}`} aria-labelledby="feedback-form-title">
          <div className="eyebrow"><span />LEAVE A REVIEW</div><h2 id="feedback-form-title">Share your experience</h2>
          <p>Your feedback is private by default. It will only appear publicly if you choose to give consent and our team approves it.</p>
          <FeedbackForm />
        </section>
        <section className={styles.publicSection} aria-labelledby="community-feedback-title">
          <div className="eyebrow"><span />FROM OUR COMMUNITY</div><h2 id="community-feedback-title">Member feedback</h2>
          <Suspense fallback={<div className="gym-public-panel" role="status" aria-busy="true"><p>Loading member feedback…</p></div>}>
            <FeedbackReviews />
          </Suspense>
        </section>
      </div>
    </div></section>
  </main>;
}
