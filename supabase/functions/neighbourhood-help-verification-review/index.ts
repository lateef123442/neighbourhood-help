import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !publishableKey || !serviceRoleKey) throw new Error("Verification review API environment is not configured.");

const authClient = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers });
}
function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function validReasonCode(value: unknown): value is string {
  return typeof value === "string" && /^[a-z][a-z0-9_]{1,63}$/.test(value);
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (!["GET", "POST"].includes(request.method)) return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }, 405);

  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in with a reviewer account." } }, 401);
  const { data: authData, error: authError } = await authClient.auth.getUser(bearer[1].trim());
  if (authError || !authData.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
  const reviewerId = authData.user.id;

  if (request.method === "GET") {
    const { data, error } = await admin.rpc("get_helper_review_queue", { p_reviewer_id: reviewerId });
    if (error) {
      if (error.message?.includes("REVIEWER_ACCESS_REQUIRED")) return json({ error: { code: "REVIEWER_ACCESS_REQUIRED", message: "This account does not have verification reviewer permission." } }, 403);
      console.error("Reviewer queue failed", { code: error.code, message: error.message });
      return json({ error: { code: "REVIEW_QUEUE_UNAVAILABLE", message: "The review queue is unavailable." } }, 503);
    }
    return json({ data });
  }

  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 8192) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The decision details are too large." } }, 413);
    input = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return json({ error: { code: "INVALID_JSON", message: "The request body must be valid JSON." } }, 400);
  }

  if (!isUuid(input.applicationId) ||
      !["approved", "rejected", "more_information_required"].includes(String(input.decision)) ||
      !validReasonCode(input.reasonCode) ||
      (input.notesReference !== undefined && input.notesReference !== null &&
        (typeof input.notesReference !== "string" || input.notesReference.length > 200))) {
    return json({ error: { code: "INVALID_REVIEW_DECISION", message: "Provide an application ID, valid decision and reason code." } }, 400);
  }

  const { data, error } = await admin.rpc("record_helper_application_decision", {
    p_reviewer_id: reviewerId,
    p_application_id: input.applicationId,
    p_decision: input.decision,
    p_reason_code: input.reasonCode,
    p_notes_reference: input.notesReference ?? null,
  });
  if (error) {
    const message = error.message ?? "";
    if (message.includes("REVIEWER_ACCESS_REQUIRED")) return json({ error: { code: "REVIEWER_ACCESS_REQUIRED", message: "This account does not have verification reviewer permission." } }, 403);
    if (message.includes("VERIFIED_EVIDENCE_REQUIRED")) return json({ error: { code: "VERIFIED_EVIDENCE_REQUIRED", message: "Approval is blocked until a profile photo and both ID sides are privately uploaded, scanned clean and accepted by review." } }, 409);
    if (message.includes("APPLICATION_NOT_FOUND")) return json({ error: { code: "APPLICATION_NOT_FOUND", message: "The application could not be found." } }, 404);
    if (message.includes("APPLICATION_NOT_REVIEWABLE")) return json({ error: { code: "APPLICATION_NOT_REVIEWABLE", message: "This application is no longer awaiting a review decision." } }, 409);
    if (message.includes("INVALID_REVIEW_DECISION")) return json({ error: { code: "INVALID_REVIEW_DECISION", message: "Check the decision and reason code." } }, 400);
    console.error("Reviewer decision failed", { code: error.code, message });
    return json({ error: { code: "REVIEW_DECISION_FAILED", message: "The decision could not be saved." } }, 503);
  }
  return json({ data });
});