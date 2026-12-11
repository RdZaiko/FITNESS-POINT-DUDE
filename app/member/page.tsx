import Link from "next/link";
import { redirect } from "next/navigation";
import { getIndiaDate } from "@/lib/gym-management";
import { getGymMemberAuthContext } from "@/lib/gym-member-session-auth";
import { MemberActions } from "@/components/member-actions";
import { MemberAccountControls } from "@/components/member-account-controls";
import { MemberChallengeProgress } from "@/components/member-challenge-progress";
import { isMissingRelationError } from "@/lib/gym-schema-compat";
import "../admin/admin.css";
import "./member-dashboard.css";

export const metadata = { title: "Member Dashboard | Fitness Point Dude" };

type Exercise = "deadlift" | "bench_press" | "squat";
type Score = { id: string; exercise: Exercise; score_kg: number | string; recorded_on: string; status: string; public_consent: boolean };
type Attendance = { id: string; attendance_date: string; checked_in_at: string | null; verification_status: string | null };
type Fee = { id: string; description: string; amount: number | string; due_date: string; amount_paid: number | string; balance: number | string; status: string };
type Payment = { id: string; fee_id: string; amount: number | string; payment_method: string; paid_on: string; reference: string | null };
type ChallengeInfo = { name: string; starts_on: string; ends_on: string };
type RequestChallengeInfo = { name: string };
type Challenge = { id: string; status: string; progress: string; challenge: ChallengeInfo | ChallengeInfo[] | null };
type JoinRequest = { id: string; challenge_id: string; status: "pending" | "approved" | "rejected"; created_at: string; challenge: RequestChallengeInfo | RequestChallengeInfo[] | null };
type OverallRank = { rank: number; member_name: string; deadlift_kg: number | string; bench_press_kg: number | string; squat_kg: number | string; total_kg: number | string };
type LiftRank = { rank: number; member_name: string; exercise: Exercise; score_kg: number | string; recorded_on: string };

function firstRelation<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

const exercises: { key: Exercise; label: string; short: string }[] = [
  { key: "deadlift", label: "Deadlift", short: "DL" },
  { key: "bench_press", label: "Bench press", short: "BP" },
  { key: "squat", label: "Squat", short: "SQ" },
];

