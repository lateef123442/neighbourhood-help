import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anon || !service) throw new Error("Missing location function environment.");
const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
const uuid = (value: unknown) => typeof value === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const ACTIVE_ASSIGNMENT_STATES = ["assigned", "on_the_way", "in_progress"];
const ACTIVE_REQUEST_STATES = ["assigned", "on_the_way", "in_progress"];
const CONSENT_VERSION = "neighbourhood-help-location-v1";
const LOCATION_TTL_MS = 24 * 60 * 60 * 1000;
const MIN_UPDATE_INTERVAL_MS = 5_000;

type PointInput = { latitude: unknown; longitude: unknown; accuracyM?: unknown };
function validPoint(input: PointInput) {
  return typeof input.latitude === "number" && Number.isFinite(input.latitude)
    && input.latitude >= -90 && input.latitude <= 90
    && typeof input.longitude === "number" && Number.isFinite(input.longitude)
    && input.longitude >= -180 && input.longitude <= 180
    && (input.accuracyM === undefined || input.accuracyM === null
      || (typeof input.accuracyM === "number" && Number.isFinite(input.accuracyM)
        && input.accuracyM >= 0 && input.accuracyM <= 1_000));
}
function pointValues(input: PointInput) {
  return {
    latitude: input.latitude as number,
    longitude: input.longitude as number,
    accuracy_m: typeof input.accuracyM === "number" ? input.accuracyM : null,
    recorded_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + LOCATION_TTL_MS).toISOString(),
  };
}
async function insertLocation(sessionId: string, input: PointInput) {
  const { error } = await db.from("location_updates").insert({ session_id: sessionId, ...pointValues(input) });
  if (error) throw error;
  // Keep a short, request-scoped route breadcrumb for operations and customer support; the database retention job removes points after 24 hours.
  await db.from("location_updates").delete().eq("session_id", sessionId).lt("expires_at", new Date().toISOString());
}
async function getActiveAssignment(requestId: string, helperId: string) {
  const { data, error } = await db.from("assignments")
    .select("id,request_id,helper_id,status")
    .eq("request_id", requestId).eq("helper_id", helperId)
    .in("status", ACTIVE_ASSIGNMENT_STATES).maybeSingle();
  if (error) throw error;
  return data;
}
async function authenticate(request: Request) {
  const bearer = /^Bearers+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return null;
  const { data, error } = await auth.auth.getUser(bearer[1].trim());
  if (error || !data.user) return null;
  return data.user;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "GET" && request.method !== "POST") {
    return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }, 405);
  }
  const user = await authenticate(request);
  if (!user) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to share or view live location." } }, 401);

  if (request.method === "GET") {
    const parsed = new URL(request.url);
    const requestIdValue = parsed.searchParams.get("requestId");
    if (!uuid(requestIdValue)) return json({ error: { code: "INVALID_REQUEST_ID", message: "A valid request ID is required." } }, 400);
    const requestId = requestIdValue as string;

    const { data: serviceRequest, error: requestError } = await db.from("service_requests")
      .select("id,customer_id,status").eq("id", requestId).maybeSingle();
    if (requestError) return json({ error: { code: "TRACKING_UNAVAILABLE", message: "Live tracking could not be loaded." } }, 503);
    if (!serviceRequest) return json({ error: { code: "REQUEST_NOT_FOUND", message: "This service request was not found." } }, 404);
    const isCustomer = serviceRequest.customer_id === user.id;
    if (!isCustomer) {
      const helperAssignment = await getActiveAssignment(requestId, user.id);
      if (!helperAssignment) {
        return json({ error: { code: "TRACKING_ACCESS_DENIED", message: "You are not the assigned helper for this request." } }, 403);
      }
    }
    if (!ACTIVE_REQUEST_STATES.includes(serviceRequest.status)) return json({ data: null });

    const { data: activeAssignment, error: assignmentError } = await db.from("assignments")
      .select("id,helper_id,status").eq("request_id", requestId).in("status", ACTIVE_ASSIGNMENT_STATES).maybeSingle();
    if (assignmentError) return json({ error: { code: "TRACKING_UNAVAILABLE", message: "Live tracking could not be loaded." } }, 503);
    if (!activeAssignment) return json({ data: null });
    if (!isCustomer && activeAssignment.helper_id !== user.id) {
      return json({ error: { code: "TRACKING_ACCESS_DENIED", message: "You are not the assigned helper for this request." } }, 403);
    }

    const { data: session, error: sessionError } = await db.from("location_sessions")
      .select("id,started_at").eq("request_id", requestId).eq("helper_id", activeAssignment.helper_id)
      .is("stopped_at", null).maybeSingle();
    if (sessionError) return json({ error: { code: "TRACKING_UNAVAILABLE", message: "Live tracking could not be loaded." } }, 503);
    if (!session) return json({ data: null });

    const now = new Date().toISOString();
    const { data: latest, error: locationError } = await db.from("location_updates")
      .select("latitude,longitude,accuracy_m,recorded_at,expires_at")
      .eq("session_id", session.id).gt("expires_at", now)
      .order("recorded_at", { ascending: false }).limit(1).maybeSingle();
    if (locationError) return json({ error: { code: "TRACKING_UNAVAILABLE", message: "Live tracking could not be loaded." } }, 503);
    return json({ data: latest ?? null });
  }

  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 4096) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The location update is too large." } }, 413);
    input = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return json({ error: { code: "INVALID_JSON", message: "The location update could not be read." } }, 400);
  }
  const requestIdValue = input.requestId;
  if (!uuid(requestIdValue)) return json({ error: { code: "INVALID_REQUEST_ID", message: "A valid request ID is required." } }, 400);
  const requestId = requestIdValue as string;
  const action = input.action;
  if (!["start_tracking", "update_location", "stop_tracking"].includes(String(action))) {
    return json({ error: { code: "INVALID_ACTION", message: "Use start_tracking, update_location or stop_tracking." } }, 400);
  }
  if (action === "stop_tracking") {
    const { data, error } = await db.from("location_sessions")
      .update({ stopped_at: new Date().toISOString() })
      .eq("request_id", requestId).eq("helper_id", user.id).is("stopped_at", null)
      .select("id").maybeSingle();
    if (error) return json({ error: { code: "TRACKING_STOP_FAILED", message: "Location sharing could not be stopped." } }, 503);
    return json({ data: { stopped: Boolean(data) } });
  }

  const { data: serviceRequest, error: requestError } = await db.from("service_requests")
    .select("id,status").eq("id", requestId).maybeSingle();
  if (requestError) return json({ error: { code: "TRACKING_UNAVAILABLE", message: "The request could not be checked." } }, 503);
  if (!serviceRequest || !ACTIVE_REQUEST_STATES.includes(serviceRequest.status)) {
    return json({ error: { code: "REQUEST_NOT_TRACKABLE", message: "Live sharing is available only while the assigned job is active." } }, 409);
  }
  const assignment = await getActiveAssignment(requestId, user.id);
  if (!assignment) return json({ error: { code: "TRACKING_ACCESS_DENIED", message: "Only the assigned helper can share location for this request." } }, 403);

  if (action === "start_tracking" && input.consentVersion !== CONSENT_VERSION) {
    return json({ error: { code: "LOCATION_CONSENT_REQUIRED", message: "Confirm the live location-sharing notice before continuing." } }, 400);
  }
  const point = { latitude: input.latitude, longitude: input.longitude, accuracyM: input.accuracyM };
  if (!validPoint(point)) return json({ error: { code: "INVALID_LOCATION", message: "The GPS coordinates or accuracy value is invalid." } }, 400);

  let sessionId: string | null = null;
  const { data: currentSession, error: currentError } = await db.from("location_sessions")
    .select("id,helper_id").eq("request_id", requestId).is("stopped_at", null).maybeSingle();
  if (currentError) return json({ error: { code: "TRACKING_UNAVAILABLE", message: "The location session could not be loaded." } }, 503);

  if (currentSession && currentSession.helper_id !== user.id) {
    return json({ error: { code: "TRACKING_SESSION_CONFLICT", message: "Another helper already owns the active location session." } }, 409);
  }
  if (currentSession) {
    sessionId = currentSession.id;
  } else if (action === "start_tracking") {
    const { data: created, error: createError } = await db.from("location_sessions")
      .insert({ request_id: requestId, helper_id: user.id, consent_version: CONSENT_VERSION })
      .select("id").single();
    if (createError) {
      if (createError.code === "23505") {
        const { data: raced } = await db.from("location_sessions").select("id,helper_id")
          .eq("request_id", requestId).is("stopped_at", null).maybeSingle();
        if (raced?.helper_id === user.id) sessionId = raced.id;
        else return json({ error: { code: "TRACKING_SESSION_CONFLICT", message: "The location session could not be started." } }, 409);
      } else {
        return json({ error: { code: "TRACKING_START_FAILED", message: "Live location sharing could not be started." } }, 503);
      }
    } else sessionId = created.id;
  } else {
    return json({ error: { code: "TRACKING_NOT_STARTED", message: "Start location sharing before sending live updates." } }, 409);
  }

  if (!sessionId) return json({ error: { code: "TRACKING_START_FAILED", message: "Live location sharing could not be started." } }, 503);
  if (action === "update_location") {
    const { data: latest } = await db.from("location_updates").select("recorded_at")
      .eq("session_id", sessionId).order("recorded_at", { ascending: false }).limit(1).maybeSingle();
    if (latest?.recorded_at && Date.now() - Date.parse(latest.recorded_at) < MIN_UPDATE_INTERVAL_MS) {
      return json({ data: { accepted: false, reason: "rate_limited" } }, 202);
    }
  }

  try {
    await insertLocation(sessionId, point);
  } catch (error) {
    console.error("Live location insert failed", error);
    return json({ error: { code: "LOCATION_SAVE_FAILED", message: "Your live location could not be saved." } }, 503);
  }
  return json({ data: { accepted: true, recorded_at: new Date().toISOString() } });
});
