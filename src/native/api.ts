export interface RemoteService { id: string; name: string; description: string; icon: string; }
export interface RemoteArea { id: string; name: string; }
interface HealthResponse { status: "ok"; database: "connected"; activeServices: number; }
export interface BackendSnapshot { health: HealthResponse; services: RemoteService[]; areas: RemoteArea[]; }

const SUPABASE_URL = "https://czfkfufhpigdxgaooaua.supabase.co";
// This publishable key is intended for client applications. Never place a service-role key here.
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_rUCY1B342Vz00_SKiVZJeA_3NyZvQXn";
const FUNCTION_URL = `${SUPABASE_URL}/functions/v1/neighbourhood-help-api`;

async function readEndpoint<T>(action: "health" | "services" | "areas"): Promise<T> {
  const response = await fetch(`${FUNCTION_URL}?action=${action}`, {
    method: "GET",
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Accept: "application/json" },
  });
  let payload: { data?: T; error?: { message?: string } };
  try { payload = await response.json() as { data?: T; error?: { message?: string } }; }
  catch { throw new Error("Supabase returned an unreadable response."); }
  if (!response.ok || payload.error || payload.data === undefined) {
    throw new Error(payload.error?.message ?? `Supabase request failed (${response.status}).`);
  }
  return payload.data;
}

export async function getBackendSnapshot(): Promise<BackendSnapshot> {
  const [health, services, areas] = await Promise.all([
    readEndpoint<HealthResponse>("health"),
    readEndpoint<RemoteService[]>("services"),
    readEndpoint<RemoteArea[]>("areas"),
  ]);
  if (health.status !== "ok" || health.database !== "connected") {
    throw new Error("Neighbourhood Help database health check failed.");
  }
  return { health, services, areas };
}
