import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anonKey || !serviceKey) throw new Error("Admin API environment is not configured.");
const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers }); }
function fail(code: string, message: string, status = 400) { return json({ error: { code, message } }, status); }
function isUuid(value: unknown): value is string { return typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value); }
function safeText(value: unknown, min: number, max: number): value is string { return typeof value === "string" && value.trim().length >= min && value.trim().length <= max; }
function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number { return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max; }
async function actorFrom(request: Request) {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!match) return { error: fail("AUTH_REQUIRED", "Sign in to access this workspace.", 401) };
  const { data, error } = await authClient.auth.getUser(match[1].trim());
  if (error || !data.user) return { error: fail("INVALID_SESSION", "Your session is invalid or expired.", 401) };
  const [{ data: account, error: accountError }, { data: roleRows, error: roleError }] = await Promise.all([
    db.from("users").select("id,status,email_verified_at,deleted_at").eq("id", data.user.id).maybeSingle(),
    db.from("user_roles").select("role").eq("user_id", data.user.id),
  ]);
  if (accountError || roleError) return { error: fail("ACCOUNT_CHECK_FAILED", "Your account permissions could not be checked.", 503) };
  if (!account || account.status !== "active" || !account.email_verified_at || account.deleted_at) return { error: fail("ACTIVE_VERIFIED_ACCOUNT_REQUIRED", "Verify your email and use an active account.", 403) };
  return { actor: { id: data.user.id, roles: (roleRows ?? []).map((row: { role: string }) => row.role) } };
}
function requireRole(roles: string[], allowed: string[]) { return allowed.some((role) => roles.includes(role)); }
async function runRpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(name, args);
  if (error) {
    const message = error.message ?? "";
    if (message.includes("ADMIN_ACCESS_REQUIRED")) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    if (message.includes("SUPPORT_ACCESS_REQUIRED")) return fail("SUPPORT_ACCESS_REQUIRED", "A support-agent account is required.", 403);
    if (message.includes("CUSTOMER_ACCESS_REQUIRED")) return fail("CUSTOMER_ACCESS_REQUIRED", "A verified customer account is required.", 403);
    if (message.includes("NOT_FOUND")) return fail("NOT_FOUND", "The requested record could not be found.", 404);
    if (message.includes("NOT_PENDING") || message.includes("EXPIRED") || message.includes("NOT_PAYABLE") || message.includes("NOT_QUOTABLE")) return fail("STATE_CONFLICT", "This item has changed and can no longer be updated. Refresh and try again.", 409);
    if (message.includes("INVALID_")) return fail("INVALID_INPUT", "Check the supplied details and try again.", 400);
    console.error("Admin RPC failed", { name, code: error.code, message: error.message });
    return fail("ADMIN_ACTION_FAILED", "The change could not be saved. Please refresh and try again.", 503);
  }
  return json({ data });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "GET" && request.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use GET or POST.", 405);
  const actorResult = await actorFrom(request);
  if ("error" in actorResult) return actorResult.error;
  const actor = actorResult.actor;
  const urlObj = new URL(request.url);
  if (request.method === "GET") {
    const action = urlObj.searchParams.get("action") ?? "overview";
    if (action === "overview") {
      if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
      const [services, areas, prices, quotes, settings, requests] = await Promise.all([
        db.from("services").select("id,name,description,icon,active,updated_at").order("name"),
        db.from("areas").select("id,name,parent_area_id,active,created_at").order("name"),
        db.from("service_pricing").select("id,service_id,amount_minor,currency,active,updated_at").is("request_id", null).order("updated_at", { ascending: false }),
        db.from("service_quotes").select("id,request_id,customer_id,scope_description,labour_minor,materials_minor,transport_minor,platform_fee_minor,total_minor,currency,status,expires_at,created_at").eq("status", "pending_customer_approval").order("created_at", { ascending: false }).limit(100),
        db.from("app_settings").select("setting_value").eq("setting_key", "support_contact").maybeSingle(),
        db.from("service_requests").select("id,service_id,task_title,description,customer_id,status,payment_state,created_at,areas(name),services(name)").eq("status", "matching").eq("payment_state", "unpaid").order("created_at", { ascending: false }).limit(100),
      ]);
      const failed = [services, areas, prices, quotes, requests].some((item) => item.error);
      if (failed) return fail("ADMIN_DATA_UNAVAILABLE", "The operations data could not be loaded.", 503);
      return json({ data: {
        services: services.data ?? [], areas: areas.data ?? [], fixed_prices: prices.data ?? [],
        pending_quotes: quotes.data ?? [], requests: requests.data ?? [],
        support_contact: settings.data?.setting_value ?? { phone_e164: null },
      } });
    }
    if (action === "support") {
      if (!requireRole(actor.roles, ["support_agent", "operations_admin"])) return fail("SUPPORT_ACCESS_REQUIRED", "A support-agent account is required.", 403);
      let caseQuery = db.from("support_cases").select("id,customer_id,request_id,category,priority,status,assigned_agent_id,created_at,updated_at").order("updated_at", { ascending: false }).limit(100);
      if (!actor.roles.includes("operations_admin")) caseQuery = caseQuery.or(`assigned_agent_id.is.null,assigned_agent_id.eq.${actor.id}`);
      const { data: cases, error: casesError } = await caseQuery;
      if (casesError) return fail("SUPPORT_QUEUE_UNAVAILABLE", "Support cases could not be loaded.", 503);
      const ids = (cases ?? []).map((item: { id: string }) => item.id);
      const { data: messages, error: messagesError } = ids.length
        ? await db.from("support_messages").select("id,case_id,author_id,body,created_at").in("case_id", ids).order("created_at", { ascending: true }).limit(1500)
        : { data: [], error: null };
      if (messagesError) return fail("SUPPORT_MESSAGES_UNAVAILABLE", "Support conversations could not be loaded.", 503);
      return json({ data: { support_cases: cases ?? [], support_messages: messages ?? [] } });
    }
    return fail("NOT_FOUND", "This admin route does not exist.", 404);
  }

  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 12000) return fail("PAYLOAD_TOO_LARGE", "The request is too large.", 413);
    input = JSON.parse(raw);
  } catch { return fail("INVALID_JSON", "Send a valid JSON request.", 400); }
  const action = input.action;
  if (action === "save_service") {
    if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    if (!safeText(input.id, 2, 40) || !safeText(input.name, 2, 80) || !safeText(input.description, 1, 500) || !safeText(input.icon, 1, 80) || typeof input.active !== "boolean") return fail("INVALID_SERVICE_INPUT", "Enter a valid service ID, name, description and icon.");
    return await runRpc("admin_save_service", { p_actor_id: actor.id, p_id: input.id.trim().toLowerCase(), p_name: input.name.trim(), p_description: input.description.trim(), p_icon: input.icon.trim(), p_active: input.active });
  }
  if (action === "save_area") {
    if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    if (!safeText(input.name, 2, 80) || typeof input.active !== "boolean" || (input.id !== undefined && input.id !== null && !isUuid(input.id)) || (input.parentAreaId !== undefined && input.parentAreaId !== null && !isUuid(input.parentAreaId))) return fail("INVALID_AREA_INPUT", "Enter a valid neighbourhood name.");
    return await runRpc("admin_save_area", { p_actor_id: actor.id, p_area_id: input.id ?? null, p_name: input.name.trim(), p_parent_area_id: input.parentAreaId ?? null, p_active: input.active });
  }
  if (action === "set_fixed_price") {
    if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    if (!safeText(input.serviceId, 2, 40) || !integer(input.amountMinor, 1) || typeof input.currency !== "string" || !/^[A-Z]{3}$/.test(input.currency)) return fail("INVALID_SERVICE_PRICE", "Enter a positive amount and a three-letter currency code.");
    return await runRpc("admin_set_fixed_price", { p_actor_id: actor.id, p_service_id: input.serviceId, p_amount_minor: input.amountMinor, p_currency: input.currency });
  }
  if (action === "clear_fixed_price") {
    if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    if (!safeText(input.serviceId, 2, 40)) return fail("INVALID_SERVICE_ID", "Choose a service.");
    return await runRpc("admin_clear_fixed_price", { p_actor_id: actor.id, p_service_id: input.serviceId });
  }
  if (action === "set_support_phone") {
    if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    const phone = input.phone === null || input.phone === "" ? null : input.phone;
    if (phone !== null && (typeof phone !== "string" || !/^\+[1-9][0-9]{7,14}$/.test(phone))) return fail("INVALID_SUPPORT_PHONE", "Use an international phone number such as +2348012345678.");
    return await runRpc("admin_set_support_phone", { p_actor_id: actor.id, p_phone_e164: phone });
  }
  if (action === "create_quote") {
    if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    if (!isUuid(input.requestId) || !safeText(input.scopeDescription, 10, 3000) || !integer(input.labourMinor) || !integer(input.materialsMinor) || !integer(input.transportMinor) || !integer(input.platformFeeMinor) || typeof input.currency !== "string" || !/^[A-Z]{3}$/.test(input.currency) || typeof input.expiresAt !== "string") return fail("INVALID_SERVICE_QUOTE", "Check the quote description, itemised amounts, currency and expiry.");
    const expiry = new Date(input.expiresAt);
    if (Number.isNaN(expiry.getTime())) return fail("INVALID_SERVICE_QUOTE", "Choose a valid quote expiry time.");
    return await runRpc("admin_create_service_quote", { p_actor_id: actor.id, p_request_id: input.requestId, p_scope_description: input.scopeDescription.trim(), p_labour_minor: input.labourMinor, p_materials_minor: input.materialsMinor, p_transport_minor: input.transportMinor, p_platform_fee_minor: input.platformFeeMinor, p_currency: input.currency, p_expires_at: expiry.toISOString() });
  }
  if (action === "respond_quote") {
    if (!actor.roles.includes("customer")) return fail("CUSTOMER_ACCESS_REQUIRED", "A verified customer account is required.", 403);
    if (!isUuid(input.quoteId) || !["approved", "rejected"].includes(String(input.decision))) return fail("INVALID_QUOTE_DECISION", "Choose approve or reject for this quote.");
    return await runRpc("customer_respond_service_quote", { p_customer_id: actor.id, p_quote_id: input.quoteId, p_decision: input.decision });
  }
  if (action === "reply_support") {
    if (!requireRole(actor.roles, ["support_agent", "operations_admin"])) return fail("SUPPORT_ACCESS_REQUIRED", "A support-agent account is required.", 403);
    if (!isUuid(input.caseId) || !safeText(input.message, 1, 5000)) return fail("INVALID_SUPPORT_MESSAGE_INPUT", "Enter a message of up to 5,000 characters.");
    return await runRpc("send_support_case_message", { p_actor_id: actor.id, p_case_id: input.caseId, p_body: input.message.trim() });
  }
  if (action === "close_support") {
    if (!requireRole(actor.roles, ["support_agent", "operations_admin"])) return fail("SUPPORT_ACCESS_REQUIRED", "A support-agent account is required.", 403);
    if (!isUuid(input.caseId) || typeof input.resolved !== "boolean") return fail("INVALID_SUPPORT_CASE_INPUT", "Choose the support case and resolution state.");
    return await runRpc("admin_close_support_case", { p_actor_id: actor.id, p_case_id: input.caseId, p_resolved: input.resolved });
  }
  return fail("INVALID_ACTION", "This admin action is not supported.");
});
