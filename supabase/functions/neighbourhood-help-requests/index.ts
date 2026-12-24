import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !publishableKey || !serviceRoleKey) throw new Error("Supabase request API environment is not configured.");

const authClient = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, idempotency-key", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers: corsHeaders }); }
function text(value: unknown, max: number): string | null { if (typeof value !== "string") return null; const trimmed = value.trim(); return trimmed.length > 0 && trimmed.length <= max ? trimmed : null; }

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!["GET", "POST"].includes(request.method)) return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }, 405);
  const authorization = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to create a service request." } }, 401);
  const { data: authData, error: authError } = await authClient.auth.getUser(match[1].trim());
  if (authError || !authData.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired. Please sign in again." } }, 401);

  if (request.method === "GET") {
    const { data, error } = await admin.from("service_requests")
      .select("id,service_id,area_id,task_title,description,address_snapshot,preferred_window,scheduled_at,status,payment_state,customer_budget_minor,agreed_price_minor,agreed_currency,created_at,cancelled_at,services(name),areas(name)")
      .eq("customer_id", authData.user.id).order("created_at", { ascending: false }).limit(100);
    if (error) {
      console.error("Request list failed", { code: error.code, message: error.message });
      return json({ error: { code: "REQUEST_LIST_FAILED", message: "We could not load your requests." } }, 503);
    }
    const rows = (data ?? []).map((row: Record<string, any>) => ({
      id: row.id, service_id: row.service_id, service_name: row.services?.name ?? row.service_id,
      area_id: row.area_id, area: row.areas?.name ?? "", task_title: row.task_title,
      description: row.description, address_snapshot: row.address_snapshot,
      preferred_window: row.preferred_window, scheduled_at: row.scheduled_at,
      status: row.status, payment_state: row.payment_state ?? "not_required", customer_budget_minor: row.customer_budget_minor, agreed_price_minor: row.agreed_price_minor, agreed_currency: row.agreed_currency, created_at: row.created_at, cancelled_at: row.cancelled_at,
    }));

    // Customer/helper telephone contact is disclosed only after the helper has
    // accepted this exact request and remains assigned. Offers never expose phone.
    const requestIds = rows.map((row: Record<string, any>) => row.id);
    const contactByRequest = new Map<string, { helper_id: string; helper_name: string; helper_phone: string; helper_photo_url?: string | null }>();
    if (requestIds.length > 0) {
      const { data: assignments, error: assignmentError } = await admin.from("assignments")
        .select("request_id,helper_id,status,assigned_at")
        .in("request_id", requestIds)
        .in("status", ["assigned", "on_the_way", "in_progress", "awaiting_confirmation"])
        .order("assigned_at", { ascending: false });
      if (assignmentError) {
        console.error("Assigned helper contact lookup failed", { code: assignmentError.code });
      } else {
        const uniqueHelperIds = Array.from(new Set((assignments ?? []).map((item: Record<string, any>) => item.helper_id)));
        if (uniqueHelperIds.length > 0) {
          const [profileResult, userResult] = await Promise.all([
            admin.from("helper_profiles").select("user_id,public_name,verified_phone,approval_state,photo_check_state")
              .in("user_id", uniqueHelperIds).eq("verified_phone", true).eq("approval_state", "approved").eq("photo_check_state", "verified"),
            admin.from("users").select("id,phone_e164,phone_verified_at,status,deleted_at")
              .in("id", uniqueHelperIds).eq("status", "active").is("deleted_at", null).not("phone_verified_at", "is", null),
          ]);
          if (!profileResult.error && !userResult.error) {
            const profiles = new Map((profileResult.data ?? []).map((profile: Record<string, any>) => [profile.user_id, profile]));
            const users = new Map((userResult.data ?? []).map((user: Record<string, any>) => [user.id, user]));
            const { data: applications } = await admin.from("helper_applications")
              .select("id,user_id,submitted_at").in("user_id", uniqueHelperIds)
              .order("submitted_at", { ascending: false });
            const latestApplication = new Map<string, string>();
            for (const application of applications ?? []) {
              if (!latestApplication.has(application.user_id)) latestApplication.set(application.user_id, application.id);
            }
            const applicationIds = Array.from(new Set(latestApplication.values()));
            const photoByHelper = new Map<string, string>();
            if (applicationIds.length > 0) {
              const { data: photos } = await admin.from("verification_evidence")
                .select("application_id,object_key")
                .in("application_id", applicationIds)
                .eq("kind", "profile_photo")
                .eq("scan_state", "clean")
                .eq("review_state", "accepted")
                .is("deleted_at", null);
              for (const evidence of photos ?? []) {
                const helper = Array.from(latestApplication.entries()).find((entry) => entry[1] === evidence.application_id)?.[0];
                if (!helper || photoByHelper.has(helper)) continue;
                const { data: signedPhoto } = await admin.storage.from("helper-verification-evidence").createSignedUrl(evidence.object_key, 900);
                if (signedPhoto?.signedUrl) photoByHelper.set(helper, signedPhoto.signedUrl);
              }
            }
            for (const assignment of assignments ?? []) {
              const profile = profiles.get(assignment.helper_id);
              const user = users.get(assignment.helper_id);
              if (!profile || !user || typeof user.phone_e164 !== "string" || !/^\+[1-9][0-9]{7,14}$/.test(user.phone_e164)) continue;
              if (!contactByRequest.has(assignment.request_id)) contactByRequest.set(assignment.request_id, {
                helper_id: assignment.helper_id, helper_name: profile.public_name, helper_phone: user.phone_e164,
                helper_photo_url: photoByHelper.get(assignment.helper_id) ?? null,
              });
            }
          } else {
            console.error("Verified helper contact verification failed", { profileCode: profileResult.error?.code, userCode: userResult.error?.code });
          }
        }
      }
    }
    const enrichedRows = rows.map((row: Record<string, any>) => ({ ...row, ...(contactByRequest.get(row.id) ?? {}) }));
    return json({ data: enrichedRows });
  }

  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 16384) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The request details are too large." } }, 413);
    input = JSON.parse(raw) as Record<string, unknown>;
  } catch { return json({ error: { code: "INVALID_JSON", message: "The request body must be valid JSON." } }, 400); }

  if (input.action === "issue_completion_code") {
    const requestId = text(input.requestId, 64);
    if (!requestId || !/^[0-9a-f-]{36}$/i.test(requestId)) return json({ error: { code: "INVALID_REQUEST_ID", message: "The request ID is invalid." } }, 400);
    const random = new Uint32Array(1);
    crypto.getRandomValues(random);
    const code = String(random[0] % 1000000).padStart(6, "0");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
    const tokenHash = Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, "0")).join("");
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const { data, error } = await admin.rpc("store_customer_completion_token", {
      p_customer_id: authData.user.id, p_request_id: requestId, p_token_hash: tokenHash, p_expires_at: expiresAt,
    });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("REQUEST_NOT_FOUND")) return json({ error: { code: "REQUEST_NOT_FOUND", message: "That request was not found." } }, 404);
      if (message.includes("REQUEST_NOT_AWAITING_CONFIRMATION")) return json({ error: { code: "REQUEST_NOT_AWAITING_CONFIRMATION", message: "The helper must finish the job before you can generate its completion code." } }, 409);
      if (message.includes("COMPLETION_CODE_RATE_LIMIT")) return json({ error: { code: "COMPLETION_CODE_RATE_LIMIT", message: "Please wait 60 seconds before generating another code." } }, 429);
      console.error("Completion code issue failed", { code: error.code, message });
      return json({ error: { code: "COMPLETION_CODE_ISSUE_FAILED", message: "Could not generate a completion code." } }, 503);
    }
    return json({ data: { requestId, code, expiresAt } });
  }

  if (input.action === "cancel") {
    const requestId = text(input.requestId, 64);
    if (!requestId || !/^[0-9a-f-]{36}$/i.test(requestId)) return json({ error: { code: "INVALID_REQUEST_ID", message: "The request ID is invalid." } }, 400);
    const { data, error } = await admin.rpc("cancel_customer_service_request", {
      p_customer_id: authData.user.id, p_request_id: requestId,
    });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("REQUEST_NOT_FOUND")) return json({ error: { code: "REQUEST_NOT_FOUND", message: "That request was not found." } }, 404);
      if (message.includes("REQUEST_NOT_CANCELLABLE")) return json({ error: { code: "REQUEST_NOT_CANCELLABLE", message: "This request has progressed and can no longer be cancelled here." } }, 409);
      console.error("Request cancellation failed", { code: error.code, message });
      return json({ error: { code: "REQUEST_CANCEL_FAILED", message: "We could not cancel this request." } }, 503);
    }
    return json({ data });
  }

  const idempotencyKey = text(request.headers.get("Idempotency-Key"), 128);
  if (!idempotencyKey || idempotencyKey.length < 12) return json({ error: { code: "IDEMPOTENCY_KEY_REQUIRED", message: "A unique request key is required. Please retry." } }, 400);
  const serviceId = text(input.serviceId, 64); const area = text(input.area, 80); const address = text(input.address, 300); const preferredWindow = text(input.preferredWindow, 120); const description = typeof input.description === "string" ? input.description.trim() : "";
  const latitude = input.latitude;
  const longitude = input.longitude;
  const hasLatitude = latitude !== undefined && latitude !== null;
  const hasLongitude = longitude !== undefined && longitude !== null;
  const hasCoordinates = hasLatitude && hasLongitude;
  const customerBudgetMinor = input.customerBudgetMinor;
  if (customerBudgetMinor !== undefined && customerBudgetMinor !== null
      && (typeof customerBudgetMinor !== "number" || !Number.isSafeInteger(customerBudgetMinor)
        || customerBudgetMinor < 10000 || customerBudgetMinor > 100000000000)) {
    return json({ error: { code: "INVALID_CUSTOMER_BUDGET", message: "Enter a valid opening offer of at least ₦100, or leave it blank to request a quote." } }, 400);
  }
  if (!serviceId || !area || !address || address.length < 5 || !preferredWindow || description.length > 2000) return json({ error: { code: "INVALID_REQUEST_INPUT", message: "Check the service, neighbourhood, address and preferred time." } }, 400);
  if (hasLatitude !== hasLongitude) {
    return json({ error: { code: "INVALID_REQUEST_LOCATION", message: "Send both location coordinates, or leave both out to match by your saved service area." } }, 400);
  }
  if (hasCoordinates && (typeof latitude !== "number" || typeof longitude !== "number" || !Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180)) {
    return json({ error: { code: "INVALID_REQUEST_LOCATION", message: "The location coordinates are invalid. Refresh your location or submit using your saved service area." } }, 400);
  }
  let scheduledAt: string | null = null;
  if (input.scheduledAt !== undefined && input.scheduledAt !== null) {
    if (typeof input.scheduledAt !== "string" || Number.isNaN(Date.parse(input.scheduledAt)) || Date.parse(input.scheduledAt) <= Date.now()) return json({ error: { code: "INVALID_SCHEDULED_TIME", message: "Choose a scheduled time in the future." } }, 400);
    scheduledAt = new Date(input.scheduledAt).toISOString();
  }
  let { data: areaRow, error: areaLookupError } = await admin.from("areas").select("id,active").eq("name", area).maybeSingle();
  if (areaLookupError) return json({ error: { code: "LOCATION_LOOKUP_FAILED", message: "We could not resolve your current neighbourhood. Please refresh your location." } }, 503);
  if (!areaRow) {
    const { data: insertedArea, error: insertAreaError } = await admin.from("areas").insert({ name: area, active: true }).select("id,active").single();
    if (insertAreaError?.code === "23505") {
      const refetched = await admin.from("areas").select("id,active").eq("name", area).maybeSingle();
      areaRow = refetched.data;
      areaLookupError = refetched.error;
    } else {
      areaRow = insertedArea;
      areaLookupError = insertAreaError;
    }
  }
  if (areaLookupError || !areaRow?.active) return json({ error: { code: "LOCATION_NOT_SUPPORTED", message: "We could not use this neighbourhood yet. Refresh your location and try again." } }, 409);
  const { data, error } = await admin.rpc("create_customer_service_request", { p_customer_id: authData.user.id, p_service_id: serviceId, p_area_name: area, p_description: description, p_address: address, p_preferred_window: preferredWindow, p_scheduled_at: scheduledAt, p_idempotency_key: idempotencyKey, p_customer_budget_minor: customerBudgetMinor ?? null });
  if (error) {
    console.error("Request creation failed", { code: error.code, message: error.message }); const message = error.message ?? "";
    if (message.includes("IDEMPOTENCY_KEY_REUSED")) return json({ error: { code: "IDEMPOTENCY_KEY_REUSED", message: "This request key was already used with different details." } }, 409);
    if (message.includes("REQUEST_IN_PROGRESS")) return json({ error: { code: "REQUEST_IN_PROGRESS", message: "This request is already being processed. Please retry shortly." } }, 409);
    if (message.includes("INVALID_SERVICE_OR_AREA")) return json({ error: { code: "INVALID_SERVICE_OR_AREA", message: "Choose an available service and neighbourhood." } }, 400);
    if (message.includes("INVALID_SCHEDULED_TIME")) return json({ error: { code: "INVALID_SCHEDULED_TIME", message: "Choose a service time in the future." } }, 400);
    if (message.includes("ACTIVE_CUSTOMER_ACCOUNT_REQUIRED") || message.includes("CUSTOMER_ROLE_REQUIRED")) return json({ error: { code: "CUSTOMER_ACCOUNT_REQUIRED", message: "A verified customer account is required." } }, 403);
    return json({ error: { code: "REQUEST_CREATE_FAILED", message: "We could not save your request. Please try again." } }, 503);
  }
  if (!data || typeof data !== "object" || !("body" in data)) return json({ error: { code: "INVALID_BACKEND_RESPONSE", message: "The request could not be confirmed." } }, 503);
  const result = data as { body: unknown; status?: number; replay?: boolean };
  const createdBody = result.body as { data?: { id?: string } };
  const createdRequestId = createdBody?.data?.id;
  if (typeof createdRequestId === "string") {
    const requestUpdate: Record<string, unknown> = { customer_budget_minor: customerBudgetMinor ?? null };
    if (hasCoordinates) {
      requestUpdate.customer_latitude = latitude;
      requestUpdate.customer_longitude = longitude;
      requestUpdate.location_updated_at = new Date().toISOString();
    }
    const { error: locationSaveError } = await admin.from("service_requests")
      .update(requestUpdate)
      .eq("id", createdRequestId).eq("customer_id", authData.user.id);
    if (locationSaveError) {
      console.error("Customer request location could not be saved", { requestId: createdRequestId, code: locationSaveError.code, message: locationSaveError.message });
      return json({ error: { code: "REQUEST_LOCATION_SAVE_FAILED", message: "We saved the request but could not confirm its location. Refresh your requests or contact support before creating it again." } }, 503);
    }
    const { error: matchingError } = await admin.rpc("match_service_request_to_helpers", { p_request_id: createdRequestId });
    if (matchingError) console.error("Automatic request matching was not started", { requestId: createdRequestId, code: matchingError.code, message: matchingError.message });
  }
  if (typeof createdRequestId === "string") {
    const { data: paymentRow, error: paymentStateError } = await admin.from("service_requests").select("payment_state").eq("id", createdRequestId).maybeSingle();
    if (!paymentStateError && paymentRow && result.body && typeof result.body === "object" && "data" in result.body) {
      const responseBody = result.body as { data?: Record<string, unknown> };
      if (responseBody.data) {
        responseBody.data.payment_state = paymentRow.payment_state;
        responseBody.data.customer_budget_minor = customerBudgetMinor ?? null;
        responseBody.data.agreed_price_minor = null;
        responseBody.data.agreed_currency = "NGN";
      }
    }
  }
  return json(result.body, result.status === 201 ? 201 : 200);
});
