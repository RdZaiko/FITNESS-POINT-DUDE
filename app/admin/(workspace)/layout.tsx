import { redirect } from "next/navigation";
import { AdminShell } from "@/components/admin/admin-shell";
import { getGymAdmin } from "@/lib/gym-admin";
import "../admin.css";

export default async function AdminWorkspaceLayout({ children }: { children: React.ReactNode }) {
  const admin = await getGymAdmin();
  if (!admin) redirect("/admin/login");
  return <AdminShell email={admin.user.email ?? "Administrator"}>{children}</AdminShell>;
}
