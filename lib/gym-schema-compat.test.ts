import { describe, expect, it } from "vitest";
import { isMissingFunctionError, isMissingRelationError } from "./gym-schema-compat";

describe("narrow missing-schema compatibility checks", () => {
  it("recognizes only a specifically named missing relation", () => {
    expect(isMissingRelationError({ code: "PGRST205", message: "Could not find table public.gym_events_offers_public_text in schema cache" }, "gym_events_offers_public_text")).toBe(true);
    expect(isMissingRelationError({ code: "42P01", message: "relation \"gym_challenge_join_requests\" does not exist" }, "gym_challenge_join_requests")).toBe(true);
    expect(isMissingRelationError({ code: "PGRST205", message: "Could not find table public.other_table in schema cache" }, "gym_events_offers_public_text")).toBe(false);
    expect(isMissingRelationError({ code: "42501", message: "permission denied for relation gym_events_offers_public_text" }, "gym_events_offers_public_text")).toBe(false);
    expect(isMissingRelationError({ message: "network unavailable" }, "gym_events_offers_public_text")).toBe(false);
  });

  it("recognizes only a specifically named missing function", () => {
    expect(isMissingFunctionError({ code: "PGRST202", message: "Could not find function request_gym_challenge_join" }, "request_gym_challenge_join")).toBe(true);
    expect(isMissingFunctionError({ code: "42883", message: "function review_gym_challenge_join_request(uuid,text) does not exist" }, "review_gym_challenge_join_request")).toBe(true);
    expect(isMissingFunctionError({ code: "42501", message: "permission denied for function request_gym_challenge_join" }, "request_gym_challenge_join")).toBe(false);
    expect(isMissingFunctionError({ code: "PGRST202", message: "Could not find function join_gym_challenge" }, "request_gym_challenge_join")).toBe(false);
  });
});
