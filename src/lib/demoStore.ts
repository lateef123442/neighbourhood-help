import type { DemoState } from "../app/types";
import { SEED_DEMO_STATE } from "../data/demoData";

const STORAGE_KEY = "neighbourhood-help-demo-v2";

function cloneSeed(): DemoState {
  return JSON.parse(JSON.stringify(SEED_DEMO_STATE)) as DemoState;
}

export function loadDemoState(): DemoState {
  if (typeof window === "undefined") return cloneSeed();
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) return cloneSeed();
    const parsed = JSON.parse(saved) as Partial<DemoState>;
    if (!parsed.customer || !Array.isArray(parsed.requests) || !Array.isArray(parsed.routines)) {
      return cloneSeed();
    }
    return { ...cloneSeed(), ...parsed };
  } catch {
    return cloneSeed();
  }
}

export function saveDemoState(state: DemoState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // The prototype remains usable even when browser storage is unavailable.
  }
}

export function resetDemoState(): DemoState {
  const fresh = cloneSeed();
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage restrictions in private browsing.
    }
  }
  return fresh;
}

export function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}
