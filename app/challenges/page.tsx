import { GymNav } from "@/components/gym-nav";
import { ChallengeJoinButton } from "@/components/challenge-join-button";
import { createClient } from "@/lib/supabase/server";
import { getIndiaDate } from "@/lib/gym-management";

export const metadata = { title: "Fitness Challenges | Fitness Point Dude", description: "Explore current Fitness Point Dude member challenges." };
type Challenge={id:string;name:string;description:string;starts_on:string;ends_on:string;rules:string;rewards:string;status:string};

export default async function ChallengesPage(){
  let challenges:Challenge[]=[];let signedIn=false;let configured=true;
  try{const supabase=await createClient();const [result,{data:{user}}]=await Promise.all([supabase.from("gym_challenges").select("id,name,description,starts_on,ends_on,rules,rewards,status").eq("status","published").order("starts_on",{ascending:true}).limit(50),supabase.auth.getUser()]);challenges=(result.data??[]) as Challenge[];signedIn=Boolean(user);configured=!result.error;}catch{configured=false;}
  const today=getIndiaDate();
  return <main className="gym-subpage"><GymNav home/><section className="section"><div className="container"><div className="section-top"><div><div className="eyebrow"><span/>TRAIN TOGETHER</div><h1>Small steps.<br/><em>Shared momentum.</em></h1></div><p>Challenges are managed by the gym team. Member information stays private.</p></div>
    {!configured&&<div className="gym-public-panel" role="status"><b>Challenge setup is pending.</b><p>The latest Gym Portal migration and database connection are required before published challenges can be listed.</p></div>}
    {configured&&challenges.length===0&&<div className="gym-public-panel"><h2>No published challenges right now</h2><p>Check back later or contact the gym team for current activities.</p></div>}
    <div className="gym-challenge-grid">{challenges.map(challenge=>{const canJoin=challenge.starts_on<=today&&challenge.ends_on>=today;return <article className="gym-public-panel" key={challenge.id}><div className="eyebrow"><span/>{challenge.starts_on<=today?"CURRENT CHALLENGE":"UPCOMING CHALLENGE"}</div><h2>{challenge.name}</h2><p>{challenge.description}</p><dl><div><dt>Dates</dt><dd>{challenge.starts_on} – {challenge.ends_on}</dd></div><div><dt>Rules</dt><dd>{challenge.rules||"Contact the gym team for details."}</dd></div><div><dt>Rewards</dt><dd>{challenge.rewards||"No reward details provided."}</dd></div></dl><ChallengeJoinButton challengeId={challenge.id} signedIn={signedIn} canJoin={canJoin}/></article>;})}</div>
  </div></section></main>;
}
