import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !publishableKey || !serviceRoleKey) throw new Error("NIN verification API environment is not configured.");

const authClient = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
const partnerId = Deno.env.get("SMILE_ID_PARTNER_ID")?.trim() ?? "";
const apiKey = Deno.env.get("SMILE_ID_API_KEY")?.trim() ?? "";
const environment = (Deno.env.get("SMILE_ID_ENV") ?? "sandbox").trim().toLowerCase();
const useSandbox = environment !== "production";
const smileBaseUrl = useSandbox ? "https://api.sandbox.smileidentity.com" : "https://api.smileidentity.com";
const callbackUrl = `${supabaseUrl}/functions/v1/neighbourhood-help-nin-verification/webhook`;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers: corsHeaders }); }
function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function clean(value: unknown, max = 160): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > 0 && text.length <= max ? text : null;
}
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function isValidSmileWebhookSignature(timestamp: string, signature: string): Promise<boolean> {
  if (!partnerId || !apiKey || !timestamp || !signature) return false;
  const parsed = /^\d+$/.test(timestamp) ? Number(timestamp) * (timestamp.length <= 10 ? 1000 : 1) : Date.parse(timestamp);
  if (!Number.isFinite(parsed) || Math.abs(Date.now() - parsed) > 5 * 60 * 1000) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(apiKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}${partnerId}sid_request`));
  const expected = btoa(String.fromCharCode(...new Uint8Array(bytes)));
  return constantTimeEqual(expected, signature.trim());
}
async function parseBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const raw = await request.text();
    if (raw.length > 8192) return null;
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
}

Deno.serve(async (request: Request) => {
  const url = new URL(request.url);
  const isWebhook = url.pathname.endsWith("/webhook");
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  if (isWebhook) {
    if (request.method !== "POST") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use POST." } }, 405);
    const timestamp = request.headers.get("Response-Timestamp") ?? request.headers.get("response-timestamp") ?? "";
    const signature = request.headers.get("Response-Signature") ?? request.headers.get("response-signature") ?? "";
    if (!await isValidSmileWebhookSignature(timestamp, signature)) {
      return json({ error: { code: "INVALID_PROVIDER_SIGNATURE", message: "The verification callback signature is invalid or expired." } }, 401);
    }
    let payload: Record<string, unknown>;
    try {
      const raw = await request.text();
      if (raw.length > 65536) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The provider callback is too large." } }, 413);
      payload = JSON.parse(raw) as Record<string, unknown>;
    } catch { return json({ error: { code: "INVALID_PROVIDER_PAYLOAD", message: "The provider callback was not valid JSON." } }, 400); }

    const nested = (payload.data && typeof payload.data === "object" ? payload.data : {}) as Record<string, unknown>;
    const partnerParams = (payload.partner_params ?? payload.partnerParams ?? nested.partner_params ?? nested.partnerParams ?? {}) as Record<string, unknown>;
    const attemptId = partnerParams.verification_attempt_id;
    const jobId = clean(payload.job_id ?? payload.jobId ?? nested.job_id ?? nested.jobId, 128);
    const result = clean(payload.status ?? nested.status, 32)?.toLowerCase() ?? "";
    if (!isUuid(attemptId) || !jobId || !["clear", "block", "attention", "error"].includes(result)) {
      return json({ error: { code: "INVALID_PROVIDER_RESULT", message: "The provider callback is missing a recognised job result." } }, 400);
    }
    const status = result === "clear" ? "verified" : result === "block" ? "rejected" : result === "attention" ? "under_review" : "error";
    const resultCode = clean(payload.result_code ?? payload.resultCode ?? nested.result_code ?? nested.resultCode, 64);
    const { data: attempt, error: attemptError } = await admin.from("helper_nin_verifications")
      .select("id,application_id,user_id,provider_job_id,status")
      .eq("id", attemptId).maybeSingle();
    if (attemptError) {
      console.error("NIN verification attempt lookup failed", { code: attemptError.code });
      return json({ error: { code: "ATTEMPT_LOOKUP_FAILED", message: "The verification attempt could not be found." } }, 503);
    }
    if (!attempt) return json({ error: { code: "ATTEMPT_NOT_FOUND", message: "The verification attempt does not exist." } }, 404);
    if (attempt.provider_job_id && attempt.provider_job_id !== jobId) return json({ error: { code: "JOB_MISMATCH", message: "The callback does not match the recorded verification job." } }, 409);
    if (["verified", "rejected"].includes(attempt.status)) return json({ data: { accepted: true, duplicate: true } });

    const { error: updateError } = await admin.from("helper_nin_verifications").update({
      provider_job_id: jobId,
      provider_user_id: clean(payload.user_id ?? payload.userId ?? nested.user_id ?? nested.userId, 128),
      status,
      result_code: resultCode,
      completed_at: status === "verified" || status === "rejected" || status === "under_review" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    }).eq("id", attemptId);
    if (updateError) {
      console.error("NIN verification callback could not be saved", { code: updateError.code });
      return json({ error: { code: "CALLBACK_SAVE_FAILED", message: "The verification result could not be saved." } }, 503);
    }
    return json({ data: { accepted: true } });
  }

  if (!["GET", "POST"].includes(request.method)) return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }, 405);
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to continue." } }, 401);
  const { data: authData, error: authError } = await authClient.auth.getUser(bearer[1].trim());
  if (authError || !authData.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
  const userId = authData.user.id;

  if (request.method === "GET") {
    const applicationId = url.searchParams.get("applicationId");
    if (!isUuid(applicationId)) return json({ error: { code: "INVALID_APPLICATION_ID", message: "A valid application reference is required." } }, 400);
    const { data: attempt, error } = await admin.from("helper_nin_verifications").select("status,created_at,completed_at")
      .eq("application_id", applicationId).eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) return json({ error: { code: "STATUS_LOOKUP_FAILED", message: "Verification status is temporarily unavailable." } }, 503);
    return json({ data: attempt ?? { status: "not_started" } });
  }

  const input = await parseBody(request);
  if (!input) return json({ error: { code: "INVALID_JSON", message: "The request body must be valid JSON." } }, 400);
  const action = clean(input.action, 24);
  const applicationId = input.applicationId;
  if (!isUuid(applicationId)) return json({ error: { code: "INVALID_APPLICATION_ID", message: "A valid helper application reference is required." } }, 400);
  const { data: application, error: applicationError } = await admin.from("helper_applications")
    .select("id,status,consent_version,verification_consent_at")
    .eq("id", applicationId).eq("user_id", userId).maybeSingle();
  if (applicationError) return json({ error: { code: "APPLICATION_LOOKUP_FAILED", message: "Your helper application could not be checked." } }, 503);
  if (!application) return json({ error: { code: "APPLICATION_NOT_FOUND", message: "Your helper application could not be found." } }, 404);
  if (!["submitted", "under_review", "more_information_required", "appeal_requested"].includes(application.status)) {
    return json({ error: { code: "APPLICATION_NOT_READY", message: "Submit your helper application before starting NIN verification." } }, 409);
  }

  if (action === "abandoned") {
    const attemptId = input.attemptId;
    if (!isUuid(attemptId)) return json({ error: { code: "INVALID_ATTEMPT_ID", message: "The verification attempt reference is invalid." } }, 400);
    const { data: attempt, error: attemptError } = await admin.from("helper_nin_verifications").select("id,status")
      .eq("id", attemptId).eq("application_id", application.id).eq("user_id", userId).maybeSingle();
    if (attemptError || !attempt) return json({ error: { code: "ATTEMPT_NOT_FOUND", message: "The verification attempt could not be found." } }, 404);
    if (attempt.status === "created") {
      const { error } = await admin.from("helper_nin_verifications").update({ status: "error", result_code: "CLIENT_FLOW_ABANDONED", updated_at: new Date().toISOString() })
        .eq("id", attemptId).eq("status", "created");
      if (error) return json({ error: { code: "ATTEMPT_CLOSE_FAILED", message: "The unfinished attempt could not be closed. Please refresh your status." } }, 503);
      return json({ data: { status: "error" } });
    }
    return json({ data: { status: attempt.status } });
  }

  if (action === "submitted") {
    const attemptId = input.attemptId;
    const jobId = clean(input.jobId, 128);
    const smileUserId = clean(input.smileUserId, 128);
    if (!isUuid(attemptId) || !jobId || !smileUserId) return json({ error: { code: "INVALID_SUBMISSION", message: "The provider submission reference is incomplete." } }, 400);
    const { data: attempt, error: attemptError } = await admin.from("helper_nin_verifications").select("id,status,provider_job_id")
      .eq("id", attemptId).eq("application_id", application.id).eq("user_id", userId).maybeSingle();
    if (attemptError || !attempt) return json({ error: { code: "ATTEMPT_NOT_FOUND", message: "The verification attempt could not be found." } }, 404);
    if (attempt.provider_job_id && attempt.provider_job_id !== jobId) return json({ error: { code: "JOB_MISMATCH", message: "The provider job does not match this attempt." } }, 409);
    if (attempt.status === "created") {
      const { error } = await admin.from("helper_nin_verifications").update({ status: "submitted", provider_job_id: jobId, provider_user_id: smileUserId, updated_at: new Date().toISOString() })
        .eq("id", attemptId).eq("status", "created");
      if (error) return json({ error: { code: "SUBMISSION_SAVE_FAILED", message: "Your submission was sent, but its reference could not be saved." } }, 503);
    }
    return json({ data: { status: attempt.status === "created" ? "submitted" : attempt.status } });
  }

  if (action !== "start") return json({ error: { code: "INVALID_ACTION", message: "Use start or submitted." } }, 400);
  if (!partnerId || !apiKey || !/^[1-9]\d*$/.test(partnerId) || !["sandbox", "production"].includes(environment)) {
    return json({ error: { code: "NIN_PROVIDER_NOT_CONFIGURED", message: "Secure NIN verification is not activated yet. The provider account and server credentials must be configured first." } }, 503);
  }
  if (!application.consent_version || !application.verification_consent_at) {
    return json({ error: { code: "VERIFICATION_CONSENT_REQUIRED", message: "Record your consent before starting NIN verification." } }, 409);
  }
  const { data: latestAttempt, error: latestAttemptError } = await admin.from("helper_nin_verifications")
    .select("id,status,created_at").eq("application_id", application.id).eq("user_id", userId)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (latestAttemptError) return json({ error: { code: "VERIFICATION_STATUS_LOOKUP_FAILED", message: "We could not check your previous verification attempt." } }, 503);
  if (latestAttempt?.status === "verified") return json({ error: { code: "NIN_ALREADY_VERIFIED", message: "Your NIN and selfie have already been verified for this application." } }, 409);
  if (latestAttempt?.status === "created") {
    const ageMs = Date.now() - Date.parse(latestAttempt.created_at);
    if (Number.isFinite(ageMs) && ageMs > 20 * 60 * 1000) {
      await admin.from("helper_nin_verifications").update({ status: "error", result_code: "SESSION_EXPIRED", updated_at: new Date().toISOString() }).eq("id", latestAttempt.id).eq("status", "created");
    } else {
      return json({ error: { code: "NIN_VERIFICATION_IN_PROGRESS", message: "A NIN and selfie check is already in progress. Refresh your application status before trying again." } }, 409);
    }
  }
  if (latestAttempt?.status === "submitted") return json({ error: { code: "NIN_VERIFICATION_IN_PROGRESS", message: "Smile ID has received your verification. Refresh your application status while we wait for its final result." } }, 409);
  if (latestAttempt?.status === "under_review") return json({ error: { code: "NIN_VERIFICATION_REVIEW_PENDING", message: "The identity provider has requested additional review. Please wait for support to contact you before retrying." } }, 409);

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count: attemptsToday, error: countError } = await admin.from("helper_nin_verifications")
    .select("id", { count: "exact", head: true }).eq("application_id", application.id).gte("created_at", since);
  if (countError) return json({ error: { code: "ATTEMPT_LIMIT_CHECK_FAILED", message: "We could not check your verification attempts." } }, 503);
  if ((attemptsToday ?? 0) >= 5) return json({ error: { code: "ATTEMPT_LIMIT_REACHED", message: "You have reached today's verification retry limit. Contact support if you need help." } }, 429);

  const { data: attempt, error: insertError } = await admin.from("helper_nin_verifications").insert({
    application_id: application.id, user_id: userId, status: "created",
    consent_version: application.consent_version, consented_at: application.verification_consent_at,
  }).select("id").single();
  if (insertError || !attempt) {
    if (insertError?.code === "23505") return json({ error: { code: "NIN_VERIFICATION_IN_PROGRESS", message: "A NIN verification attempt is already active. Refresh your application status." } }, 409);
    console.error("Could not create NIN verification attempt", { code: insertError?.code });
    return json({ error: { code: "ATTEMPT_CREATE_FAILED", message: "A secure verification attempt could not be created." } }, 503);
  }

  const form = new FormData();
  form.set("product", "biometric_kyc");
  form.set("partner_params", JSON.stringify({ helper_application_id: application.id, verification_attempt_id: attempt.id }));
  let tokenResponse: Response;
  try {
    tokenResponse = await fetch(`${smileBaseUrl}/v3/token`, { method: "POST", headers: { "SmileID-Partner-ID": partnerId, "SmileID-API-Key": apiKey }, body: form });
  } catch {
    await admin.from("helper_nin_verifications").update({ status: "error", updated_at: new Date().toISOString() }).eq("id", attempt.id);
    return json({ error: { code: "PROVIDER_UNAVAILABLE", message: "The identity verification provider could not be reached. Please try again." } }, 503);
  }
  const tokenPayload = await tokenResponse.json().catch(() => ({})) as Record<string, unknown>;
  const token = clean(tokenPayload.token, 8192);
  if (!tokenResponse.ok || !token) {
    await admin.from("helper_nin_verifications").update({ status: "error", result_code: `TOKEN_HTTP_${tokenResponse.status}`, updated_at: new Date().toISOString() }).eq("id", attempt.id);
    console.error("Smile ID V3 token request rejected", { status: tokenResponse.status });
    return json({ error: { code: "PROVIDER_TOKEN_FAILED", message: "The identity provider did not issue a verification session. Check account activation and try again." } }, 503);
  }
  return json({ data: { attemptId: attempt.id, token, partnerId, callbackUrl, useSandbox } }, 201);
});
