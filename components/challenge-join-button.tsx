"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type RequestStatus = "pending" | "approved" | "rejected";
type ParticipationStatus = "joined" | "completed" | "withdrawn";

export function ChallengeJoinButton({
  challengeId,
  memberSession,
  memberStateAvailable,
  joinWorkflowAvailable,
  requestStatus: initialRequestStatus,
  participationStatus,
  canJoin,
}: {
  challengeId: string;
  memberSession: boolean;
  memberStateAvailable: boolean;
  joinWorkflowAvailable: boolean;
  requestStatus?: RequestStatus;
  participationStatus?: ParticipationStatus;
  canJoin: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [requestStatus, setRequestStatus] = useState<RequestStatus | undefined>(initialRequestStatus);

  if (!memberSession) return <Link className="button button-red" href="/member/login?next=%2Fchallenges">Member sign in to request a place</Link>;
  if (!memberStateAvailable) return <p role="status">Your challenge request status could not be checked. Please refresh or contact the gym team.</p>;
  if (participationStatus === "joined" || participationStatus === "completed" || requestStatus === "approved") {
    return <p role="status">{participationStatus === "completed" ? "Challenge completed." : "Your request is approved."}</p>;
  }
  if (requestStatus === "pending") return <p role="status">Request sent. Waiting for gym administrator approval.</p>;
  if (requestStatus === "rejected") return <p role="status">This request was declined. Please contact the gym team if you have questions.</p>;
  if (!joinWorkflowAvailable) return <p role="status">Challenge requests are temporarily unavailable while the gym team completes the approval setup.</p>;

  async function requestToJoin() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/member/actions", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "challenge-join", challengeId }),
      });
      const result = await response.json().catch(() => null) as { requestStatus?: RequestStatus; error?: string; featureUnavailable?: boolean } | null;
      if (result?.featureUnavailable) {
        setMessage("Challenge requests are temporarily unavailable while the gym team completes the approval setup.");
        return;
      }
      if (!response.ok || !result || !["pending", "approved", "rejected"].includes(result.requestStatus ?? "")) {
        setMessage(typeof result?.error === "string" ? result.error : "Your request could not be sent. Please try again or contact the gym team.");
        return;
      }
      setRequestStatus(result.requestStatus);
      setMessage(result.requestStatus === "pending" ? "Request sent. The gym team will review it." : result.requestStatus === "approved" ? "Your request is already approved." : "This request was already declined. Contact the gym team for help.");
      router.refresh();
    } catch {
      setMessage("Your request could not be sent. Please try again or contact the gym team.");
    } finally {
      setBusy(false);
    }
  }

  return <div><button className="button button-red" disabled={!canJoin || busy} onClick={() => void requestToJoin()}>{busy ? "Sending request…" : canJoin ? "Request to join" : "Not open for requests"}</button>{message && <p role="status">{message}</p>}</div>;
}
