/** Local-only preview: the app has no authentication or database service. */
export function isLocalDemoMode() {
  return process.env.NODE_ENV !== "production";
}

export function isDemoEnabled() {
  return isLocalDemoMode();
}
