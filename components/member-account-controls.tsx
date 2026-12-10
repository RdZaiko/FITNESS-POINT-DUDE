"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

export function MemberAccountControls() {
  const router=useRouter();const [newPassword,setNewPassword]=useState("");const [notice,setNotice]=useState("");const [error,setError]=useState("");const [busy,setBusy]=useState(false);
  async function signOut(){setBusy(true);try{const response=await fetch("/api/member/logout",{method:"POST",credentials:"same-origin"});if(!response.ok)throw new Error();router.replace("/member/login");router.refresh();}catch{setError("Sign-out is temporarily unavailable. Please try again.");}finally{setBusy(false);}}
  async function changePassword(event:FormEvent<HTMLFormElement>){event.preventDefault();setBusy(true);setError("");setNotice("");try{const response=await fetch("/api/member/actions",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({action:"change-password",password:newPassword})});const result=await response.json().catch(()=>null);if(!response.ok)throw new Error(typeof result?.error==="string"?result.error:"Password could not be updated. Please try again.");setNewPassword("");router.replace("/member/login");router.refresh();}catch(reason){setError((reason as Error).message||"Password could not be updated. Please try again.");}finally{setBusy(false);}}
  return <div className="member-account-controls"><form className="admin-form" onSubmit={changePassword}><label>Change password<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={newPassword} onChange={event=>setNewPassword(event.target.value)} placeholder="At least 12 characters"/></label><button className="admin-button admin-button-quiet admin-button-small" disabled={busy}>Update password</button>{error&&<p className="admin-form-error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}</form><button className="admin-button admin-button-quiet" disabled={busy} onClick={()=>void signOut()}>Sign out</button></div>;
}
