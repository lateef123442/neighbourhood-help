import { createClient } from "npm:@supabase/supabase-js@2";
const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anon || !service) throw new Error("Privacy API is not configured.");
const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "GET" && request.method !== "POST") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }, 405);
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to manage your privacy requests." } }, 401);
  const { data: authData, error: authError } = await auth.auth.getUser(bearer[1].trim());
  if (authError || !authData.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
  const userId = authData.user.id;

  if (request.method === "GET") {
    const { data, error } = await db.from("privacy_requests")
      .select("id,request_type,status,reason,requested_at,updated_at,completed_at,result_reference")
      .eq("user_id", userId).order("requested_at", { ascending: false }).limit(100);
    if (error) {
      console.error("Privacy request lookup failed", { code: error.code, message: error.message });
      return json({ error: { code: "PRIVACY_REQUESTS_UNAVAILABLE", message: "Your privacy requests could not be loaded." } }, 503);
    }
    return json({ data: data ?? [] });
  }

  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 4096) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The privacy request is too large." } }, 413);
    input = JSON.parse(raw) as Record<string, unknown>;
  } catch { return json({ error: { code: "INVALID_JSON", message: "The request body must be valid JSON." } }, 400); }

  if (input.action === "request_export" || input.action === "request_deletion") {
    const requestType = input.action === "request_export" ? "data_export" : "account_deletion";
    const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 500) : null;
    const { data, error } = await db.rpc("create_customer_privacy_request", {
      p_user_id: userId, p_request_type: requestType, p_reason: reason,
    });
    if (error) {
      if (error.message?.includes("ACTIVE_VERIFIED_ACCOUNT_REQUIRED")) return json({ error: { code: "VERIFIED_ACCOUNT_REQUIRED", message: "Verify your email before submitting a privacy request." } }, 403);
      console.error("Privacy request creation failed", { code: error.code, message: error.message });
      return json({ error: { code: "PRIVACY_REQUEST_CREATE_FAILED", message: "Your privacy request could not be submitted." } }, 503);
    }

    if (requestType === "account_deletion") {
      return json({ data: { ...data, message: "Your deletion request has been recorded. Account deletion is reviewed before execution so financial, support and safety records are handled according to retention requirements." } }, 201);
    }

    // A data export is generated on demand and returned only to the authenticated account owner.
    const [user, requests, reviews, routines, cases, preferences, notifications, applications, profile] = await Promise.all([
      db.from("users").select("id,email,phone_e164,status,email_verified_at,phone_verified_at,created_at,updated_at").eq("id", userId).maybeSingle(),
      db.from("service_requests").select("id,service_id,area_id,task_title,description,address_snapshot,preferred_window,scheduled_at,status,created_at,updated_at,cancelled_at").eq("customer_id", userId).limit(1000),
      db.from("reviews").select("id,request_id,helper_id,rating,comment,moderation_state,created_at").eq("customer_id", userId).limit(1000),
      db.from("routine_schedules").select("id,service_id,area_id,title,address_snapshot,frequency_rule,timezone,next_run_at,status,created_at,updated_at").eq("customer_id", userId).limit(1000),
      db.from("support_cases").select("id,request_id,category,priority,status,created_at,updated_at").eq("customer_id", userId).limit(1000),
      db.from("notification_preferences").select("request_updates,routine_reminders,community_news,updated_at").eq("user_id", userId).maybeSingle(),
      db.from("notifications").select("id,kind,payload_reference,read_at,created_at").eq("user_id", userId).limit(1000),
      db.from("helper_applications").select("id,status,full_name,phone_e164,availability_preference,consent_version,verification_consent_at,submitted_at,reviewed_at,decision_reason_code,created_at,updated_at").eq("user_id", userId).limit(100),
      db.from("helper_profiles").select("user_id,public_name,specialty,availability_state,approval_state,photo_check_state,verified_phone,rating_average,rating_count,completed_jobs,created_at,updated_at").eq("user_id", userId).maybeSingle(),
    ]);
    const failures = [user.error, requests.error, reviews.error, routines.error, cases.error, preferences.error, notifications.error, applications.error, profile.error].filter(Boolean);
    if (failures.length || !user.data) {
      console.error("Privacy export failed", failures.map((e) => ({ code: e?.code, message: e?.message })));
      return json({ error: { code: "DATA_EXPORT_FAILED", message: "Your data export could not be generated. The request remains recorded for retry." } }, 503);
    }
    const caseIds = (cases.data ?? []).map((item: { id: string }) => item.id);
    const applicationIds = (applications.data ?? []).map((item: { id: string }) => item.id);
    const [messages, evidence] = await Promise.all([
      caseIds.length ? db.from("support_messages").select("id,case_id,author_id,body,created_at").in("case_id", caseIds).limit(5000) : Promise.resolve({ data: [], error: null }),
      applicationIds.length ? db.from("verification_evidence").select("id,application_id,kind,mime_type,byte_size,scan_state,review_state,created_at,expires_at,deleted_at").in("application_id", applicationIds).limit(1000) : Promise.resolve({ data: [], error: null }),
    ]);
    if (messages.error || evidence.error) {
      console.error("Privacy export detail failed", { messages: messages.error?.code, evidence: evidence.error?.code });
      return json({ error: { code: "DATA_EXPORT_FAILED", message: "Some account data could not be included. Please retry." } }, 503);
    }

    const exportData = {
      export_format: "neighbourhood-help-account-export-v1",
      generated_at: new Date().toISOString(),
      account: user.data,
      customer_requests: requests.data ?? [],
      reviews: reviews.data ?? [],
      recurring_routines: routines.data ?? [],
      support_cases: cases.data ?? [],
      support_messages: messages.data ?? [],
      notification_preferences: preferences.data,
      notifications: notifications.data ?? [],
      helper_applications: applications.data ?? [],
      helper_profile: profile.data,
      verification_evidence_metadata: evidence.data ?? [],
      exclusions: ["Passwords and authentication secrets are never exported.", "Private identity document files and Storage object paths are not included; only safe evidence metadata is exported.", "Payment provider tokens and sensitive payment instrument details are not included."],
    };

    await db.from("privacy_requests").update({
      status: "completed",
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      result_reference: "returned_once_in_authenticated_response",
    }).eq("id", data.id).eq("user_id", userId);

    await db.from("audit_events").insert({
      actor_id: userId, action: "privacy.data_export_generated",
      resource_type: "privacy_request", resource_id: data.id, reason_code: "authenticated_customer_export",
    });
    return json({ data: { request: { ...data, status: "completed" }, export: exportData } });
  }

  if (input.action === "cancel_request") {
    if (!uuid(input.requestId)) return json({ error: { code: "INVALID_PRIVACY_REQUEST_ID", message: "The privacy request ID is invalid." } }, 400);
    const { data, error } = await db.rpc("cancel_customer_privacy_request", { p_user_id: userId, p_request_id: input.requestId });
    if (error) {
      if (error.message?.includes("PRIVACY_REQUEST_NOT_FOUND")) return json({ error: { code: "PRIVACY_REQUEST_NOT_FOUND", message: "The request could not be found." } }, 404);
      if (error.message?.includes("PRIVACY_REQUEST_NOT_CANCELLABLE")) return json({ error: { code: "PRIVACY_REQUEST_NOT_CANCELLABLE", message: "This request is already being processed or completed." } }, 409);
      console.error("Privacy request cancellation failed", { code: error.code, message: error.message });
      return json({ error: { code: "PRIVACY_REQUEST_CANCEL_FAILED", message: "The privacy request could not be cancelled." } }, 503);
    }
    return json({ data });
  }

  return json({ error: { code: "INVALID_ACTION", message: "Use request_export, request_deletion or cancel_request." } }, 400);
});