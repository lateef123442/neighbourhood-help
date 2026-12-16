import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !publishableKey || !serviceRoleKey) throw new Error("Helper support API environment is not configured.");

const auth = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
const uuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const text = (value: unknown, min: number, max: number): string | null => {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result.length >= min && result.length <= max ? result : null;
};

async function authenticate(request: Request): Promise<{ userId: string } | Response> {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!match) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to contact helper support." } }, 401);
  const { data, error } = await auth.auth.getUser(match[1].trim());
  if (error || !data.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
  const userId = data.user.id;
  const [{ data: account, error: accountError }, { data: role, error: roleError }, { data: application, error: applicationError }, { data: profile, error: profileError }] = await Promise.all([
    db.from("users").select("id,status,email_verified_at").eq("id", userId).is("deleted_at", null).maybeSingle(),
    db.from("user_roles").select("user_id").eq("user_id", userId).eq("role", "helper").maybeSingle(),
    db.from("helper_applications").select("id").eq("user_id", userId).limit(1).maybeSingle(),
    db.from("helper_profiles").select("user_id").eq("user_id", userId).maybeSingle(),
  ]);
  if (accountError || roleError || applicationError || profileError) return json({ error: { code: "ACCOUNT_CHECK_FAILED", message: "Your helper account could not be checked." } }, 503);
  if (!account || account.status !== "active" || !account.email_verified_at || (!role && !application && !profile)) {
    return json({ error: { code: "HELPER_ACCESS_REQUIRED", message: "Sign in with a verified helper account or helper applicant account." } }, 403);
  }
  return { userId };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "GET" && request.method !== "POST") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }, 405);
  const authResult = await authenticate(request);
  if (authResult instanceof Response) return authResult;
  const userId = authResult.userId;

  if (request.method === "GET") {
    const { data: cases, error: caseError } = await db.from("support_cases")
      .select("id,request_id,category,priority,status,created_at,updated_at")
      .eq("customer_id", userId).order("created_at", { ascending: false }).limit(100);
    if (caseError) {
      console.error("Helper support case lookup failed", { code: caseError.code });
      return json({ error: { code: "SUPPORT_CASE_LIST_FAILED", message: "Your support cases could not be loaded." } }, 503);
    }
    const ids = (cases ?? []).map((item) => item.id);
    let messages: Array<Record<string, unknown>> = [];
    if (ids.length) {
      const { data, error } = await db.from("support_messages")
        .select("id,case_id,author_id,body,created_at").in("case_id", ids).order("created_at", { ascending: true }).limit(1000);
      if (error) {
        console.error("Helper support message lookup failed", { code: error.code });
        return json({ error: { code: "SUPPORT_MESSAGE_LIST_FAILED", message: "Your support messages could not be loaded." } }, 503);
      }
      messages = data ?? [];
    }
    return json({ data: { cases: cases ?? [], messages } });
  }

  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 12000) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The support message is too large." } }, 413);
    input = JSON.parse(raw) as Record<string, unknown>;
  } catch { return json({ error: { code: "INVALID_JSON", message: "The request body must be valid JSON." } }, 400); }

  if (input.action === "create_support_case") {
    const category = text(input.category, 3, 80);
    const body = text(input.message, 10, 5000);
    const priority = input.priority === undefined ? "normal" : input.priority;
    const requestId = input.requestId == null ? null : input.requestId;
    if (!category || !body || !["low", "normal", "high", "urgent"].includes(String(priority)) || (requestId !== null && !uuid(requestId))) {
      return json({ error: { code: "INVALID_SUPPORT_CASE_INPUT", message: "Choose a topic and provide at least 10 characters of detail." } }, 400);
    }
    const { data, error } = await db.rpc("create_helper_support_case", {
      p_helper_id: userId, p_request_id: requestId, p_category: category,
      p_priority: priority, p_first_message: body,
    });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("HELPER_ACCESS_REQUIRED")) return json({ error: { code: "HELPER_ACCESS_REQUIRED", message: "A verified helper account is required." } }, 403);
      if (message.includes("HELPER_REQUEST_NOT_FOUND")) return json({ error: { code: "HELPER_REQUEST_NOT_FOUND", message: "That job is not assigned to your helper account." } }, 404);
      if (message.includes("INVALID_SUPPORT_CASE_INPUT")) return json({ error: { code: "INVALID_SUPPORT_CASE_INPUT", message: "Check the topic, priority and description." } }, 400);
      console.error("Helper support case creation failed", { code: error.code, message });
      return json({ error: { code: "SUPPORT_CASE_CREATE_FAILED", message: "Your support case could not be submitted." } }, 503);
    }
    return json({ data }, 201);
  }

  if (input.action === "send_support_message") {
    if (!uuid(input.caseId) || !text(input.message, 1, 5000)) return json({ error: { code: "INVALID_SUPPORT_MESSAGE_INPUT", message: "Enter a message of 1 to 5,000 characters." } }, 400);
    const { data, error } = await db.rpc("send_support_case_message", { p_actor_id: userId, p_case_id: input.caseId, p_body: String(input.message).trim() });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("SUPPORT_CASE_NOT_FOUND")) return json({ error: { code: "SUPPORT_CASE_NOT_FOUND", message: "This support case could not be found." } }, 404);
      if (message.includes("SUPPORT_CASE_CLOSED")) return json({ error: { code: "SUPPORT_CASE_CLOSED", message: "This support case is closed." } }, 409);
      if (message.includes("SUPPORT_CASE_ACCESS_REQUIRED")) return json({ error: { code: "SUPPORT_CASE_ACCESS_REQUIRED", message: "You cannot access this support case." } }, 403);
      console.error("Helper support reply failed", { code: error.code, message });
      return json({ error: { code: "SUPPORT_MESSAGE_FAILED", message: "Your support reply could not be sent." } }, 503);
    }
    return json({ data }, 201);
  }
  return json({ error: { code: "UNKNOWN_ACTION", message: "Choose create_support_case or send_support_message." } }, 400);
});
