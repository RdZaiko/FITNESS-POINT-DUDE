"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function ChallengeJoinButton({ challengeId, signedIn, canJoin }: { challengeId:string; signedIn:boolean; canJoin:boolean }) {
  const router=useRouter();const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");
  if(!signedIn)return <Link className="button button-red" href="/member/login">Member sign in to join</Link>;
  async function join(){setBusy(true);setMessage("");const {error}=await createClient().rpc("join_gym_challenge",{p_challenge_id:challengeId});setMessage(error?"Only active members can join an open challenge. Please check your membership or ask the gym team.":"You joined this challenge.");setBusy(false);if(!error)router.refresh();}
  return <div><button className="button button-red" disabled={!canJoin||busy} onClick={()=>void join()}>{busy?"Joining…":canJoin?"Join challenge":"Not open for joining"}</button>{message&&<p role="status">{message}</p>}</div>;
}
