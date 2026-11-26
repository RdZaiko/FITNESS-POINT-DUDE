import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { AdminShell } from "@/components/admin/admin-shell";
import { getGymAdmin } from "@/lib/gym-admin";
import "../admin.css";

export default function AdminWorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<main className="admin-app"><section className="admin-content"><p role="status">Checking administrator access…</p></section></main>}>
      <AuthenticatedAdminLayout>{children}</AuthenticatedAdminLayout>
    </Suspense>
  );
}

async function AuthenticatedAdminLayout({ children }: { children: ReactNode }) {
  // Supabase Auth reads the current time while loading its cookie-backed session.
  // Keep that request-specific work out of Cache Components prerendering.
  await connection();
  const admin = await getGymAdmin();
  if (!admin) redirect("/admin/login");
  return <AdminShell email={admin.user.email ?? "Administrator"}>{children}</AdminShell>;
}