function money(value: number | string) {
  return `₹${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() ?? "").join("") || "FP";
}

function StrengthChart({ points, label }: { points: Score[]; label: string }) {
  if (points.length < 2) return <div className="member-chart-empty">Add more approved records to see your progress line.</div>;
  const sorted = [...points].sort((a, b) => a.recorded_on.localeCompare(b.recorded_on));
  const values = sorted.map(point => Number(point.score_kg));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(max - min, max * 0.08, 1);
  const coordinates = values.map((value, index) => ({
    x: 12 + (index / (values.length - 1)) * 276,
    y: 78 - ((value - (min - range * 0.15)) / (range * 1.3)) * 60,
    value,
    date: sorted[index].recorded_on,
  }));
  const path = coordinates.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
  return <div className="member-chart-wrap">
    <svg className="member-strength-chart" viewBox="0 0 300 100" role="img" aria-label={`${label} approved score history`}>
      {[20, 48, 76].map(y => <line key={y} x1="10" x2="290" y1={y} y2={y} className="member-chart-grid" />)}
      <path d={path} className="member-chart-line" />
      {coordinates.map((point, index) => <circle key={`${point.date}-${index}`} cx={point.x} cy={point.y} r="3.5" className="member-chart-point"><title>{`${point.date}: ${point.value} kg`}</title></circle>)}
    </svg>
    <div className="member-chart-labels"><span>{sorted[0].recorded_on}</span><span>{sorted.at(-1)?.recorded_on}</span></div>
  </div>;
}

function AttendanceChart({ rows }: { rows: Attendance[] }) {
  if (rows.length < 2) return <div className="member-chart-empty">Attendance history will appear here as visits are recorded.</div>;
  const counts = new Map<string, number>();
  for (const row of rows) {
    const month = row.attendance_date.slice(0, 7);
    counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  const months = [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-6);
  const max = Math.max(...months.map(([, count]) => count), 1);
  return <div className="member-attendance-chart" role="img" aria-label="Recorded gym visits by month">
    {months.map(([month, count]) => <div className="member-attendance-bar" key={month}>
      <span className="member-attendance-count">{count}</span>
      <div className="member-attendance-track"><i style={{ height: `${Math.max(10, (count / max) * 100)}%` }} /></div>
      <span className="member-attendance-month">{month}</span>
    </div>)}
  </div>;
}

function SectionHeading({ index, eyebrow, title, detail }: { index: string; eyebrow: string; title: string; detail?: string }) {
  return <div className="member-section-heading"><span className="member-section-index">{index}</span><div><p className="member-eyebrow">{eyebrow}</p><h2>{title}</h2>{detail && <p className="member-section-detail">{detail}</p>}</div></div>;
}

function EmptyRow({ columns, children }: { columns: number; children: string }) {
  return <tr><td colSpan={columns} className="member-empty-cell">{children}</td></tr>;
}

export default async function MemberDashboardPage() {
  const context = await getGymMemberAuthContext();
  if (!context) redirect("/member/login?next=%2Fmember");
  const { supabase, member } = context;
  if (member.status !== "active" || (member.membership_end && member.membership_end < getIndiaDate())) {
    return <main className="member-dashboard"><header className="member-topbar"><Link href="/" className="member-brand"><span>FPD</span><b>FITNESS POINT DUDE</b></Link></header><section className="member-shell"><div className="member-panel member-access-card"><p className="member-eyebrow">MEMBER PORTAL / ACCESS CHECK</p><h1>Access is not active</h1><p>Your account may not be linked to an active membership. Please contact the gym team for help.</p><Link href="/member/login" className="member-action-button">Return to sign in</Link></div></section></main>;
  }

  const [attendanceResult, feeResult, scoreResult, challengeResult, requestResult, overallResult, liftRankResult, deadliftBestResult, benchBestResult, squatBestResult] = await Promise.all([
    supabase.from("gym_attendance").select("id,attendance_date,checked_in_at,verification_status").eq("member_id", member.id).order("attendance_date", { ascending: false }).limit(50),
    supabase.from("gym_fee_balances").select("id,description,amount,due_date,amount_paid,balance,status").eq("member_id", member.id).order("due_date", { ascending: false }).limit(50),
    supabase.from("gym_workout_scores").select("id,exercise,score_kg,recorded_on,status,public_consent").eq("member_id", member.id).order("recorded_on", { ascending: false }).limit(1000),
    supabase.from("gym_challenge_participants").select("id,status,progress,challenge:gym_challenges(name,starts_on,ends_on)").eq("member_id", member.id).neq("status", "withdrawn").order("joined_at", { ascending: false }).limit(100),
    supabase.from("gym_challenge_join_requests").select("id,challenge_id,status,created_at,challenge:gym_challenges(name)").eq("member_id", member.id).order("created_at", { ascending: false }).limit(100),
    supabase.rpc("gym_public_strength_overall"),
    supabase.rpc("gym_public_strength_leaderboard"),
    supabase.from("gym_workout_scores").select("score_kg").eq("member_id", member.id).eq("exercise", "deadlift").eq("status", "approved").order("score_kg", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("gym_workout_scores").select("score_kg").eq("member_id", member.id).eq("exercise", "bench_press").eq("status", "approved").order("score_kg", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("gym_workout_scores").select("score_kg").eq("member_id", member.id).eq("exercise", "squat").eq("status", "approved").order("score_kg", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const attendance = (attendanceResult.data ?? []) as Attendance[];
  const fees = (feeResult.data ?? []) as Fee[];
  const scores = (scoreResult.data ?? []) as Score[];
  const challenges = (challengeResult.data ?? []) as Challenge[];
  const joinRequests = (requestResult.data ?? []) as JoinRequest[];
  const joinRequestTableMissing = isMissingRelationError(requestResult.error, "gym_challenge_join_requests");
  const joinRequestStateAvailable = !requestResult.error || joinRequestTableMissing;
  const overallRanks = (overallResult.data ?? []) as OverallRank[];
  const liftRanks = (liftRankResult.data ?? []) as LiftRank[];
  const feeIds = fees.map(fee => fee.id);
  const paymentResult = feeIds.length
    ? await supabase.from("gym_payments").select("id,fee_id,amount,payment_method,paid_on,reference").in("fee_id", feeIds).order("paid_on", { ascending: false }).limit(100)
    : { data: [], error: null };
  const payments = (paymentResult.data ?? []) as Payment[];
  const dbReady = !attendanceResult.error && !feeResult.error && !scoreResult.error && !challengeResult.error && joinRequestStateAvailable && !overallResult.error && !liftRankResult.error && !paymentResult.error && !deadliftBestResult.error && !benchBestResult.error && !squatBestResult.error;
  const approvedScores = scores.filter(score => score.status === "approved");
  const pendingScores = scores.filter(score => score.status === "pending").length;
  const bestByExercise: Record<Exercise, number> = {
    deadlift: Number(deadliftBestResult.data?.score_kg ?? 0),
    bench_press: Number(benchBestResult.data?.score_kg ?? 0),
    squat: Number(squatBestResult.data?.score_kg ?? 0),
  };
  const membershipRemaining = member.membership_end ? Math.max(0, Math.ceil((Date.parse(`${member.membership_end}T00:00:00Z`) - Date.parse(`${getIndiaDate()}T00:00:00Z`)) / 86_400_000)) : null;
  const membershipTermPercent = member.membership_start && member.membership_end
    ? Math.max(0, Math.min(100, ((Date.parse(`${member.membership_end}T00:00:00Z`) - Date.parse(`${getIndiaDate()}T00:00:00Z`)) / Math.max(1, Date.parse(`${member.membership_end}T00:00:00Z`) - Date.parse(`${member.membership_start}T00:00:00Z`))) * 100))
    : null;
  const balanceTotal = fees.reduce((sum, fee) => sum + Number(fee.balance), 0);
  const activeChallengeCount = challenges.filter(challenge => challenge.status === "joined").length;

  return <main className="member-dashboard">
    <header className="member-topbar"><Link href="/" className="member-brand"><span>FPD</span><b>FITNESS POINT DUDE</b></Link><div className="member-topbar-right"><span className="member-online"><i /> MEMBER PORTAL</span><MemberAccountControls /></div></header>
    <div className="member-shell">
      <section className="member-hero"><div className="member-hero-copy"><p className="member-eyebrow">FITNESS POINT DUDE <span>/</span> MEMBER COMMAND CENTER</p><h1>Welcome back,<br/><em>{member.full_name}</em></h1><p className="member-hero-subtitle">Your membership, strength records and training history—together in one place.</p><div className="member-hero-links"><Link href="/challenges" className="member-action-button">Explore challenges <span aria-hidden="true">↗</span></Link><span className="member-code">MEMBER ID <b>{member.member_code}</b></span></div></div><div className="member-hero-badge" aria-hidden="true"><span>FPD</span><i>MEMBER</i></div><div className="member-hero-scan" aria-hidden="true" /></section>
      {!dbReady && <div className="member-alert" role="status"><b>Some records are unavailable.</b><span>We could not load every member portal section. Available sections show only records returned by the database.</span></div>}

      <section className="member-section" aria-labelledby="member-profile-title"><SectionHeading index="01" eyebrow="YOUR MEMBERSHIP" title="Profile & plan" detail="Account details and membership standing." /><div className="member-profile-grid">
        <article className="member-panel member-profile-card"><div className="member-avatar">{initials(member.full_name)}</div><div className="member-profile-main"><p className="member-eyebrow">MEMBER PROFILE</p><h3>{member.full_name}</h3><p>{member.phone_e164}</p></div><span className="member-status"><i />{member.status}</span><div className="member-profile-facts"><div><span>Member code</span><b>{member.member_code}</b></div><div><span>Plan</span><b>{member.membership_plan || "Not recorded"}</b></div><div><span>Membership began</span><b>{member.membership_start || "Not recorded"}</b></div><div><span>Valid through</span><b>{member.membership_end || "No expiry recorded"}</b></div></div></article>
        <article className="member-panel member-plan-card"><div className="member-card-topline"><p className="member-eyebrow">MEMBERSHIP STATUS</p><span className="member-status-badge">ACTIVE</span></div><div className="member-plan-name">{member.membership_plan || "Membership plan"}</div><div className="member-plan-expiry"><strong>{membershipRemaining === null ? "—" : membershipRemaining}</strong><span>{membershipRemaining === null ? "expiry not recorded" : membershipRemaining === 1 ? "day remaining" : "days remaining"}</span></div>{membershipTermPercent === null ? <div className="member-progress-unavailable">Term progress unavailable: start and expiry dates are both required.</div> : <div className="member-progress-track"><i style={{ width: `${membershipTermPercent}%` }} /></div>}<p className="member-plan-caption">{member.membership_end ? `Expiry date · ${member.membership_end}` : "Your membership has no expiry date on record."}</p></article>
      </div></section>

      <section className="member-section" aria-labelledby="member-strength-title"><SectionHeading index="02" eyebrow="TRAINING DATA" title="Strength & progress" detail="Approved records only. Charts use your actual dated score history." /><div className="member-lift-grid">{exercises.map(exercise => {
        const history = approvedScores.filter(score => score.exercise === exercise.key);
        const best = bestByExercise[exercise.key];
        return <article className="member-panel member-lift-card" key={exercise.key}><div className="member-lift-heading"><span className="member-lift-icon">{exercise.short}</span><div><p className="member-eyebrow">PERSONAL BEST</p><h3>{exercise.label}</h3></div><span className="member-record-count">{history.length} REC</span></div><strong className="member-lift-value">{best ? <>{best.toLocaleString("en-IN")}<small> kg</small></> : <span className="member-no-record">No approved score</span>}</strong><StrengthChart points={history} label={exercise.label}/><p className="member-chart-foot">{history.length ? `${history.length} approved ${history.length === 1 ? "record" : "records"} loaded` : "Chart appears when dated history exists"}</p></article>;
      })}</div><div className="member-panel member-action-panel"><div><p className="member-eyebrow">KEEP BUILDING</p><h3>Submit a new strength record</h3><p>Your submission stays private while the gym team reviews it.</p></div><MemberActions approvedScores={approvedScores.map(score => ({ id: score.id, exercise: score.exercise, public_consent: score.public_consent }))}/></div>{pendingScores > 0 && <p className="member-inline-note">{pendingScores} score {pendingScores === 1 ? "submission is" : "submissions are"} awaiting review.</p>}</section>

      <section className="member-section" aria-labelledby="member-attendance-title"><SectionHeading index="03" eyebrow="CONSISTENCY" title="Attendance history" detail={`${attendance.length} most recent recorded ${attendance.length === 1 ? "visit" : "visits"}.`} /><div className="member-data-grid member-attendance-grid"><article className="member-panel member-chart-panel"><div className="member-panel-heading"><div><p className="member-eyebrow">VISITS OVER TIME</p><h3>Training rhythm</h3></div><span className="member-mini-stat">{attendance.length}<small> visits shown</small></span></div><AttendanceChart rows={attendance}/><p className="member-chart-foot">Monthly counts from the recorded visits shown below.</p></article><article className="member-panel member-table-panel"><div className="member-panel-heading"><div><p className="member-eyebrow">VISIT LOG</p><h3>Recent check-ins</h3></div></div><div className="member-table-scroll"><table className="member-table"><thead><tr><th>Date</th><th>Check-in</th><th>Review</th></tr></thead><tbody>{attendance.length ? attendance.map(row => <tr key={row.id}><td>{row.attendance_date}</td><td>{row.checked_in_at ? new Date(row.checked_in_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—"}</td><td><span className={`member-pill ${row.verification_status === "staff_verified" ? "is-good" : ""}`}>{row.verification_status === "staff_verified" ? "Staff verified" : row.verification_status || "Recorded"}</span></td></tr>) : <EmptyRow columns={3}>No attendance records are available yet.</EmptyRow>}</tbody></table></div></article></div></section>

      <section className="member-section" aria-labelledby="member-fees-title"><SectionHeading index="04" eyebrow="ACCOUNT SUMMARY" title="Fees & payments" detail="Balances and payments are restricted to this member account." /><div className="member-finance-summary"><div><span>Outstanding balance</span><b>{money(balanceTotal)}</b></div><div><span>Fee records</span><b>{fees.length}</b></div><div><span>Payments recorded</span><b>{payments.length}</b></div></div><div className="member-data-grid member-finance-grid"><article className="member-panel member-table-panel"><div className="member-panel-heading"><div><p className="member-eyebrow">MEMBERSHIP FEES</p><h3>Fee status</h3></div></div><div className="member-table-scroll"><table className="member-table"><thead><tr><th>Fee</th><th>Due date</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>{fees.length ? fees.map(fee => <tr key={fee.id}><td>{fee.description}</td><td>{fee.due_date}</td><td>{money(fee.amount)}</td><td>{money(fee.amount_paid)}</td><td>{money(fee.balance)}</td><td><span className={`member-pill ${Number(fee.balance) <= 0 ? "is-good" : ""}`}>{fee.status}</span></td></tr>) : <EmptyRow columns={6}>No fee records are available.</EmptyRow>}</tbody></table></div></article><article className="member-panel member-table-panel"><div className="member-panel-heading"><div><p className="member-eyebrow">PAYMENT HISTORY</p><h3>Recent payments</h3></div></div><div className="member-table-scroll"><table className="member-table"><thead><tr><th>Date</th><th>Method</th><th>Reference</th><th>Amount</th></tr></thead><tbody>{payments.length ? payments.map(payment => <tr key={payment.id}><td>{payment.paid_on}</td><td>{payment.payment_method.replaceAll("_", " ")}</td><td>{payment.reference || "—"}</td><td>{money(payment.amount)}</td></tr>) : <EmptyRow columns={4}>No payment records are available.</EmptyRow>}</tbody></table></div></article></div></section>

      <section className="member-section" aria-labelledby="member-challenges-title"><SectionHeading index="05" eyebrow="TRAIN WITH PURPOSE" title="Challenge participation" detail="Approved participations and pending requests are shown separately." /><div className="member-panel member-table-panel"><div className="member-panel-heading"><div><p className="member-eyebrow">YOUR CHALLENGES</p><h3>{activeChallengeCount} active {activeChallengeCount === 1 ? "challenge" : "challenges"}</h3></div><Link className="member-text-link" href="/challenges">Explore challenges ↗</Link></div>{!joinRequestStateAvailable ? <div className="member-empty-state"><h4>Challenge request history could not be loaded</h4><p>Please refresh later. If this continues, contact the gym team.</p></div> : <>{joinRequestTableMissing && <p className="member-inline-note" role="status">Challenge requests are temporarily unavailable while the approval setup is completed. Existing approved participation remains available below.</p>}{challenges.length || joinRequests.length ? <div className="member-challenge-list">
        {challenges.map(entry => { const challenge = firstRelation(entry.challenge); return <article className="member-challenge-row" key={entry.id}><div className="member-challenge-mark">OK</div><div className="member-challenge-info"><h4>{challenge?.name || "Challenge"}</h4><p>{challenge ? `${challenge.starts_on} — ${challenge.ends_on}` : "Challenge dates unavailable"}</p><span className={`member-pill ${entry.status === "completed" ? "is-good" : ""}`}>Participation · {entry.status}</span></div><div className="member-challenge-progress-wrap">{entry.status === "joined" && <MemberChallengeProgress participantId={entry.id} initialProgress={entry.progress}/>}</div></article>;})}
        {joinRequests.filter(request => request.status !== "approved").map(request => <article className="member-challenge-row" key={request.id}><div className="member-challenge-mark">RQ</div><div className="member-challenge-info"><h4>{firstRelation(request.challenge)?.name || "Challenge request"}</h4><p>Requested {request.created_at.slice(0, 10)}</p><span className={`member-pill ${request.status === "rejected" ? "is-warning" : "is-pending"}`}>Request · {request.status}</span></div><div className="member-challenge-progress-wrap"><span className="member-request-note">{request.status === "pending" ? "Waiting for the gym team to review." : "Contact the gym team if you would like to discuss this request."}</span></div></article>)}
      </div> : <div className="member-empty-state"><span>+</span><h4>No challenge participation yet</h4><p>Published challenges from the gym team will appear here after you request to join.</p><Link href="/challenges" className="member-action-button member-action-button-small">Browse challenges</Link></div>}</>}</div></section>

      <section className="member-section member-last-section" aria-labelledby="member-achievements-title"><SectionHeading index="06" eyebrow="RECOGNITION" title="Achievements & leaderboard" detail="Public rankings include eligible approved results shared with consent." /><div className="member-data-grid member-rank-grid"><article className="member-panel member-table-panel"><div className="member-panel-heading"><div><p className="member-eyebrow">OVERALL TOTAL</p><h3>Strength leaderboard</h3></div><span className="member-rank-icon">TOP 3</span></div><div className="member-table-scroll"><table className="member-table"><thead><tr><th>Rank</th><th>Member</th><th>Deadlift</th><th>Bench</th><th>Squat</th><th>Total</th></tr></thead><tbody>{overallRanks.length ? overallRanks.map(row => <tr key={`${row.rank}-${row.member_name}`}><td><span className="member-rank-number">#{row.rank}</span></td><td>{row.member_name}</td><td>{Number(row.deadlift_kg).toLocaleString("en-IN")} kg</td><td>{Number(row.bench_press_kg).toLocaleString("en-IN")} kg</td><td>{Number(row.squat_kg).toLocaleString("en-IN")} kg</td><td><b>{Number(row.total_kg).toLocaleString("en-IN")} kg</b></td></tr>) : <EmptyRow columns={6}>The overall board appears when members have approved, consented records in all three lifts.</EmptyRow>}</tbody></table></div><p className="member-table-note">Names and results appear only when the gym’s public-ranking rules are satisfied.</p></article><article className="member-panel member-table-panel"><div className="member-panel-heading"><div><p className="member-eyebrow">LIFT LEADERS</p><h3>Exercise rankings</h3></div></div><div className="member-lift-rank-list">{liftRanks.length ? exercises.map(exercise => {const leaders=liftRanks.filter(row=>row.exercise===exercise.key).slice(0,10);return <div className="member-lift-rank-group" key={exercise.key}><h4>{exercise.label}</h4>{leaders.length ? leaders.map(row=><div className="member-lift-rank-row" key={`${exercise.key}-${row.rank}`}><span>#{row.rank}</span><b>{row.member_name}</b><strong>{Number(row.score_kg).toLocaleString("en-IN")} kg</strong></div>) : <p className="member-muted">No public records.</p>}</div>}) : <div className="member-empty-state compact"><h4>No public rankings yet</h4><p>Rankings appear after an approved score is shared with consent.</p></div>}</div></article></div></section>
      <footer className="member-footer"><span>FITNESS POINT DUDE <i>·</i> MEMBER PORTAL</span><Link href="/">Back to website</Link></footer>
    </div>
  </main>;
}
