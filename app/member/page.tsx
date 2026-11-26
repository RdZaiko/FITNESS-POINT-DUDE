import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getIndiaDate } from "@/lib/gym-management";
import { MemberActions } from "@/components/member-actions";
import { MemberAccountControls } from "@/components/member-account-controls";
import { MemberChallengeProgress } from "@/components/member-challenge-progress";
import "../admin/admin.css";

export const metadata = { title: "Member Dashboard | Fitness Point Dude" };

function age(birthDate: string | null) {
  if (!birthDate) return "Not provided";
  const today = getIndiaDate().split("-").map(Number);
  const born = birthDate.split("-").map(Number);
  let years = today[0] - born[0];
  if (today[1] < born[1] || (today[1] === born[1] && today[2] < born[2])) years -= 1;
  return years >= 0 && years < 130 ? `${years} years` : "Not provided";
}

export default async function MemberDashboardPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/member/login");
  const { data: member, error: memberError } = await supabase.rpc("gym_member_profile");
  if (memberError || !member || member.status !== "active" || (member.membership_end && member.membership_end < getIndiaDate())) {
    return <main className="admin-app"><section className="admin-content"><div className="admin-panel admin-welcome-panel"><p className="admin-kicker">MEMBER PORTAL</p><h1>Access is not active</h1><p>Your account may not be linked to an active membership. Please contact the gym team for help.</p><Link href="/member/login" className="admin-button admin-button-primary">Return to sign in</Link></div></section></main>;
  }
  const [attendanceResult, feeResult, paymentResult, scoreResult, challengeResult, leaderboardResult] = await Promise.all([
    supabase.from("gym_attendance").select("id,attendance_date,checked_in_at,verification_status").eq("member_id", member.id).order("attendance_date", { ascending: false }).limit(20),
    supabase.from("gym_fee_balances").select("id,description,amount,due_date,amount_paid,balance,status").eq("member_id", member.id).order("due_date", { ascending: false }).limit(20),
    supabase.from("gym_payments").select("id,fee_id,amount,payment_method,paid_on,reference").order("paid_on", { ascending: false }).limit(20),
    supabase.from("gym_workout_scores").select("id,exercise,score_kg,recorded_on,status,public_consent").eq("member_id", member.id).order("recorded_on", { ascending: false }).limit(30),
    supabase.from("gym_challenge_participants").select("id,status,progress,challenge:gym_challenges(name,starts_on,ends_on)").eq("member_id", member.id).neq("status", "withdrawn").limit(30),
    supabase.rpc("gym_public_strength_leaderboard"),
  ]);
  const attendance = attendanceResult.data ?? [];
  const fees = feeResult.data ?? [];
  const payments = paymentResult.data ?? [];
  const scores = scoreResult.data ?? [];
  const challenges = challengeResult.data ?? [];
  const publicRanks = leaderboardResult.data ?? [];
  const dbReady = !memberError && !attendanceResult.error && !feeResult.error && !paymentResult.error && !scoreResult.error && !challengeResult.error;
  const bestFor = (exercise: string) => scores.filter(score => score.exercise === exercise && score.status === "approved")
    .reduce((best, score) => Math.max(best, Number(score.score_kg)), 0);
  const display = (value: number) => value > 0 ? `${value.toLocaleString("en-IN")} kg` : "No approved score yet";
  const publicRankFor = (exercise: string) => {
    const personalBest = bestFor(exercise);
    if (!personalBest) return "Not ranked";
    const own = publicRanks.find((row: { exercise: string; score_kg: number; member_id: string }) => row.exercise === exercise && Number(row.score_kg) === personalBest && row.member_id === member.id);
    return own ? `#${own.rank}` : "Private / not consented";
  };
  return <main className="admin-app"><header className="admin-topbar" style={{ marginLeft: 0 }}><Link href="/" className="admin-brand"><span>FPD</span><b>FITNESS POINT DUDE</b></Link><MemberAccountControls /></header><section className="admin-content" style={{ maxWidth: 1180, margin: "0 auto"}}>
    <div className="admin-page-heading"><div><p className="admin-kicker">MEMBER DASHBOARD · {member.member_code}</p><h1>Welcome, {member.full_name}</h1><p>Your membership and fitness records in one place.</p></div><Link href="/challenges" className="admin-button admin-button-primary">Explore challenges</Link></div>
    {!dbReady&&<div className="admin-notice admin-notice-error" role="status">Some member portal data could not be loaded. The latest Gym Portal migration and its access policies need to be applied before those features are available.</div>}
    <div className="admin-overview-grid">
      <section className="admin-panel admin-welcome-panel"><p className="admin-kicker">YOUR PROFILE</p><h2>{member.full_name}</h2><p>{age(member.birth_date)} · {member.phone_e164}</p><div className="fee-summary-row"><span>Membership</span><b>{member.membership_plan}</b></div><div className="fee-summary-row"><span>Expires</span><b>{member.membership_end ?? "Not set"}</b></div><div className="fee-summary-row"><span>Status</span><b>{member.status}</b></div></section>
      <section className="admin-panel admin-fee-summary"><p className="admin-kicker">PERSONAL RECORDS</p><h2>Strength progress</h2>{(["deadlift","bench_press","squat"] as const).map(exercise=><div key={exercise} className="fee-summary-row"><span>{exercise.replaceAll("_"," ")}</span><b>{display(bestFor(exercise))}</b></div>)}<p className="admin-table-footnote">Only administrator-approved scores are shown. Public ranks appear only after you opt in to share an approved score.</p></section>
    </div>
    <MemberActions memberId={member.id} approvedScores={scores.filter(score=>score.status === "approved").map(score=>({id:score.id,exercise:score.exercise,public_consent:score.public_consent}))}/>
    <div className="admin-overview-grid" style={{ marginTop: 16 }}>
      <section className="admin-panel admin-welcome-panel"><p className="admin-kicker">ATTENDANCE HISTORY</p><h2>Recent visits</h2>{attendance.length?attendance.map(row=><div className="fee-summary-row" key={row.id}><span>{row.attendance_date}</span><b>{row.verification_status === "staff_verified" ? "Staff verified" : "Front desk"}</b></div>):<p>No visits recorded yet.</p>}</section>
      <section className="admin-panel admin-fee-summary"><p className="admin-kicker">MEMBERSHIP FEES</p><h2>Fee status</h2>{fees.length?fees.map(fee=><div className="fee-summary-row" key={fee.id}><span>{fee.description} · {fee.due_date}</span><b>{fee.status} · ₹{Number(fee.balance).toLocaleString("en-IN")}</b></div>):<p>No fee records available.</p>}</section>
    </div>
    <div className="admin-overview-grid" style={{ marginTop: 16 }}>
      <section className="admin-panel admin-welcome-panel"><p className="admin-kicker">PAYMENT HISTORY</p><h2>Recent payments</h2>{payments.length?payments.map(payment=><div className="fee-summary-row" key={payment.id}><span>{payment.paid_on} · {payment.payment_method.replaceAll("_"," ")}</span><b>₹{Number(payment.amount).toLocaleString("en-IN")}</b></div>):<p>No payment history available.</p>}</section>
      <section className="admin-panel admin-fee-summary"><p className="admin-kicker">CHALLENGES</p><h2>Your challenges</h2>{challenges.length?challenges.map((entry: {id:string;status:string;progress:string;challenge:{name:string}[]})=><div className="fee-summary-row" key={entry.id}><span>{entry.challenge?.[0]?.name ?? "Challenge"} · {entry.status}</span><MemberChallengeProgress participantId={entry.id} initialProgress={entry.progress}/></div>):<p>You have not joined a challenge yet.</p>}{(["deadlift","bench_press","squat"] as const).map(exercise=><div className="fee-summary-row" key={exercise}><span>{exercise.replaceAll("_"," ")} public rank</span><b>{publicRankFor(exercise)}</b></div>)}</section>
    </div>
  </section></main>;
}
