import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !publishableKey || !serviceRoleKey) throw new Error("Supabase request API environment is not configured.");

const authClient = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, idempotency-key", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers: corsHeaders }); }
function text(value: unknown, max: number): string | null { if (typeof value !== "string") return null; const trimmed = value.trim(); return trimmed.length > 0 && trimmed.length <= max ? trimmed : null; }

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use POST to create a service request." } }, 405);
  const authorization = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to create a service request." } }, 401);
  const { data: authData, error: authError } = await authClient.auth.getUser(match[1].trim());
  if (authError || !authData.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired. Please sign in again." } }, 401);
  const idempotencyKey = text(request.headers.get("Idempotency-Key"), 128);
  if (!idempotencyKey || idempotencyKey.length < 12) return json({ error: { code: "IDEMPOTENCY_KEY_REQUIRED", message: "A unique request key is required. Please retry." } }, 400);
  let input: Record<string, unknown>;
  try { const raw = await request.text(); if (raw.length > 16_384) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The request details are too large." } }, 413); input = JSON.parse(raw) as Record<string, unknown>; }
  catch { return json({ error: { code: "INVALID_JSON", message: "The request body must be valid JSON." } }, 400); }
  const serviceId = text(input.serviceId, 64); const area = text(input.area, 80); const address = text(input.address, 300); const preferredWindow = text(input.preferredWindow, 120); const description = typeof input.description === "string" ? input.description.trim() : "";
  if (!serviceId || !area || !address || address.length < 5 || !preferredWindow || description.length > 2000) return json({ error: { code: "INVALID_REQUEST_INPUT", message: "Check the service, neighbourhood, address and preferred time." } }, 400);
  let scheduledAt: string | null = null;
  if (input.scheduledAt !== undefined && input.scheduledAt !== null) {
    if (typeof input.scheduledAt !== "string" || Number.isNaN(Date.parse(input.scheduledAt)) || Date.parse(input.scheduledAt) <= Date.now()) return json({ error: { code: "INVALID_SCHEDULED_TIME", message: "Choose a scheduled time in the future." } }, 400);
    scheduledAt = new Date(input.scheduledAt).toISOString();
  }
  const { data, error } = await admin.rpc("create_customer_service_request", { p_customer_id: authData.user.id, p_service_id: serviceId, p_area_name: area, p_description: description, p_address: address, p_preferred_window: preferredWindow, p_scheduled_at: scheduledAt, p_idempotency_key: idempotencyKey });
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
  return json(result.body, result.status === 201 ? 201 : 200);
});
