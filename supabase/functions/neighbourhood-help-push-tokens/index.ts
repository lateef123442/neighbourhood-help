import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anon || !service) throw new Error("Push registration environment is not configured.");

const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const TOKEN_PATTERN = /^(?:ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{10,}\]$/;

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use POST." } }, 405);

  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to register this device." } }, 401);
  const { data: authData, error: authError } = await auth.auth.getUser(bearer[1].trim());
  if (authError || !authData.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);

  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 4096) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The request is too large." } }, 413);
    input = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return json({ error: { code: "INVALID_JSON", message: "The request body must be valid JSON." } }, 400);
  }

  if (input.action === "register") {
    const token = typeof input.token === "string" ? input.token.trim() : "";
    const platform = input.platform;
    if (!TOKEN_PATTERN.test(token)) return json({ error: { code: "INVALID_PUSH_TOKEN", message: "The device push token is invalid." } }, 400);
    if (platform !== "android" && platform !== "ios") return json({ error: { code: "INVALID_PLATFORM", message: "The device platform is invalid." } }, 400);

    const now = new Date().toISOString();
    const { error } = await db.from("device_push_tokens").upsert({
      user_id: authData.user.id,
      expo_push_token: token,
      platform,
      updated_at: now,
      last_seen_at: now,
      disabled_at: null,
    }, { onConflict: "expo_push_token" });
    if (error) {
      console.error("Device push token registration failed", { code: error.code, message: error.message });
      return json({ error: { code: "PUSH_TOKEN_SAVE_FAILED", message: "Push notifications could not be enabled on this device." } }, 503);
    }
    return json({ data: { registered: true, platform } });
  }

  if (input.action === "unregister") {
    const token = typeof input.token === "string" ? input.token.trim() : "";
    if (!TOKEN_PATTERN.test(token)) return json({ error: { code: "INVALID_PUSH_TOKEN", message: "The device push token is invalid." } }, 400);
    const { error } = await db.from("device_push_tokens").delete()
      .eq("user_id", authData.user.id).eq("expo_push_token", token);
    if (error) return json({ error: { code: "PUSH_TOKEN_REMOVE_FAILED", message: "Push notifications could not be disabled on this device." } }, 503);
    return json({ data: { unregistered: true } });
  }

  return json({ error: { code: "INVALID_ACTION", message: "Use register or unregister." } }, 400);
});
