import { z } from "zod";

const dateField = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Use a valid date.");

export const memberSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  phone_e164: z.string().trim().regex(/^\+[1-9]\d{7,14}$/, "Use international format, for example +919876543210."),
  email: z.union([z.string().trim().email().max(254), z.literal("")]).optional().transform((value) => value || null),
  birth_date: z.union([dateField, z.literal(""), z.null()]).optional().transform((value) => value || null),
  joined_on: dateField,
  membership_plan: z.string().trim().min(2).max(80),
  membership_start: z.union([dateField, z.literal("")]).optional().transform((value) => value || null),
  membership_end: z.union([dateField, z.literal("")]).optional().transform((value) => value || null),
  status: z.enum(["active", "inactive", "archived"]).default("active"),
  notes: z.string().max(2000).default(""),
}).refine((member) => !member.birth_date || member.birth_date <= getIndiaDate(), {
  path: ["birth_date"],
  message: "Birth date cannot be in the future.",
});

export const feeSchema = z.object({
  member_id: z.string().uuid(),
  description: z.string().trim().min(2).max(120),
  amount: z.number().positive().max(10000000),
  due_date: dateField,
});

export const attendanceSchema = z.object({
  member_id: z.string().uuid(),
  attendance_date: dateField,
});

export const attendanceCorrectionSchema = z.object({ id: z.string().uuid() });

export const paymentSchema = z.object({
  fee_id: z.string().uuid(),
  amount: z.number().positive().max(10000000),
  payment_method: z.enum(["cash", "upi", "card", "bank_transfer", "other"]),
  reference: z.string().max(120).default(""),
  paid_on: dateField,
}).refine((payment) => payment.paid_on <= getIndiaDate(), {
  path: ["paid_on"],
  message: "Payment date cannot be in the future.",
});

export const feeCorrectionSchema = z.object({
  id: z.string().uuid(),
  description: z.string().trim().min(2).max(120),
  amount: z.number().positive().max(10000000),
  due_date: dateField,
  reason: z.string().trim().min(3).max(500),
});

export const paymentCorrectionSchema = z.object({
  id: z.string().uuid(),
  amount: z.number().positive().max(10000000),
  payment_method: z.enum(["cash", "upi", "card", "bank_transfer", "other"]),
  reference: z.string().max(120).default(""),
  paid_on: dateField,
  reason: z.string().trim().min(3).max(500),
}).refine((payment) => payment.paid_on <= getIndiaDate(), {
  path: ["paid_on"], message: "Payment date cannot be in the future.",
});

export const challengeSchema = z.object({
  name: z.string().trim().min(3).max(120),
  description: z.string().max(4000).default(""),
  starts_on: dateField,
  ends_on: dateField,
  rules: z.string().max(4000).default(""),
  rewards: z.string().max(1000).default(""),
  status: z.enum(["draft", "published", "closed"]).default("draft"),
}).refine(challenge => challenge.ends_on >= challenge.starts_on, { path: ["ends_on"], message: "End date must be on or after the start date." });

export type GymMember = z.infer<typeof memberSchema> & {
  id: string;
  member_code: string;
  created_at: string;
  updated_at: string;
};

export function createMemberCode() {
  return `FPD-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;
}

export function getIndiaDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Returns an inclusive membership end date, clamping month-end starts safely. */
export function membershipExpiryDate(startDate: string, durationMonths: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !Number.isInteger(durationMonths) || durationMonths < 1 || durationMonths > 60) {
    throw new Error("A valid start date and membership duration are required.");
  }
  const [year, month, day] = startDate.split("-").map(Number);
  const validStart = new Date(Date.UTC(year, month - 1, day));
  if (validStart.toISOString().slice(0, 10) !== startDate) {
    throw new Error("A valid start date and membership duration are required.");
  }
  const zeroBasedMonth = month - 1 + durationMonths;
  const targetYear = year + Math.floor(zeroBasedMonth / 12);
  const targetMonth = zeroBasedMonth % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

export function feeStatus(amount: number, amountPaid: number, dueDate: string, today: string) {
  if (amountPaid >= amount) return "paid" as const;
  return dueDate < today ? "overdue" as const : "pending" as const;
}

export type AttendancePeriod = "daily" | "weekly" | "monthly";

export function attendancePeriodRange(date: string, period: AttendancePeriod) {
  const anchor = new Date(`${date}T12:00:00.000Z`);
  if (period === "daily") return { from: date, to: date };
  if (period === "weekly") {
    const weekday = (anchor.getUTCDay() + 6) % 7;
    const start = new Date(anchor);
    start.setUTCDate(start.getUTCDate() - weekday);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
    return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
  }
  return {
    from: `${date.slice(0, 7)}-01`,
    to: new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0)).toISOString().slice(0, 10),
  };
}

export function feeReminderUrl(phoneE164: string, memberName: string, description: string, balance: number, dueDate: string, status: "pending" | "overdue") {
  const phone = phoneE164.replace(/\D/g, "");
  const message = [
    `Hello ${memberName},`,
    status === "overdue"
      ? "This is Fitness Point Dude. Our records show this membership fee is overdue."
      : "This is Fitness Point Dude with a reminder about your pending membership fee.",
    `Fee: ${description}`,
    `Outstanding amount: ₹${balance.toFixed(2)}`,
    `Due date: ${dueDate}`,
    status === "overdue"
      ? "Please let us know when you expect to settle it, or contact us if you have already paid."
      : "Please contact us if you have already paid or need help.",
    "Thank you!",
  ].join("\n");
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
