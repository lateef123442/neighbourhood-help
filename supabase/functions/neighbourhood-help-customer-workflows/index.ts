import { createClient } from "npm:@supabase/supabase-js@2";
const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anon || !service) throw new Error("Customer workflows API is not configured.");
const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const text = (v: unknown, min: number, max: number): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s.length >= min && s.length <= max ? s : null;
};
const bool = (v: unknown): v is boolean => typeof v === "boolean";

async function errorResponse(error: { message?: string; code?: string }) {
  const message = error.message ?? "";
  const map: Array<[string, number, string]> = [
    ["CUSTOMER_ACCESS_REQUIRED", 403, "A verified customer account is required."],
    ["REQUEST_NOT_FOUND", 404, "The service request could not be found in your account."],
    ["REQUEST_NOT_COMPLETED", 409, "You can review a service only after it is completed."],
    ["REVIEW_ALREADY_EXISTS", 409, "A review has already been submitted for this request."],
    ["COMPLETED_HELPER_NOT_FOUND", 409, "The completed helper assignment could not be verified."],
    ["SUPPORT_CASE_NOT_FOUND", 404, "The support case could not be found."],
    ["SUPPORT_CASE_CLOSED", 409, "This support case is closed."],
    ["SUPPORT_CASE_ACCESS_REQUIRED", 403, "You do not have access to this support case."],
    ["ROUTINE_NOT_FOUND", 404, "The recurring schedule could not be found."],
    ["ROUTINE_CANCELLED", 409, "This recurring schedule has already been cancelled."],
    ["INVALID_REVIEW_INPUT", 400, "Check the rating and review comment."],
    ["INVALID_SUPPORT_CASE_INPUT", 400, "Check the issue category, priority and description."],
    ["INVALID_SUPPORT_MESSAGE_INPUT", 400, "A support message must contain between 1 and 5,000 characters."],
    ["INVALID_ROUTINE_INPUT", 400, "Check the service, area, address, frequency, date and time zone."],
    ["INVALID_ROUTINE_STATUS", 400, "The recurring schedule status is invalid."],
    ["CUSTOMER_ADDRESS_NOT_FOUND", 404, "That saved address could not be found in your account."],
    ["INVALID_CUSTOMER_ADDRESS_AREA", 400, "Choose one of the currently supported service areas."],
    ["INVALID_CUSTOMER_ADDRESS_INPUT", 400, "Check the address, label, neighbourhood and instructions."],
    ["INVALID_CUSTOMER_PROFILE_INPUT", 400, "Enter a name between 2 and 100 characters and a valid phone number."],
    ["CUSTOMER_PHONE_ALREADY_USED", 409, "That phone number is already linked to another account."],
  ];
  for (const [code, status, friendly] of map) {
    if (message.includes(code)) return json({ error: { code, message: friendly } }, status);
  }
  return null;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "GET" && request.method !== "POST") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }, 405);
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to access your customer workflows." } }, 401);
  const { data: session, error: authError } = await auth.auth.getUser(bearer[1].trim());
  if (authError || !session.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
  const userId = session.user.id;

  const [{ data: account, error: accountError }, { data: role, error: roleError }] = await Promise.all([
    db.from("users").select("id,status,email_verified_at,phone_e164").eq("id", userId).is("deleted_at", null).maybeSingle(),
    db.from("user_roles").select("user_id").eq("user_id", userId).eq("role", "customer").maybeSingle(),
  ]);
  if (accountError || roleError) return json({ error: { code: "ACCOUNT_CHECK_FAILED", message: "Your account could not be verified." } }, 503);
  if (!account || account.status !== "active" || !account.email_verified_at || !role) return json({ error: { code: "CUSTOMER_ACCESS_REQUIRED", message: "Verify your email and sign in with an active customer account." } }, 403);

  if (request.method === "GET") {
    const helperId = new URL(request.url).searchParams.get("helperId");
    if (helperId) {
      if (!uuid(helperId)) return json({ error: { code: "INVALID_HELPER_ID", message: "The helper profile could not be identified." } }, 400);
      const { data: assignment, error: assignmentError } = await db.from("assignments")
        .select("id,service_requests!inner(customer_id)")
        .eq("helper_id", helperId)
        .eq("service_requests.customer_id", userId)
        .in("status", ["assigned", "on_the_way", "in_progress", "awaiting_confirmation", "completed"])
        .limit(1).maybeSingle();
      if (assignmentError) {
        console.error("Public helper profile access check failed", { code: assignmentError.code });
        return json({ error: { code: "HELPER_PROFILE_ACCESS_CHECK_FAILED", message: "The helper profile could not be loaded. Please try again." } }, 503);
      }
      if (!assignment) return json({ error: { code: "HELPER_PROFILE_ACCESS_REQUIRED", message: "You can view a helper profile after they accept one of your requests." } }, 403);
      const [helperResult, serviceResult, reviewResult] = await Promise.all([
        db.from("helper_profiles").select("user_id,public_name,specialty,rating_average,rating_count,completed_jobs")
          .eq("user_id", helperId).eq("approval_state", "approved").maybeSingle(),
        db.from("helper_services").select("service_id,services(name)").eq("helper_id", helperId).eq("approval_state", "approved"),
        db.from("reviews").select("id,rating,comment,created_at").eq("helper_id", helperId)
          .eq("moderation_state", "approved").order("created_at", { ascending: false }).limit(20),
      ]);
      if (helperResult.error || serviceResult.error || reviewResult.error) {
        console.error("Public helper profile read failed", { helper: helperResult.error?.code, services: serviceResult.error?.code, reviews: reviewResult.error?.code });
        return json({ error: { code: "HELPER_PROFILE_UNAVAILABLE", message: "The helper profile could not be loaded. Please try again." } }, 503);
      }
      const helper = helperResult.data;
      if (!helper) return json({ error: { code: "HELPER_PROFILE_NOT_FOUND", message: "This approved helper profile is no longer available." } }, 404);
      const services = (serviceResult.data ?? [])
        .map((row: { services?: { name?: string } | null }) => row.services?.name ?? null)
        .filter((name: string | null): name is string => Boolean(name));
      return json({ data: {
        helper: {
          id: helper.user_id,
          name: helper.public_name || "Neighbourhood helper",
          specialty: helper.specialty || "Verified service provider",
          rating_average: Number(helper.rating_average ?? 0),
          rating_count: Number(helper.rating_count ?? 0),
          completed_jobs: Number(helper.completed_jobs ?? 0),
        },
        services,
        reviews: reviewResult.data ?? [],
      } });
    }
    const [reviews, cases, routines, prefs, savedAddresses, customerProfile, serviceAreas] = await Promise.all([
      db.from("reviews").select("id,request_id,helper_id,rating,comment,moderation_state,created_at").eq("customer_id", userId).order("created_at", { ascending: false }).limit(100),
      db.from("support_cases").select("id,request_id,category,priority,status,assigned_agent_id,created_at,updated_at").eq("customer_id", userId).order("created_at", { ascending: false }).limit(100),
      db.from("routine_schedules").select("id,service_id,area_id,title,address_snapshot,frequency_rule,timezone,next_run_at,status,created_at,updated_at").eq("customer_id", userId).order("next_run_at", { ascending: true }).limit(100),
      db.from("notification_preferences").select("request_updates,routine_reminders,community_news,sms_request_updates,sms_routine_reminders").eq("user_id", userId).maybeSingle(),
      db.from("customer_addresses").select("id,label,address_line,area_id,instructions,is_default,created_at,updated_at").eq("customer_id", userId).order("is_default", { ascending: false }).order("created_at", { ascending: true }).limit(100),
      db.from("customer_profiles").select("display_name,default_area_id").eq("user_id", userId).maybeSingle(),
      db.from("areas").select("id,name").eq("active", true).order("name", { ascending: true }),
    ]);
    if (reviews.error || cases.error || routines.error || prefs.error || savedAddresses.error || customerProfile.error || serviceAreas.error) {
      console.error("Customer workflow list failed", { reviews: reviews.error?.code, cases: cases.error?.code, routines: routines.error?.code, prefs: prefs.error?.code, addresses: savedAddresses.error?.code, profile: customerProfile.error?.code, areas: serviceAreas.error?.code });
      return json({ error: { code: "CUSTOMER_WORKFLOWS_UNAVAILABLE", message: "Your reviews, support cases or recurring schedules could not be loaded." } }, 503);
    }
    const caseIds = (cases.data ?? []).map((item: { id: string }) => item.id);
    let messages: unknown[] = [];
    if (caseIds.length) {
      const result = await db.from("support_messages").select("id,case_id,author_id,body,created_at").in("case_id", caseIds).order("created_at", { ascending: true }).limit(1000);
      if (result.error) return json({ error: { code: "SUPPORT_MESSAGES_UNAVAILABLE", message: "Your support messages could not be loaded." } }, 503);
      messages = result.data ?? [];
    }
    const areaIds = [...new Set([
      ...(routines.data ?? []).map((item: { area_id: string }) => item.area_id),
      ...(savedAddresses.data ?? []).map((item: { area_id: string }) => item.area_id),
    ])];
    const serviceIds = [...new Set((routines.data ?? []).map((item: { service_id: string }) => item.service_id))];
    const [areaRows, serviceRows] = await Promise.all([
      areaIds.length ? db.from("areas").select("id,name").in("id", areaIds) : Promise.resolve({ data: [], error: null }),
      serviceIds.length ? db.from("services").select("id,name").in("id", serviceIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (areaRows.error || serviceRows.error) return json({ error: { code: "ROUTINE_CATALOGUE_UNAVAILABLE", message: "The recurring schedule details could not be loaded." } }, 503);
    const areaMap = new Map((areaRows.data ?? []).map((item: { id: string; name: string }) => [item.id, item.name]));
    const serviceMap = new Map((serviceRows.data ?? []).map((item: { id: string; name: string }) => [item.id, item.name]));
    const mappedRoutines = (routines.data ?? []).map((item: Record<string, unknown>) => ({
      ...item,
      area: areaMap.get(String(item.area_id)) ?? null,
      service_name: serviceMap.get(String(item.service_id)) ?? null,
      frequency: (item.frequency_rule as { frequency?: string } | null)?.frequency ?? null,
      address: (item.address_snapshot as { address?: string } | null)?.address ?? null,
    }));
    return json({ data: {
      reviews: reviews.data ?? [],
      support_cases: cases.data ?? [],
      support_messages: messages,
      routines: mappedRoutines,
      notification_preferences: prefs.data ?? { request_updates: true, routine_reminders: true, community_news: false, sms_request_updates: false, sms_routine_reminders: false },
      saved_addresses: (savedAddresses.data ?? []).map((item: Record<string, unknown>) => ({
        ...item,
        area: areaMap.get(String(item.area_id)) ?? null,
      })),
      customer_profile: {
        display_name: customerProfile.data?.display_name ?? session.user.user_metadata?.display_name ?? null,
        default_area_id: customerProfile.data?.default_area_id ?? null,
        phone_e164: account.phone_e164 ?? null,
        email: session.user.email ?? null,
      },
      service_areas: serviceAreas.data ?? [],
    } });
  }

  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 16384) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The request body is too large." } }, 413);
    input = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return json({ error: { code: "INVALID_JSON", message: "The request body must be valid JSON." } }, 400);
  }

  if (input.action === "save_customer_address") {
    const addressId = input.addressId === undefined || input.addressId === null || input.addressId === "" ? null : input.addressId;
    const label = input.label === undefined || input.label === null || input.label === "" ? null : text(input.label, 1, 40);
    const addressLine = text(input.addressLine, 6, 300);
    const area = text(input.area, 1, 80);
    const instructions = input.instructions === undefined || input.instructions === null || input.instructions === "" ? null : text(input.instructions, 1, 500);
    const isDefault = input.isDefault === undefined ? false : input.isDefault;
    if ((addressId !== null && !uuid(addressId)) || (input.label !== undefined && input.label !== null && input.label !== "" && !label) ||
        !addressLine || !area || (input.instructions !== undefined && input.instructions !== null && input.instructions !== "" && !instructions) || !bool(isDefault)) {
      return json({ error: { code: "INVALID_CUSTOMER_ADDRESS_INPUT", message: "Check the address, label, neighbourhood and instructions." } }, 400);
    }
    const { data, error } = await db.rpc("save_customer_address", {
      p_customer_id: userId, p_address_id: addressId, p_label: label,
      p_address_line: addressLine, p_area_name: area, p_instructions: instructions, p_is_default: isDefault,
    });
    if (error) {
      const mapped = await errorResponse(error);
      if (mapped) return mapped;
      console.error("Customer address save failed", { code: error.code, message: error.message });
      return json({ error: { code: "CUSTOMER_ADDRESS_SAVE_FAILED", message: "Your address could not be saved. Please try again." } }, 503);
    }
    return json({ data }, addressId ? 200 : 201);
  }

  if (input.action === "set_customer_address_default") {
    if (!uuid(input.addressId)) return json({ error: { code: "INVALID_CUSTOMER_ADDRESS_INPUT", message: "Choose a saved address." } }, 400);
    const { data, error } = await db.rpc("set_customer_address_default", { p_customer_id: userId, p_address_id: input.addressId });
    if (error) {
      const mapped = await errorResponse(error);
      if (mapped) return mapped;
      console.error("Customer default address update failed", { code: error.code, message: error.message });
      return json({ error: { code: "CUSTOMER_ADDRESS_DEFAULT_FAILED", message: "The default address could not be changed." } }, 503);
    }
    return json({ data });
  }

  if (input.action === "delete_customer_address") {
    if (!uuid(input.addressId)) return json({ error: { code: "INVALID_CUSTOMER_ADDRESS_INPUT", message: "Choose a saved address." } }, 400);
    const { data, error } = await db.rpc("delete_customer_address", { p_customer_id: userId, p_address_id: input.addressId });
    if (error) {
      const mapped = await errorResponse(error);
      if (mapped) return mapped;
      console.error("Customer address delete failed", { code: error.code, message: error.message });
      return json({ error: { code: "CUSTOMER_ADDRESS_DELETE_FAILED", message: "The address could not be removed." } }, 503);
    }
    return json({ data });
  }

  if (input.action === "update_profile") {
    const displayName = text(input.displayName, 2, 100);
    const phoneE164 = input.phoneE164 === undefined || input.phoneE164 === null || input.phoneE164 === "" ? null : input.phoneE164;
    if (!displayName || (phoneE164 !== null && (typeof phoneE164 !== "string" || !/^\+[1-9][0-9]{7,14}$/.test(phoneE164)))) {
      return json({ error: { code: "INVALID_CUSTOMER_PROFILE_INPUT", message: "Enter a name between 2 and 100 characters and a valid international phone number." } }, 400);
    }
    const { data, error } = await db.rpc("update_customer_profile", { p_customer_id: userId, p_display_name: displayName, p_phone_e164: phoneE164 });
    if (error) {
      const mapped = await errorResponse(error);
      if (mapped) return mapped;
      console.error("Customer profile update failed", { code: error.code, message: error.message });
      return json({ error: { code: "CUSTOMER_PROFILE_UPDATE_FAILED", message: "Your profile could not be saved." } }, 503);
    }
    return json({ data });
  }

  if (input.action === "create_review") {
    if (!uuid(input.requestId) || !Number.isInteger(input.rating) || Number(input.rating) < 1 || Number(input.rating) > 5 ||
        (input.comment !== undefined && input.comment !== null && (typeof input.comment !== "string" || input.comment.length > 500))) {
      return json({ error: { code: "INVALID_REVIEW_INPUT", message: "Choose a rating from 1 to 5 and keep the optional review under 500 characters." } }, 400);
    }
    const { data, error } = await db.rpc("create_customer_review", { p_customer_id: userId, p_request_id: input.requestId, p_rating: input.rating, p_comment: input.comment ?? null });
    if (error) {
      const mapped = await errorResponse(error);
      if (mapped) return mapped;
      console.error("Customer review save failed", { code: error.code, message: error.message });
      return json({ error: { code: "REVIEW_SAVE_FAILED", message: "Your review could not be saved." } }, 503);
    }
    return json({ data }, 201);
  }

  if (input.action === "create_support_case") {
    const category = text(input.category, 3, 80);
    const message = text(input.message, 10, 5000);
    const priority = input.priority === undefined ? "normal" : input.priority;
    const requestId = input.requestId === null || input.requestId === undefined ? null : input.requestId;
    if (!category || !message || !["low", "normal", "high", "urgent"].includes(String(priority)) || (requestId !== null && !uuid(requestId))) {
      return json({ error: { code: "INVALID_SUPPORT_CASE_INPUT", message: "Choose an issue type and provide at least 10 characters of detail." } }, 400);
    }
    const { data, error } = await db.rpc("create_customer_support_case", { p_customer_id: userId, p_request_id: requestId, p_category: category, p_priority: priority, p_first_message: message });
    if (error) {
      const mapped = await errorResponse(error);
      if (mapped) return mapped;
      console.error("Support case creation failed", { code: error.code, message: error.message });
      return json({ error: { code: "SUPPORT_CASE_CREATE_FAILED", message: "Your support case could not be submitted." } }, 503);
    }
    return json({ data }, 201);
  }

  if (input.action === "send_support_message") {
    if (!uuid(input.caseId) || !text(input.message, 1, 5000)) return json({ error: { code: "INVALID_SUPPORT_MESSAGE_INPUT", message: "A message is required and must be 5,000 characters or fewer." } }, 400);
    const { data, error } = await db.rpc("send_support_case_message", { p_actor_id: userId, p_case_id: input.caseId, p_body: String(input.message).trim() });
    if (error) {
      const mapped = await errorResponse(error);
      if (mapped) return mapped;
      console.error("Support message failed", { code: error.code, message: error.message });
      return json({ error: { code: "SUPPORT_MESSAGE_FAILED", message: "Your support message could not be sent." } }, 503);
    }
    return json({ data }, 201);
  }

  if (input.action === "save_routine") {
    const serviceId = text(input.serviceId, 1, 64);
    const areaName = text(input.area, 1, 80);
    const title = text(input.title, 2, 120);
    const address = text(input.address, 5, 300);
    const frequency = input.frequency;
    const scheduledAt = typeof input.scheduledAt === "string" ? new Date(input.scheduledAt) : null;
    const timezone = text(input.timezone, 3, 64);
    if (!serviceId || !areaName || !title || !address ||
        !["Weekly", "Every 2 weeks", "Monthly"].includes(String(frequency)) ||
        !scheduledAt || Number.isNaN(scheduledAt.getTime()) || !timezone ||
        (input.routineId !== undefined && input.routineId !== null && !uuid(input.routineId))) {
      return json({ error: { code: "INVALID_ROUTINE_INPUT", message: "Check the routine name, service, neighbourhood, address, frequency, first visit date and time zone." } }, 400);
    }
    const { data, error } = await db.rpc("save_customer_routine", {
      p_customer_id: userId,
      p_routine_id: input.routineId ?? null,
      p_service_id: serviceId,
      p_area_name: areaName,
      p_title: title,
      p_address: address,
      p_frequency: frequency,
      p_next_run_at: scheduledAt.toISOString(),
      p_timezone: timezone,
    });
    if (error) {
      const mapped = await errorResponse(error);
      if (mapped) return mapped;
      console.error("Routine save failed", { code: error.code, message: error.message });
      return json({ error: { code: "ROUTINE_SAVE_FAILED", message: "Your recurring schedule could not be saved." } }, 503);
    }
    return json({ data }, 201);
  }

  if (input.action === "set_routine_status") {
    if (!uuid(input.routineId) || !["active", "paused", "cancelled"].includes(String(input.status))) return json({ error: { code: "INVALID_ROUTINE_STATUS", message: "Choose active, paused or cancelled." } }, 400);
    const { data, error } = await db.rpc("set_customer_routine_status", { p_customer_id: userId, p_routine_id: input.routineId, p_status: input.status });
    if (error) {
      const mapped = await errorResponse(error);
      if (mapped) return mapped;
      console.error("Routine status update failed", { code: error.code, message: error.message });
      return json({ error: { code: "ROUTINE_STATUS_FAILED", message: "The recurring schedule status could not be updated." } }, 503);
    }
    return json({ data });
  }

  if (input.action === "update_notification_preferences") {
    if (!bool(input.requestUpdates) || !bool(input.routineReminders) || !bool(input.communityNews) || !bool(input.smsRequestUpdates) || !bool(input.smsRoutineReminders)) return json({ error: { code: "INVALID_NOTIFICATION_PREFERENCES", message: "Choose valid notification preferences." } }, 400);
    const { data, error } = await db.from("notification_preferences").upsert({
      user_id: userId,
      request_updates: input.requestUpdates,
      routine_reminders: input.routineReminders,
      community_news: input.communityNews,
      sms_request_updates: input.smsRequestUpdates,
      sms_routine_reminders: input.smsRoutineReminders,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" }).select("request_updates,routine_reminders,community_news,sms_request_updates,sms_routine_reminders,updated_at").single();
    if (error) {
      console.error("Notification preference update failed", { code: error.code, message: error.message });
      return json({ error: { code: "NOTIFICATION_PREFERENCES_FAILED", message: "Your notification preferences could not be saved." } }, 503);
    }
    await db.from("audit_events").insert({ actor_id: userId, action: "notification.preferences_updated", resource_type: "notification_preferences", reason_code: "customer_preference_change" });
    return json({ data });
  }

  return json({ error: { code: "INVALID_ACTION", message: "Unsupported customer workflow action." } }, 400);
});