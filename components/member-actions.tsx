"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { getIndiaDate } from "@/lib/gym-management";

type ScoreConsent = { id: string; exercise: string; public_consent: boolean };

export function MemberActions({ memberId, approvedScores }: { memberId: string; approvedScores: ScoreConsent[] }) {
  const [exercise, setExercise] = useState("deadlift");
  const [score, setScore] = useState("");
  const [busy, setBusy] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function submitScore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Please sign in again.");
      const { error: saveError } = await supabase.from("gym_workout_scores").insert({ member_id: memberId, exercise, score_kg: Number(score), recorded_on: getIndiaDate(), submitted_by: user.id });
      if (saveError) throw new Error("Score could not be submitted. Check the portal setup and try again.");
      setScore(""); setNotice("Score submitted for administrator review. It is not published until approved and you choose to share it.");
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    if (videoRef.current && cameraStream) videoRef.current.srcObject = cameraStream;
    return () => cameraStream?.getTracks().forEach(track => track.stop());
  }, [cameraStream]);

  async function requestAttendance() {
    setCameraStarting(true); setError(""); setNotice("");
    try {
      if (!navigator.mediaDevices?.getUserMedia || !navigator.geolocation) throw new Error("This browser does not support camera and location permissions.");
      // Open a visible, in-memory preview only after the member's click.
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      setCameraStream(stream);
    } catch (reason) {
      setError((reason as Error).message || "Camera permission was denied or unavailable. You can still ask staff to mark attendance.");
    } finally { setCameraStarting(false); }
  }

  function closeCamera() {
    cameraStream?.getTracks().forEach(track => track.stop());
    setCameraStream(null);
  }

  async function submitAttendanceRequest() {
    if (!cameraStream) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const location = await new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }));
      if (location.coords.accuracy > 100) throw new Error("Location accuracy is too low. Move to a clearer area and try again, or ask staff to mark attendance.");
      const supabase = createClient();
      const { error: requestError } = await supabase.from("gym_attendance_verification_requests").insert({ member_id: memberId, attendance_date: getIndiaDate(), location_accuracy_m: Math.round(location.coords.accuracy * 100) / 100, camera_permission_granted: true });
      if (requestError?.code === "23505") throw new Error("A request or attendance record already exists for today.");
      if (requestError) throw new Error("Your request could not be submitted. Ask gym staff for help.");
      setNotice("Request sent for staff review. GPS and camera permission do not prove gym presence, clothing compliance, or live identity, so attendance is not marked automatically.");
      closeCamera();
    } catch (reason) {
      const geolocationFailure = typeof reason === "object" && reason !== null && "code" in reason;
      const message = geolocationFailure ? "Location permission was denied or unavailable. You can still ask staff to mark attendance." : (reason as Error).message;
      setError(message);
    } finally { setBusy(false); }
  }
  async function setConsent(id: string, consent: boolean) {
    setBusy(true); setError(""); setNotice("");
    const { error: consentError } = await createClient().rpc("set_gym_score_public_consent", { p_score_id: id, p_consent: consent });
    if (consentError) setError("Score sharing preference could not be saved. Try again later.");
    else setNotice(consent ? "This approved score can now appear on the public leaderboard." : "Your score was removed from public leaderboard consent.");
    setBusy(false);
  }
  return <section className="admin-panel admin-welcome-panel" style={{ marginTop: 16 }}>
    <p className="admin-kicker">YOUR NEXT STEPS</p><h2>Progress and attendance</h2>
    <div className="admin-overview-grid">
      <form className="admin-form" onSubmit={submitScore}><label>Submit a strength score<select value={exercise} onChange={event=>setExercise(event.target.value)}><option value="deadlift">Deadlift</option><option value="bench_press">Bench press</option><option value="squat">Squat</option></select></label><label>Weight in kilograms<input required type="number" min="0.1" max="1000" step="0.1" value={score} onChange={event=>setScore(event.target.value)}/></label><button className="admin-button admin-button-primary" disabled={busy}>Submit for review</button></form>
      <div className="admin-form"><p>Attendance request</p><p className="admin-table-footnote">The camera preview stays on this device and is not saved. The request stores GPS accuracy only; staff must verify you in person. No camera, clothing, identity or gym-location check is automated.</p><button type="button" className="admin-button admin-button-quiet" disabled={busy||cameraStarting} onClick={()=>void requestAttendance()}>{cameraStarting?"Opening camera…":"Open camera and request staff review"}</button></div>
    </div>
    {approvedScores.length>0&&<div className="admin-form"><p>Public score sharing · opt in separately for each approved score</p>{approvedScores.map(item=><div className="fee-summary-row" key={item.id}><span>{item.exercise.replaceAll("_"," ")}</span><button className="admin-button admin-button-quiet admin-button-small" disabled={busy} onClick={()=>void setConsent(item.id,!item.public_consent)}>{item.public_consent?"Stop sharing":"Share publicly"}</button></div>)}</div>}
    {error&&<p className="admin-form-error" role="alert">{error}</p>}{notice&&<p className="admin-notice admin-notice-success" role="status">{notice}</p>}
    {cameraStream&&<div className="admin-modal-backdrop" role="presentation"><section className="admin-modal admin-modal-narrow" role="dialog" aria-modal="true" aria-labelledby="attendance-camera-title"><header><div><p className="admin-kicker">ATTENDANCE REQUEST</p><h2 id="attendance-camera-title">Camera preview</h2></div><button type="button" className="admin-icon-button" onClick={closeCamera} aria-label="Close camera preview">×</button></header><video ref={videoRef} autoPlay playsInline muted aria-label="Live camera preview" style={{ width:"100%", borderRadius:12, background:"#111", aspectRatio:"4 / 3", objectFit:"cover" }}/><p className="admin-table-footnote">This preview is not recorded or uploaded. Continuing requests your location accuracy for staff review. The request does not automatically mark attendance.</p>{error&&<p className="admin-form-error" role="alert">{error}</p>}<div className="admin-form-actions"><button type="button" className="admin-button admin-button-quiet" onClick={closeCamera} disabled={busy}>Cancel</button><button type="button" className="admin-button admin-button-primary" onClick={()=>void submitAttendanceRequest()} disabled={busy}>{busy?"Requesting…":"Continue to location check"}</button></div></section></div>}
  </section>;
}
