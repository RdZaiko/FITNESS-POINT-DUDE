import { describe, expect, it } from "vitest";
import { attendanceCorrectionSchema, attendancePeriodRange, attendanceSchema, feeSchema, feeStatus, feeReminderUrl, getIndiaDate, memberSchema, paymentSchema } from "./gym-management";
import { csvContent } from "../components/admin/admin-data";

describe("gym management validation and fee helpers", () => {
  it("validates member details in international phone format", () => {
    const parsed = memberSchema.safeParse({
      full_name: "Anita Sharma",
      phone_e164: "+919876543210",
      email: "",
      joined_on: "2026-11-22",
      membership_plan: "Monthly",
      membership_start: "",
      membership_end: "",
      status: "active",
      notes: "",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.email).toBeNull();
  });

  it("rejects impossible dates and malformed member phone numbers", () => {
    expect(attendanceSchema.safeParse({ member_id: "3a18924e-4a7c-4c5e-944a-68efde8738f0", attendance_date: "2026-02-30" }).success).toBe(false);
    expect(memberSchema.safeParse({ full_name: "A Member", phone_e164: "9876543210", joined_on: "2026-11-22", membership_plan: "Monthly" }).success).toBe(false);
  });

  it("accepts only valid positive fee records", () => {
    expect(feeSchema.safeParse({ member_id: "3a18924e-4a7c-4c5e-944a-68efde8738f0", description: "Monthly dues", amount: 1200, due_date: "2026-11-30" }).success).toBe(true);
    expect(feeSchema.safeParse({ member_id: "3a18924e-4a7c-4c5e-944a-68efde8738f0", description: "Monthly dues", amount: 0, due_date: "2026-11-30" }).success).toBe(false);
  });

  it("requires a valid payment date, amount, and method", () => {
    const payment = { fee_id: "3a18924e-4a7c-4c5e-944a-68efde8738f0", amount: 300, payment_method: "upi", paid_on: "2026-11-22" };
    expect(paymentSchema.safeParse(payment).success).toBe(true);
    expect(paymentSchema.safeParse({ ...payment, paid_on: "2026-02-30" }).success).toBe(false);
  });

  it("rejects a payment date after today's India date with a clear message", () => {
    const tomorrow = new Date(`${getIndiaDate()}T12:00:00.000Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const futureDate = tomorrow.toISOString().slice(0, 10);
    const result = paymentSchema.safeParse({
      fee_id: "3a18924e-4a7c-4c5e-944a-68efde8738f0",
      amount: 300,
      payment_method: "upi",
      paid_on: futureDate,
    });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toBe("Payment date cannot be in the future.");
  });

  it("calculates paid, pending, and overdue fee states", () => {
    expect(feeStatus(1000, 1000, "2026-11-01", "2026-11-22")).toBe("paid");
    expect(feeStatus(1000, 0, "2026-11-22", "2026-11-22")).toBe("pending");
    expect(feeStatus(1000, 200, "2026-11-21", "2026-11-22")).toBe("overdue");
  });

  it("calculates daily, Monday-to-Sunday weekly, and monthly attendance report ranges", () => {
    expect(attendancePeriodRange("2026-11-22", "daily")).toEqual({ from: "2026-11-22", to: "2026-11-22" });
    expect(attendancePeriodRange("2026-11-22", "weekly")).toEqual({ from: "2026-11-16", to: "2026-11-22" });
    expect(attendancePeriodRange("2026-11-22", "monthly")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });

  it("validates attendance correction ids and escapes report CSV values", () => {
    expect(attendanceCorrectionSchema.safeParse({ id: "3a18924e-4a7c-4c5e-944a-68efde8738f0" }).success).toBe(true);
    expect(attendanceCorrectionSchema.safeParse({ id: "not-a-uuid" }).success).toBe(false);
    expect(csvContent([["Member", "Notes"], ["Anita", 'Paid, "cash"']])).toBe('"Member","Notes"\r\n"Anita","Paid, ""cash"""');
  });

  it("creates personalized encoded WhatsApp reminders for pending and overdue fees", () => {
    const url = feeReminderUrl("+919876543210", "Anita Sharma", "Monthly dues", 1200, "2026-11-30", "pending");
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://wa.me/919876543210");
    expect(parsed.searchParams.get("text")).toContain("Anita Sharma");
    expect(parsed.searchParams.get("text")).toContain("₹1200.00");
    expect(parsed.searchParams.get("text")).toContain("2026-11-30");
    expect(parsed.searchParams.get("text")).toContain("pending membership fee");

    const overdue = new URL(feeReminderUrl("+919876543210", "Anita Sharma", "Monthly dues", 1200, "2026-11-30", "overdue"));
    expect(overdue.searchParams.get("text")).toContain("fee is overdue");
  });
});
