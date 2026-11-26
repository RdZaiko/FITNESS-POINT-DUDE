"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function MemberAccountControls() {
  const router=useRouter();const [newPassword,setNewPassword]=useState("");const [notice,setNotice]=useState("");const [error,setError]=useState("");const [busy,setBusy]=useState(false);
  async function signOut(){setBusy(true);await createClient().auth.signOut();router.replace("/member/login");router.refresh();}
  async function changePassword(event:FormEvent<HTMLFormElement>){event.preventDefault();setBusy(true);setError("");setNotice("");const {error:changeError}=await createClient().auth.updateUser({password:newPassword});if(changeError)setError("Password could not be updated. Please try again.");else{setNewPassword("");setNotice("Your password was updated.");}setBusy(false);}
  return <div className="member-account-controls"><form className="admin-form" onSubmit={changePassword}><label>Change password<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={newPassword} onChange={event=>setNewPassword(event.target.value)} placeholder="At least 12 characters"/></label><button className="admin-button admin-button-quiet admin-button-small" disabled={busy}>Update password</button>{error&&<p className="admin-form-error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}</form><button className="admin-button admin-button-quiet" disabled={busy} onClick={()=>void signOut()}>Sign out</button></div>;
}
