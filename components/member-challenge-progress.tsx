"use client";

import { useState } from "react";

export function MemberChallengeProgress({participantId,initialProgress}:{participantId:string;initialProgress:string}){
 const[value,setValue]=useState(initialProgress);const[message,setMessage]=useState("");const[busy,setBusy]=useState(false);
 async function save(){setBusy(true);setMessage("");try{const response=await fetch("/api/member/actions",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({action:"challenge-progress",participantId,progress:value})});setMessage(response.ok?"Progress updated.":"Progress could not be saved.");}catch{setMessage("Progress could not be saved.");}finally{setBusy(false);}}
 return <div className="member-challenge-progress"><label>Progress note<textarea maxLength={1000} rows={2} value={value} onChange={event=>setValue(event.target.value)}/></label><button className="admin-button admin-button-quiet admin-button-small" disabled={busy} onClick={()=>void save()}>{busy?"Saving…":"Save progress"}</button>{message&&<small role="status">{message}</small>}</div>;
}
