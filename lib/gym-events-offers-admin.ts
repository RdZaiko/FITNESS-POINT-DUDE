import { z } from "zod";

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

const isoDate = z.string().refine(isIsoDate, "Enter a valid date.");
const imageUrl = z.string().trim().max(1000).refine((value) => {
  if (value === "") return true;
  if (/\s/.test(value)) return false;
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  try { return new URL(value).protocol === "https:"; } catch { return false; }
}, "Enter an HTTPS image URL or a site-relative path.");

const eventFields = {
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(1).max(5000),
  image_url: imageUrl,
  event_type: z.enum(["event", "offer"]),
  start_date: isoDate,
  end_date: isoDate,
};

export const gymEventOfferDraftSchema = z.object(eventFields).superRefine((value, context) => {
  if (value.end_date < value.start_date) {
    context.addIssue({ code: "custom", path: ["end_date"], message: "End date must be on or after the start date." });
  }
});

export const gymEventOfferCreateSchema = gymEventOfferDraftSchema;

const id = z.string().uuid();
const eventOfferAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("edit"), id, ...eventFields }).strict(),
  z.object({ action: z.literal("publish"), id }).strict(),
  z.object({ action: z.literal("hide"), id }).strict(),
  z.object({ action: z.literal("pin"), id }).strict(),
  z.object({ action: z.literal("unpin"), id }).strict(),
  z.object({ action: z.literal("archive"), id }).strict(),
]);

export const gymEventOfferMutationSchema = eventOfferAction;
export const gymEventOfferDeleteSchema = z.object({ id }).strict();
export const gymEventOfferStatuses = ["all", "draft", "published", "hidden", "archived"] as const;
export type GymEventOfferAction = z.infer<typeof gymEventOfferMutationSchema>;
export type GymEventOfferStatus = Exclude<(typeof gymEventOfferStatuses)[number], "all">;

export type GymEventOfferCurrent = {
  status: GymEventOfferStatus;
  is_pinned: boolean;
  start_date: string;
  end_date: string;
};

export type GymEventOfferChanges = Record<string, string | boolean | null>;
export type GymEventOfferActionResult =
  | { ok: true; changes: GymEventOfferChanges }
  | { ok: false; message: string };

export function buildGymEventOfferChanges(
  action: GymEventOfferAction,
  current: GymEventOfferCurrent,
  adminId: string,
  now: string,
): GymEventOfferActionResult {
  if (action.action === "edit") {
    const { title, description, image_url, event_type, start_date, end_date } = action;
    return { ok: true, changes: { title, description, image_url, event_type, start_date, end_date } };
  }

  switch (action.action) {
    case "publish":
      if (current.end_date < current.start_date) {
        return { ok: false, message: "This entry has an invalid date range and cannot be published." };
      }
      return { ok: true, changes: {
        status: "published", is_pinned: false, published_at: now, published_by: adminId,
        archived_at: null, archived_by: null,
      } };
    case "hide":
      return { ok: true, changes: {
        status: "hidden", is_pinned: false, published_at: null, published_by: null,
        archived_at: null, archived_by: null,
      } };
    case "pin":
      if (current.status !== "published") {
        return { ok: false, message: "Only published entries can be pinned." };
      }
      return { ok: true, changes: { is_pinned: true } };
    case "unpin":
      return { ok: true, changes: { is_pinned: false } };
    case "archive":
      return { ok: true, changes: {
        status: "archived", is_pinned: false, published_at: null, published_by: null,
        archived_at: now, archived_by: adminId,
      } };
  }
}