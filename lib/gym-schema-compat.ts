type SchemaError = {
  code?: unknown;
  message?: unknown;
  details?: unknown;
  hint?: unknown;
};

function errorText(error: SchemaError): string {
  return [error.message, error.details, error.hint]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();
}

/** True only for a missing named relation, not authorization or transport errors. */
export function isMissingRelationError(error: unknown, relation: string): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as SchemaError;
  const text = errorText(candidate);
  return (candidate.code === "PGRST205" || candidate.code === "42P01")
    && text.includes(relation.toLowerCase());
}

/** True only for a missing named RPC, not authorization or transport errors. */
export function isMissingFunctionError(error: unknown, functionName: string): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as SchemaError;
  const text = errorText(candidate);
  return (candidate.code === "PGRST202" || candidate.code === "42883")
    && text.includes(functionName.toLowerCase());
}
