const DEMO_ACCESS_KEY = "neighbourhood-help-demo-entry-v1";

export function hasDemoAccess(): boolean {
  if (typeof window === "undefined") return false;

  try {
    return window.localStorage.getItem(DEMO_ACCESS_KEY) === "enabled";
  } catch {
    return false;
  }
}

export function setDemoAccess(enabled: boolean): void {
  if (typeof window === "undefined") return;

  try {
    if (enabled) {
      window.localStorage.setItem(DEMO_ACCESS_KEY, "enabled");
    } else {
      window.localStorage.removeItem(DEMO_ACCESS_KEY);
    }
  } catch {
    // The demo remains usable for this session when browser storage is unavailable.
  }
}
