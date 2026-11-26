"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function MemberChallengeProgress({participantId,initialProgress}:{participantId:string;initialProgress:string}){
 const[value,setValue]=useState(initialProgress);const[message,setMessage]=useState("");const[busy,setBusy]=useState(false);
 async function save(){setBusy(true);setMessage("");const {error}=await createClient().rpc("update_gym_challenge_progress",{p_participant_id:participantId,p_progress:value});setMessage(error?"Progress could not be saved.":"Progress updated.");setBusy(false);}
 return <div className="member-challenge-progress"><label>Progress note<textarea maxLength={1000} rows={2} value={value} onChange={event=>setValue(event.target.value)}/></label><button className="admin-button admin-button-quiet admin-button-small" disabled={busy} onClick={()=>void save()}>{busy?"Saving…":"Save progress"}</button>{message&&<small role="status">{message}</small>}</div>;
}
