export type GymMember = {
  id: string;
  member_code: string;
  full_name: string;
  phone_e164: string;
  email: string | null;
  birth_date?: string | null;
  joined_on: string;
  membership_plan: string;
  membership_start: string | null;
  membership_end: string | null;
  status: "active" | "inactive" | "archived";
  notes: string;
  has_login?: boolean;
};

export type Fee = {
  id: string;
  member_id: string;
  description: string;
  amount: number;
  due_date: string;
  amount_paid: number;
  balance: number;
  status: "paid" | "pending" | "overdue";
  member: Pick<GymMember, "id" | "member_code" | "full_name" | "phone_e164" | "status"> | null;
};

export async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The request could not be completed.");
  return data as T;
}

export function localDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function inr(value: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
}

export function downloadCsv(filename: string, rows: string[][]) {
  const csv = csvContent(rows);
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Let the browser start the download before releasing its object URL.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function csvContent(rows: string[][]) {
  return rows.map((row) => row.map((cell) => {
    const value = String(cell ?? "");
    // Spreadsheet applications may evaluate formula-like values even inside
    // quoted CSV cells. Prefix them so exported member-controlled text stays inert.
    const safeValue = /^[\u0000-\u0020\uFEFF]*[=+\-@]/.test(value) ? `'${value}` : value;
    return `"${safeValue.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n");
}
