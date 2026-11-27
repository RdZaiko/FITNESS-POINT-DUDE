import { describe, expect, it } from "vitest";
import { buildGymFeedbackEditChanges, gymFeedbackAdminMutationSchema } from "./gym-feedback-admin";

const id = "123e4567-e89b-42d3-a456-426614174000";

describe("gym feedback moderation actions", () => {
  it("accepts the supported moderation and publication actions", () => {
    for (const action of ["approve", "reject", "publish", "hide", "pin", "unpin"] as const) {
      expect(gymFeedbackAdminMutationSchema.safeParse({ id, action }).success).toBe(true);
    }
  });
  it("accepts bounded feedback edits", () => {
    expect(gymFeedbackAdminMutationSchema.safeParse({ id, action: "edit", name: "Gym member", message: "The gym team is helpful.", rating: 4, publicConsent: true }).success).toBe(true);
  });
  it("edits content without changing moderation metadata", () => {
    const input = { id, action: "edit" as const, name: "Gym member", message: "The gym team is helpful.", rating: 4, publicConsent: true };
    expect(buildGymFeedbackEditChanges(input)).toEqual({
      name: input.name, message: input.message, rating: input.rating, public_consent: input.publicConsent,
    });
  });
  it("rejects invalid ratings, invalid IDs, and client-supplied moderation data", () => {
    const validEdit = { id, action: "edit", name: "Gym member", message: "The gym team is helpful.", rating: 4, publicConsent: true };
    expect(gymFeedbackAdminMutationSchema.safeParse({ ...validEdit, rating: 8 }).success).toBe(false);
    expect(gymFeedbackAdminMutationSchema.safeParse({ ...validEdit, id: "not-a-uuid" }).success).toBe(false);
    expect(gymFeedbackAdminMutationSchema.safeParse({ ...validEdit, status: "approved" }).success).toBe(false);
  });
});