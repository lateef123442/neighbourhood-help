import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anon || !service) throw new Error("Helper schedule environment is not configured.");

const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

async function authenticate(request: Request) {
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return null;
  const { data, error } = await auth.auth.getUser(bearer[1].trim());
  if (error || !data.user) return null;
  return data.user;
}
function normaliseSchedule(row: { availability_days: number[]; availability_start_time: string; availability_end_time: string }) {
  return {
    days: (row.availability_days ?? []).map(Number),
    startTime: String(row.availability_start_time).slice(0, 5),
    endTime: String(row.availability_end_time).slice(0, 5),
    timezone: "Africa/Lagos",
  };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "GET" && request.method !== "POST") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }, 405);
  const user = await authenticate(request);
  if (!user) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to manage working hours." } }, 401);

  const { data: role, error: roleError } = await db.from("user_roles")
    .select("user_id").eq("user_id", user.id).eq("role", "helper").maybeSingle();
  if (roleError) return json({ error: { code: "SCHEDULE_UNAVAILABLE", message: "Your helper profile could not be checked." } }, 503);
  if (!role) return json({ error: { code: "HELPER_ACCESS_REQUIRED", message: "A helper account is required." } }, 403);

  if (request.method === "GET") {
    const { data: profile, error } = await db.from("helper_profiles")
      .select("availability_days,availability_start_time,availability_end_time")
      .eq("user_id", user.id).maybeSingle();
    if (error) return json({ error: { code: "SCHEDULE_UNAVAILABLE", message: "Your working hours could not be loaded." } }, 503);
    if (!profile) return json({ error: { code: "HELPER_PROFILE_REQUIRED", message: "Complete your helper profile before setting working hours." } }, 404);
    return json({ data: normaliseSchedule(profile) });
  }

  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 4096) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The request is too large." } }, 413);
    input = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return json({ error: { code: "INVALID_JSON", message: "The schedule request could not be read." } }, 400);
  }
  if (input.action !== "save") return json({ error: { code: "INVALID_ACTION", message: "Use the save action." } }, 400);

  const days = input.days;
  const startTime = typeof input.startTime === "string" ? input.startTime : "";
  const endTime = typeof input.endTime === "string" ? input.endTime : "";
  if (!Array.isArray(days) || days.length > 7
      || days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
      || new Set(days).size !== days.length) {
    return json({ error: { code: "INVALID_DAYS", message: "Choose valid working days." } }, 400);
  }
  if (!TIME.test(startTime) || !TIME.test(endTime) || startTime >= endTime) {
    return json({ error: { code: "INVALID_TIME_RANGE", message: "End time must be later than start time." } }, 400);
  }
  const { data: profile, error } = await db.from("helper_profiles")
    .update({
      availability_days: days,
      availability_start_time: startTime + ":00",
      availability_end_time: endTime + ":00",
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", user.id)
    .select("availability_days,availability_start_time,availability_end_time")
    .maybeSingle();
  if (error) {
    console.error("Helper working-hours save failed", { code: error.code, message: error.message });
    return json({ error: { code: "SCHEDULE_SAVE_FAILED", message: "Your working hours could not be saved." } }, 503);
  }
  if (!profile) return json({ error: { code: "HELPER_PROFILE_REQUIRED", message: "Complete your helper profile before setting working hours." } }, 404);
  return json({ data: normaliseSchedule(profile) });
});
