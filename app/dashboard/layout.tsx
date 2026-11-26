import { Suspense } from "react";
import { connection } from "next/server";
import { PortalShell } from "@/components/portal-shell";
export const instant = false;
export default function DashboardLayout({children}:{children:React.ReactNode}) {
  return <><Suspense><RequestConnection /></Suspense><Suspense fallback={<main className="portal-page"><div className="empty-state" role="status">Loading your classroom…</div></main>}><PortalShell>{children}</PortalShell></Suspense></>;
}

async function RequestConnection() {
  await connection();
  return null;
}
