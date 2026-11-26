import Link from "next/link";
import { GymNav } from "@/components/gym-nav";
import { createClient } from "@/lib/supabase/server";

type OverallScore = { rank: number; member_name: string; deadlift_kg: number; bench_press_kg: number; squat_kg: number; total_kg: number };
type ExerciseScore = { rank: number; member_name: string; exercise: string; score_kg: number; recorded_on: string };

export const metadata = { title: "Strength Leaderboard | Fitness Point Dude", description: "Administrator-approved and member-consented Fitness Point Dude strength scores." };

export default async function LeaderboardPage() {
  let overall: OverallScore[] = [];
  let exercises: ExerciseScore[] = [];
  let configured = true;
  try {
    const supabase = await createClient();
    const [overallResult, exerciseResult] = await Promise.all([
      supabase.rpc("gym_public_strength_overall"),
      supabase.rpc("gym_public_strength_leaderboard"),
    ]);
    overall = (overallResult.data ?? []) as OverallScore[];
    exercises = (exerciseResult.data ?? []) as ExerciseScore[];
    configured = !overallResult.error && !exerciseResult.error;
  } catch { configured = false; }

  return <main className="gym-subpage"><GymNav home/><section className="section"><div className="container"><div className="section-top"><div><div className="eyebrow"><span/>STRENGTH, WITH CONSENT</div><h1>Progress is earned.<br/><em>Recognition is yours to choose.</em></h1></div><p>Only administrator-approved scores with explicit member consent appear here.</p></div>
    {!configured&&<div className="gym-public-panel" role="status"><b>Leaderboard setup is pending.</b><p>The latest gym portal database migration must be applied before approved score data can be displayed.</p></div>}
    {configured&&overall.length===0&&exercises.length===0&&<div className="gym-public-panel"><h2>No public scores yet</h2><p>Scores appear only after an administrator approves them and the member opts in to sharing.</p><Link href="/member/login" className="button button-red">Member sign in</Link></div>}
    {overall.length>0&&<section className="gym-public-panel"><div className="eyebrow"><span/>OVERALL STRENGTH · TOP 3</div><h2>Combined personal records</h2><p>Combined total requires an approved, consented score for all three lifts. Member photos are not shown; photo-specific consent and private image delivery are not yet implemented.</p><div className="gym-leaderboard-scroll"><table className="gym-leaderboard-table"><thead><tr><th>Rank</th><th>Member</th><th>Deadlift</th><th>Bench press</th><th>Squat</th><th>Total</th></tr></thead><tbody>{overall.slice(0,3).map(row=><tr key={row.rank}><td>#{row.rank}</td><td>{row.member_name}</td><td>{Number(row.deadlift_kg).toLocaleString("en-IN")} kg</td><td>{Number(row.bench_press_kg).toLocaleString("en-IN")} kg</td><td>{Number(row.squat_kg).toLocaleString("en-IN")} kg</td><td><b>{Number(row.total_kg).toLocaleString("en-IN")} kg</b></td></tr>)}</tbody></table></div></section>}
    {exercises.length>0&&<section className="gym-public-panel" style={{marginTop:16}}><div className="eyebrow"><span/>EXERCISE RANKINGS</div><h2>Personal best by lift</h2><div className="gym-leaderboard-scroll"><table className="gym-leaderboard-table"><thead><tr><th>Exercise</th><th>Rank</th><th>Member</th><th>Score</th><th>Recorded</th></tr></thead><tbody>{exercises.map(row=><tr key={`${row.exercise}-${row.rank}`}><td>{row.exercise.replaceAll("_"," ")}</td><td>#{row.rank}</td><td>{row.member_name}</td><td><b>{Number(row.score_kg).toLocaleString("en-IN")} kg</b></td><td>{row.recorded_on}</td></tr>)}</tbody></table></div></section>}
  </div></section></main>;
}
