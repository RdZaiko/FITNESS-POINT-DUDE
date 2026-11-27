import { describe, expect, it } from "vitest";
import { attendanceCorrectionSchema, attendancePeriodRange, attendanceSchema, feeSchema, feeStatus, feeReminderUrl, getIndiaDate, memberSchema, membershipExpiryDate, paymentSchema } from "./gym-management";
import { csvContent } from "../components/admin/admin-data";
import { andOrFilters, attendanceCursorFilter, isAttendanceCursor, isFeeCursor, isMemberCursor, isPaymentCursor, memberCursorFilter, moveCursorStack, pageSummary, parseCursor, parsePageRequest } from "./gym-pagination";
import { apiRateLimitResponse } from "./gym-rate-limit";
import { gym } from "./gym-config";

describe("gym management validation and fee helpers", () => {
  it("keeps public membership prices and promotional durations aligned with the owner-provided plans", () => {
    expect(gym.membershipPlans.map(({ price, months }) => [price, months])).toEqual([
      [999, 1], [2999, 3], [3999, 8], [7999, 15],
    ]);
    expect(gym.openingHours).toEqual([
      { days: "Morning training", time: "5:00 AM – 10:00 AM" },
      { days: "Special personal training", time: "10:00 AM – 12:00 PM" },
      { days: "Evening training", time: "4:00 PM – 10:00 PM" },
      { days: "Sunday", time: "CLOSED — WEEKLY OFF" },
    ]);
    expect(gym.membershipPlans.map(({ name, price, bonusMonths, months }) => ({ name, price, bonusMonths, months }))).toEqual([
      { name: "1 Month", price: 999, bonusMonths: 0, months: 1 },
      { name: "3 Months", price: 2999, bonusMonths: 0, months: 3 },
      { name: "6 Months", price: 3999, bonusMonths: 2, months: 8 },
      { name: "1 Year", price: 7999, bonusMonths: 3, months: 15 },
    ]);
  });

  it("uses the confirmed public contacts, map, Instagram and current trainer only", () => {
    expect(gym.phone).toBe("+919911474644");
    expect(gym.phoneDisplay).toBe("+91 99114 74644");
    expect(gym.alternatePhone).toBe("+919910754644");
    expect(gym.alternatePhoneDisplay).toBe("+91 99107 54644");
    expect(gym.email).toBe("fitnesspointdudeofficial@gmail.com");
    expect(gym.directionsUrl).toBe("https://maps.app.goo.gl/EiVEYcBnqtrH2voVA?g_st=ac");
    expect(gym.whatsappUrl).toBe("https://wa.me/919911474644");
    expect(gym.social.instagram).toBe("https://www.instagram.com/fitness_point_dude?lqvp=OHVqMG0tNjFsa3I0");
    expect(gym.trainers).toEqual([{
      name: "Sonu Bhatia",
      photo: "/images/gym-trainer-sonu.jpg",
      experience: "5+ Years Experience",
      expertise: ["Chest Training", "Back Training", "Deadlift & Strength Training", "Workout Guidance"],
      achievements: ["7 Gold Medals in Powerlifting", "5 Silver Medals in Powerlifting", "3 Bronze Medals in Powerlifting", "3rd Place in Bodybuilding", "Guest of Honour Award"],
    }]);
  });

  it("includes both weight-loss and weight-gain programs without unverified trainer claims", () => {
    expect(gym.programs.map(({ name }) => name)).toContain("Weight Loss Program");
    expect(gym.programs.map(({ name }) => name)).toContain("Weight Gain Program");
    expect(gym.programs.map(({ name }) => name)).not.toContain("Fat Loss Training");
    expect(gym.services.map(({ name }) => name)).not.toContain("Trainer qualifications");
    expect(gym.services.map(({ name }) => name)).not.toContain("Membership Plans");
    expect(gym.services.map(({ name }) => name)).toContain("Strength & Powerlifting Training");
    expect(gym.services.find(({ name }) => name === "Strength & Powerlifting Training")?.description).toMatch(/strength.*lifting technique.*powerlifting/i);
    expect(gym.services.map(({ name }) => name)).not.toContain("Special Events and Offers");
    expect(gym.freeTrialStatus).toBe("2 days free trial");
  });

  it("calculates membership expiry using the full promotional duration and clamps month ends", () => {
    expect(membershipExpiryDate("2026-01-31", 1)).toBe("2026-02-28");
    expect(membershipExpiryDate("2026-11-26", 8)).toBe("2027-07-26");
    expect(membershipExpiryDate("2026-11-26", 15)).toBe("2028-02-26");
    expect(() => membershipExpiryDate("2026-02-30", 1)).toThrow();
    expect(() => membershipExpiryDate("2026-01-01", 0)).toThrow();
  });

  it("bounds server pagination and reports whether another page exists", () => {
    const page = parsePageRequest(new URLSearchParams("page=2&pageSize=25"));
    expect(page).toEqual({ page: 2, pageSize: 25, from: 25, to: 49 });
    expect(pageSummary(page, 50)).toEqual({ page: 2, pageSize: 25, total: 50, hasMore: false });
    expect(parsePageRequest(new URLSearchParams("page=0&pageSize=1000"))).toEqual({ page: 1, pageSize: 100, from: 0, to: 99 });
  });

  it("returns a retryable HTTP 429 response for throttled admin APIs", async () => {
    const response = apiRateLimitResponse(4.2);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("5");
    expect(await response.json()).toEqual({ error: "Too many requests. Please wait briefly and try again." });
  });

  it("validates stable keyset cursors and builds exact tuple filters", () => {
    const params = new URLSearchParams({ cursor: JSON.stringify({ createdAt: "2026-11-22T10:00:00.000Z", id: "3a18924e-4a7c-4c5e-944a-68efde8738f0" }) });
    const cursor = parseCursor(params, isMemberCursor);
    expect(cursor).toEqual({ createdAt: "2026-11-22T10:00:00.000Z", id: "3a18924e-4a7c-4c5e-944a-68efde8738f0" });
    if (cursor === null || cursor === false) throw new Error("Expected a valid member cursor");
    expect(memberCursorFilter(cursor)).toBe("created_at.lt.2026-11-22T10:00:00.000Z,and(created_at.eq.2026-11-22T10:00:00.000Z,id.lt.3a18924e-4a7c-4c5e-944a-68efde8738f0)");
    expect(andOrFilters("name.ilike.%ana%,phone.ilike.%ana%", memberCursorFilter(cursor)))
      .toBe("and(or(name.ilike.%ana%,phone.ilike.%ana%),or(created_at.lt.2026-11-22T10:00:00.000Z,and(created_at.eq.2026-11-22T10:00:00.000Z,id.lt.3a18924e-4a7c-4c5e-944a-68efde8738f0)))");
    expect(isAttendanceCursor({ fullName: 'A "quoted", name', id: "3a18924e-4a7c-4c5e-944a-68efde8738f0" })).toBe(true);
    expect(attendanceCursorFilter({ fullName: 'A "quoted", name', id: "3a18924e-4a7c-4c5e-944a-68efde8738f0" }))
      .toBe('full_name.gt."A \\"quoted\\", name",and(full_name.eq."A \\"quoted\\", name",id.gt.3a18924e-4a7c-4c5e-944a-68efde8738f0)');
    expect(parseCursor(new URLSearchParams("cursor=%7Bbad"), isMemberCursor)).toBe(false);
    expect(isFeeCursor({ createdAt: "2026-11-22T10:00:00.000Z", id: "3a18924e-4a7c-4c5e-944a-68efde8738f0" })).toBe(true);
    expect(isFeeCursor({ dueDate: "2026-11-22", id: "3a18924e-4a7c-4c5e-944a-68efde8738f0" })).toBe(false);
    expect(isPaymentCursor({ paidAt: "2026-11-22T10:00:00.000Z", id: "3a18924e-4a7c-4c5e-944a-68efde8738f0" })).toBe(true);
    expect(isPaymentCursor({ paidOn: "2026-11-22", paidAt: "not-a-date", id: "3a18924e-4a7c-4c5e-944a-68efde8738f0" })).toBe(false);
  });

  it("keeps cursor page boundaries stable when rows are inserted concurrently", () => {
    const second = { createdAt: "2026-11-21T10:00:00.000Z", id: "4a18924e-4a7c-4c5e-944a-68efde8738f0" };
    const stack = moveCursorStack([null], 2, second);
    const cursorForSecondPage = stack[1];
    // A new, newer member changes the total but cannot shift an existing page boundary.
    const afterConcurrentInsert = moveCursorStack(stack, 2, { createdAt: "2026-11-23T10:00:00.000Z", id: "5a18924e-4a7c-4c5e-944a-68efde8738f0" });
    expect(cursorForSecondPage).toBe(JSON.stringify(second));
    expect(afterConcurrentInsert[1]).toBe(cursorForSecondPage);
    expect(moveCursorStack(stack, 3, null)).toEqual(stack);
    expect(moveCursorStack(stack, 1, null)).toEqual([null]);
  });

  it("keeps fee and payment page anchors stable when a correction changes a displayed date", () => {
    const id = "3a18924e-4a7c-4c5e-944a-68efde8738f0";
    const fee = { createdAt: "2026-11-20T10:00:00.000Z", dueDate: "2026-11-30", id };
    const payment = { paidAt: "2026-11-21T10:00:00.000Z", paidOn: "2026-11-21", id };
    const feeCursor = { createdAt: fee.createdAt, id: fee.id };
    const paymentCursor = { paidAt: payment.paidAt, id: payment.id };

    fee.dueDate = "2026-12-31";
    payment.paidOn = "2026-11-19";

    expect(isFeeCursor(feeCursor)).toBe(true);
    expect(isPaymentCursor(paymentCursor)).toBe(true);
    expect(feeCursor).toEqual({ createdAt: "2026-11-20T10:00:00.000Z", id });
    expect(paymentCursor).toEqual({ paidAt: "2026-11-21T10:00:00.000Z", id });
  });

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

  it("neutralizes spreadsheet formulas in exported member-controlled CSV values", () => {
    expect(csvContent([["=1+1", "+SUM(A1:A2)", "  @command", "-1", "Regular text"]]))
      .toBe('"\'=1+1","\'+SUM(A1:A2)","\'  @command","\'-1","Regular text"');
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
