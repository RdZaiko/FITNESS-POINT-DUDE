import { GymNav } from "@/components/gym-nav";
import { ChallengeJoinButton } from "@/components/challenge-join-button";
import { createClient } from "@/lib/supabase/server";
import { getGymMemberAuthContext } from "@/lib/gym-member-session-auth";
import { getIndiaDate } from "@/lib/gym-management";
import { isMissingRelationError } from "@/lib/gym-schema-compat";

export const metadata = { title: "Fitness Challenges | Fitness Point Dude", description: "Explore current Fitness Point Dude member challenges." };
type Challenge = { id: string; name: string; description: string; starts_on: string; ends_on: string; rules: string; rewards: string; status: string };
type JoinRequest = { challenge_id: string; status: "pending" | "approved" | "rejected" };
type Participation = { challenge_id: string; status: "joined" | "completed" | "withdrawn" };

export default async function ChallengesPage() {
  let challenges: Challenge[] = [];
  let memberSession = false;
  let memberStateAvailable = false;
  let joinWorkflowAvailable = true;
  let requests: JoinRequest[] = [];
  let participations: Participation[] = [];
  let configured = true;
  const memberContext = await getGymMemberAuthContext();
  memberSession = Boolean(memberContext);
  const supabase = memberContext?.supabase ?? await createClient();
  const [challengeResult, requestResult, participationResult] = await Promise.all([
    supabase.from("gym_challenges").select("id,name,description,starts_on,ends_on,rules,rewards,status").eq("status", "published").order("starts_on", { ascending: true }).limit(50),
    memberContext
      ? supabase.from("gym_challenge_join_requests").select("challenge_id,status").eq("member_id", memberContext.member.id).limit(100)
      : Promise.resolve({ data: [], error: null }),
    memberContext
      ? supabase.from("gym_challenge_participants").select("challenge_id,status").eq("member_id", memberContext.member.id).neq("status", "withdrawn").limit(100)
      : Promise.resolve({ data: [], error: null }),
  ]);
  challenges = (challengeResult.data ?? []) as Challenge[];
  configured = !challengeResult.error;
  requests = (requestResult.data ?? []) as JoinRequest[];
  participations = (participationResult.data ?? []) as Participation[];
  const requestTableMissing = Boolean(memberContext && isMissingRelationError(requestResult.error, "gym_challenge_join_requests"));
  joinWorkflowAvailable = !requestTableMissing;
  memberStateAvailable = !memberContext || ((!requestResult.error || requestTableMissing) && !participationResult.error);

  const today = getIndiaDate();
  return <main className="gym-subpage"><GymNav home/><section className="section"><div className="container"><div className="section-top"><div><div className="eyebrow"><span/>TRAIN TOGETHER</div><h1>Small steps.<br/><em>Shared momentum.</em></h1></div><p>Challenges are managed by the gym team. Member information stays private.</p></div>
    {!configured && <div className="gym-public-panel" role="alert"><b>Challenge information could not be loaded.</b><p>Please try again later. If the issue continues, contact the gym team.</p></div>}
    {configured && challenges.length === 0 && <div className="gym-public-panel"><h2>No published challenges right now</h2><p>Check back later or contact the gym team for current activities.</p></div>}
    <div className="gym-challenge-grid">{challenges.map(challenge => {
      const canJoin = challenge.starts_on <= today && challenge.ends_on >= today;
      const requestStatus = requests.find(request => request.challenge_id === challenge.id)?.status;
      const participationStatus = participations.find(entry => entry.challenge_id === challenge.id)?.status;
      return <article className="gym-public-panel" key={challenge.id}><div className="eyebrow"><span/>{challenge.starts_on <= today ? "CURRENT CHALLENGE" : "UPCOMING CHALLENGE"}</div><h2>{challenge.name}</h2><p>{challenge.description}</p><dl><div><dt>Dates</dt><dd>{challenge.starts_on} – {challenge.ends_on}</dd></div><div><dt>Rules</dt><dd>{challenge.rules || "Contact the gym team for details."}</dd></div><div><dt>Rewards</dt><dd>{challenge.rewards || "No reward details provided."}</dd></div></dl><ChallengeJoinButton challengeId={challenge.id} memberSession={memberSession} memberStateAvailable={memberStateAvailable} joinWorkflowAvailable={joinWorkflowAvailable} requestStatus={requestStatus} participationStatus={participationStatus} canJoin={canJoin}/></article>;
    })}</div>
  </div></section></main>;
}
