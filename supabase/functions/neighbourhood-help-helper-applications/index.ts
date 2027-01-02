import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !publishableKey || !serviceRoleKey) throw new Error("Helper application API environment is not configured.");

const authClient = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders });
}
function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result.length > 0 && result.length <= max ? result : null;
}
function isStringArray(value: unknown, min: number, max: number, itemMax: number): value is string[] {
  return Array.isArray(value) && value.length >= min && value.length <= max &&
    value.every((item) => typeof item === "string" && item.trim().length > 0 && item.trim().length <= itemMax) &&
    new Set(value.map((item) => item.trim().toLowerCase())).size === value.length;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!["GET", "POST", "PATCH"].includes(request.method)) return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET, POST or PATCH." } }, 405);

  const authorization = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to access your helper application." } }, 401);
  const { data: authData, error: authError } = await authClient.auth.getUser(match[1].trim());
  if (authError || !authData.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired. Please sign in again." } }, 401);
  const userId = authData.user.id;

  if (request.method === "GET") {
    const { data: application, error } = await admin.from("helper_applications")
      .select("id,status,full_name,phone_e164,availability_preference,consent_version,submitted_at,reviewed_at,decision_reason_code,reviewer_note,created_at")
      .eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) {
      console.error("Helper application lookup failed", { code: error.code, message: error.message });
      return json({ error: { code: "APPLICATION_LOOKUP_FAILED", message: "We could not load your helper application." } }, 503);
    }
    if (!application) return json({ data: null });
    const [serviceResult, areaResult, evidenceResult, identityResult, helperProfileResult] = await Promise.all([
      admin.from("helper_application_services").select("service_id").eq("application_id", application.id),
      admin.from("helper_application_areas").select("area_id,areas(name)").eq("application_id", application.id),
      admin.from("verification_evidence").select("id", { count: "exact", head: true }).eq("application_id", application.id).is("deleted_at", null),
      admin.rpc("get_my_helper_identity_summary", { p_user_id: userId, p_application_id: application.id }),
      admin.from("helper_profiles").select("specialty").eq("user_id", userId).maybeSingle(),
    ]);
    if (serviceResult.error || areaResult.error || evidenceResult.error || identityResult.error || helperProfileResult.error) {
      console.error("Helper application detail lookup failed", {
        services: serviceResult.error?.code, areas: areaResult.error?.code, evidence: evidenceResult.error?.code, identity: identityResult.error?.code, specialty: helperProfileResult.error?.code,
      });
      return json({ error: { code: "APPLICATION_LOOKUP_FAILED", message: "We could not load all application details." } }, 503);
    }
    return json({ data: {
      ...application,
      specialty: helperProfileResult.data?.specialty ?? "Home and errands helper",
      services: (serviceResult.data ?? []).map((row: { service_id: string }) => row.service_id),
      areas: (areaResult.data ?? []).map((row: { area_id: string; areas: { name: string } | null }) => row.areas?.name).filter(Boolean),
      evidence_count: evidenceResult.count ?? 0,
      evidence_upload_enabled: false,
      whatsapp_e164: identityResult.data?.whatsapp_e164 ?? null,
      nin_last4: identityResult.data?.nin_last4 ?? null,
      manual_nin_status: identityResult.data?.manual_nin_status ?? "not_submitted",
      phone_verified_at: identityResult.data?.phone_verified_at ?? null,
      nin_last_viewed_at: identityResult.data?.nin_last_viewed_at ?? null,
      review_due_at: identityResult.data?.review_due_at ?? application.review_due_at ?? null,
    } });
  }

  if (request.method === "PATCH") {
    let input: Record<string, unknown>;
    try {
      const raw = await request.text();
      if (raw.length > 8192) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The profile details are too large." } }, 413);
      input = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return json({ error: { code: "INVALID_JSON", message: "The profile update must be valid JSON." } }, 400);
    }
    const fullName = cleanText(input.fullName, 100);
    const specialty = cleanText(input.specialty, 120);
    if (input.action !== "update_profile" || !fullName || fullName.length < 2 || !specialty || specialty.length < 2 ||
        !isStringArray(input.services, 1, 20, 64) || !isStringArray(input.areas, 1, 30, 80)) {
      return json({ error: { code: "INVALID_PROFILE_INPUT", message: "Add a valid name, work description, at least one service and at least one work area." } }, 400);
    }
    const { data, error } = await admin.rpc("update_approved_helper_profile", {
      p_user_id: userId,
      p_full_name: fullName,
      p_specialty: specialty,
      p_service_ids: (input.services as string[]).map((value) => value.trim()),
      p_area_names: (input.areas as string[]).map((value) => value.trim()),
    });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("HELPER_NOT_APPROVED")) return json({ error: { code: "HELPER_NOT_APPROVED", message: "Only an already-approved helper can edit this live work profile." } }, 403);
      if (message.includes("ACTIVE_VERIFIED_ACCOUNT_REQUIRED")) return json({ error: { code: "ACCOUNT_NOT_READY", message: "Your account must be active and email-verified to update this profile." } }, 403);
      if (message.includes("INVALID_SERVICES")) return json({ error: { code: "INVALID_SERVICES", message: "One or more selected services are no longer available." } }, 400);
      if (message.includes("INVALID_AREAS")) return json({ error: { code: "INVALID_AREAS", message: "One or more selected work areas are no longer available." } }, 400);
      if (message.includes("APPROVED_APPLICATION_NOT_FOUND")) return json({ error: { code: "APPLICATION_NOT_FOUND", message: "Your approved helper profile could not be found." } }, 404);
      console.error("Approved helper profile update failed", { code: error.code, message });
      return json({ error: { code: "PROFILE_UPDATE_FAILED", message: "We could not save your work profile. Please try again." } }, 503);
    }
    return json({ data }, 200);
  }

  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 16384) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The application details are too large." } }, 413);
    input = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return json({ error: { code: "INVALID_JSON", message: "The application body must be valid JSON." } }, 400);
  }
  const fullName = cleanText(input.fullName, 100);
  const phone = cleanText(input.phone, 20);
  const whatsapp = cleanText(input.whatsapp, 20);
  const consentVersion = cleanText(input.consentVersion, 40);
  if (!fullName || fullName.length < 2 || !phone || !/^\+[1-9]\d{7,14}$/.test(phone) ||
      !whatsapp || !/^\+[1-9]\d{7,14}$/.test(whatsapp) ||
      !consentVersion || input.verificationConsent !== true ||
      typeof input.available !== "boolean" ||
      !isStringArray(input.services, 1, 20, 64) ||
      !isStringArray(input.areas, 1, 30, 80)) {
    return json({ error: { code: "INVALID_APPLICATION_INPUT", message: "Check your name, phone, WhatsApp number, selected services and work areas." } }, 400);
  }

  // Match the same authorization rule as the submit RPC before writing any
  // catalogue rows. This keeps unqualified authenticated callers from adding
  // locations to the shared area catalogue.
  const { data: customerRole, error: customerRoleError } = await admin.from("user_roles")
    .select("role").eq("user_id", userId).eq("role", "customer").maybeSingle();
  if (customerRoleError) {
    console.error("Helper applicant role lookup failed", { code: customerRoleError.code });
    return json({ error: { code: "ROLE_LOOKUP_FAILED", message: "We could not verify this account. Please try again." } }, 503);
  }
  if (!customerRole) {
    return json({ error: { code: "CUSTOMER_ROLE_REQUIRED", message: "Create or sign in to a customer account before submitting a helper application." } }, 403);
  }

  // A helper can now add a location found by the app's geocoder. Keep the
  // shared area catalogue authoritative: existing inactive areas stay blocked,
  // while new, validated neighbourhood labels are added once by the server.
  const requestedAreaNames = (input.areas as string[]).map((value) => value.trim());
  const { data: areaCatalogue, error: areaCatalogueError } = await admin
    .from("areas").select("name,active").limit(1000);
  if (areaCatalogueError) {
    console.error("Area catalogue lookup failed", { code: areaCatalogueError.code });
    return json({ error: { code: "AREA_LOOKUP_FAILED", message: "We could not verify the selected work locations. Please try again." } }, 503);
  }
  const areaByNormalizedName = new Map<string, { name: string; active: boolean }>();
  for (const row of areaCatalogue ?? []) {
    areaByNormalizedName.set(row.name.trim().toLowerCase(), row);
  }
  const inactiveArea = requestedAreaNames.find((name) => areaByNormalizedName.get(name.toLowerCase())?.active === false);
  if (inactiveArea) {
    return json({ error: { code: "INVALID_AREAS", message: "One of the selected areas is no longer available. Remove it and choose another location." } }, 400);
  }
  const newAreaNames = requestedAreaNames.filter((name) => !areaByNormalizedName.has(name.toLowerCase()));
  if (newAreaNames.length) {
    const { error: insertAreaError } = await admin.from("areas")
      .insert(newAreaNames.map((name) => ({ name, active: true })));
    if (insertAreaError && insertAreaError.code !== "23505") {
      console.error("Searched work locations could not be saved", { code: insertAreaError.code });
      return json({ error: { code: "AREA_SAVE_FAILED", message: "We could not save the searched work locations. Please try again." } }, 503);
    }
    // A concurrent submission may have inserted the same name. Confirm every
    // requested location is now present and active before invoking the RPC.
    const { data: refreshedAreas, error: refreshedAreaError } = await admin
      .from("areas").select("name,active").limit(1000);
    if (refreshedAreaError) {
      return json({ error: { code: "AREA_LOOKUP_FAILED", message: "We could not confirm the selected work locations. Please try again." } }, 503);
    }
    const savedNames = new Map<string, boolean>();
    for (const row of refreshedAreas ?? []) {
      savedNames.set(row.name.trim().toLowerCase(), row.active);
    }
    if (requestedAreaNames.some((name) => savedNames.get(name.toLowerCase()) !== true)) {
      return json({ error: { code: "AREA_SAVE_FAILED", message: "One or more searched locations could not be saved. Please try another name." } }, 503);
    }
  }

  const serviceIds = (input.services as string[]).map((value) => value.trim());
  const areaNames = (input.areas as string[]).map((value) => value.trim());
  const { data: existing, error: existingError } = await admin.from("helper_applications")
    .select("id,status,full_name,phone_e164,availability_preference,submitted_at")
    .eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (existingError) {
    console.error("Existing helper application lookup failed", { code: existingError.code });
    return json({ error: { code: "APPLICATION_LOOKUP_FAILED", message: "We could not check your existing helper application." } }, 503);
  }

  let application = existing as Record<string, unknown> | null;
  if (existing && ["submitted", "under_review", "appeal_requested"].includes(existing.status)) {
    const [existingServices, existingAreas] = await Promise.all([
      admin.from("helper_application_services").select("service_id").eq("application_id", existing.id),
      admin.from("helper_application_areas").select("area_id,areas(name)").eq("application_id", existing.id),
    ]);
    if (existingServices.error || existingAreas.error) {
      return json({ error: { code: "APPLICATION_LOOKUP_FAILED", message: "We could not compare your existing application." } }, 503);
    }
    const oldServices = (existingServices.data ?? []).map((row: {service_id:string}) => row.service_id).sort();
    const newServices = [...serviceIds].sort();
    const oldAreas = (existingAreas.data ?? []).map((row: {areas:{name:string}|null}) => row.areas?.name ?? "").sort();
    const newAreas = [...areaNames].sort();
    const unchanged = existing.full_name.trim() === fullName &&
      existing.phone_e164 === phone &&
      existing.availability_preference === input.available &&
      oldServices.join("|") === newServices.join("|") &&
      oldAreas.join("|") === newAreas.join("|");
    if (!unchanged) {
      return json({ error: { code: "APPLICATION_ALREADY_UNDER_REVIEW", message: "Your application is already with the review team. Request an update before changing these details." } }, 409);
    }
  } else {
    const { data, error } = await admin.rpc("submit_helper_application", {
      p_user_id: userId,
      p_full_name: fullName,
      p_phone_e164: phone,
      p_service_ids: serviceIds,
      p_area_names: areaNames,
      p_available: input.available,
      p_consent_version: consentVersion,
    });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("ACTIVE_VERIFIED_ACCOUNT_REQUIRED")) return json({ error: { code: "VERIFIED_ACCOUNT_REQUIRED", message: "Verify your email and sign in before submitting a helper application." } }, 403);
      if (message.includes("CUSTOMER_ROLE_REQUIRED")) return json({ error: { code: "CUSTOMER_ROLE_REQUIRED", message: "A customer account is required before applying to become a helper." } }, 403);
      if (message.includes("HELPER_ALREADY_APPROVED")) return json({ error: { code: "HELPER_ALREADY_APPROVED", message: "This account is already approved as a helper." } }, 409);
      if (message.includes("APPLICATION_ALREADY_UNDER_REVIEW")) return json({ error: { code: "APPLICATION_ALREADY_UNDER_REVIEW", message: "Your helper application is already awaiting review." } }, 409);
      if (message.includes("INVALID_SERVICES")) return json({ error: { code: "INVALID_SERVICES", message: "One or more selected services are unavailable." } }, 400);
      if (message.includes("INVALID_AREAS")) return json({ error: { code: "INVALID_AREAS", message: "One or more selected areas are unavailable." } }, 400);
      if (message.includes("INVALID_HELPER_APPLICATION_INPUT")) return json({ error: { code: "INVALID_APPLICATION_INPUT", message: "Check your application details and try again." } }, 400);
      console.error("Helper application submission failed", { code: error.code, message });
      return json({ error: { code: "APPLICATION_SUBMISSION_FAILED", message: "We could not submit your application. Please try again." } }, 503);
    }
    application = data as Record<string, unknown>;
  }

  if (!application?.id || typeof application.id !== "string") {
    return json({ error: { code: "APPLICATION_SUBMISSION_FAILED", message: "The server did not return your application reference." } }, 503);
  }

  // Applicants upload the NIN card image instead of typing the NIN number.
  // Keep the WhatsApp/contact record private; the accepted image review is the
  // identity-verification event used by the manual approval workflow.
  const { data: identity, error: identityError } = await admin.rpc("store_helper_private_identity_contact", {
    p_user_id: userId,
    p_application_id: application.id,
    p_whatsapp_e164: whatsapp,
  });
  if (identityError) {
    const message = identityError.message ?? "";
    if (message.includes("INVALID_MANUAL_IDENTITY_INPUT")) return json({ error: { code: "INVALID_MANUAL_IDENTITY_INPUT", message: "Check your WhatsApp number." } }, 400);
    if (message.includes("CUSTOMER_ACCESS_REQUIRED")) return json({ error: { code: "CUSTOMER_ACCESS_REQUIRED", message: "A verified customer account is required." } }, 403);
    if (message.includes("APPLICATION_NOT_REVIEWABLE")) return json({ error: { code: "APPLICATION_NOT_REVIEWABLE", message: "This application cannot be submitted for review." } }, 409);
    console.error("Private manual identity storage failed", { code: identityError.code });
    return json({ error: { code: "MANUAL_IDENTITY_STORE_FAILED", message: "We received your application but could not securely save the identity details. Please submit again or contact support." } }, 503);
  }

  return json({ data: {
    id: application.id,
    status: application.status ?? "submitted",
    full_name: fullName,
    phone_e164: phone,
    whatsapp_e164: whatsapp,
    availability_preference: input.available,
    submitted_at: application.submitted_at ?? new Date().toISOString(),
    services: serviceIds,
    areas: areaNames,
    nin_last4: null,
    manual_nin_status: "pending",
    review_due_at: identity?.review_due_at ?? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    evidence_upload_enabled: false,
  } }, 201);
});