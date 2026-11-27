import { z } from "zod";

const idField = z.string().uuid();
const editFields = {
  name: z.string().trim().min(2).max(80),
  message: z.string().trim().min(10).max(2000),
  rating: z.number().int().min(1).max(5),
  publicConsent: z.boolean(),
};

export const gymFeedbackAdminMutationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), id: idField }).strict(),
  z.object({ action: z.literal("reject"), id: idField }).strict(),
  z.object({ action: z.literal("publish"), id: idField }).strict(),
  z.object({ action: z.literal("hide"), id: idField }).strict(),
  z.object({ action: z.literal("pin"), id: idField }).strict(),
  z.object({ action: z.literal("unpin"), id: idField }).strict(),
  z.object({ action: z.literal("edit"), id: idField, ...editFields }).strict(),
]);

export type GymFeedbackAdminMutation = z.infer<typeof gymFeedbackAdminMutationSchema>;
export function buildGymFeedbackEditChanges(input: Extract<GymFeedbackAdminMutation, { action: "edit" }>) {
  return {
    name: input.name,
    message: input.message,
    rating: input.rating,
    public_consent: input.publicConsent,
  };
}
