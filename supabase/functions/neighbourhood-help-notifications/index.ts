import { createClient } from "npm:@supabase/supabase-js@2";
const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anon || !service) throw new Error("Notification API environment is not configured.");
const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "GET" && request.method !== "POST") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }, 405);
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to view notifications." } }, 401);
  const { data: session, error: authError } = await auth.auth.getUser(bearer[1].trim());
  if (authError || !session.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
  const userId = session.user.id;
  if (request.method === "GET") {
    const { data, error } = await db.from("notifications")
      .select("id,kind,payload_reference,read_at,created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      console.error("Notification list failed", { code: error.code, message: error.message });
      return json({ error: { code: "NOTIFICATIONS_UNAVAILABLE", message: "Your notifications could not be loaded." } }, 503);
    }
    return json({ data: data ?? [] });
  }
  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 4096) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The request is too large." } }, 413);
    input = JSON.parse(raw) as Record<string, unknown>;
  } catch { return json({ error: { code: "INVALID_JSON", message: "The body must be valid JSON." } }, 400); }
  if (input.action === "mark_read") {
    if (!uuid(input.notificationId)) return json({ error: { code: "INVALID_NOTIFICATION_ID", message: "The notification ID is invalid." } }, 400);
    const { data, error } = await db.from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", input.notificationId)
      .eq("user_id", userId)
      .is("read_at", null)
      .select("id,read_at")
      .maybeSingle();
    if (error) return json({ error: { code: "NOTIFICATION_UPDATE_FAILED", message: "The notification could not be marked as read." } }, 503);
    if (!data) return json({ data: { notificationId: input.notificationId, alreadyRead: true } });
    return json({ data });
  }
  if (input.action === "mark_all_read") {
    const { data, error } = await db.from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", userId)
      .is("read_at", null)
      .select("id");
    if (error) return json({ error: { code: "NOTIFICATIONS_UPDATE_FAILED", message: "Notifications could not be marked as read." } }, 503);
    return json({ data: { markedRead: data?.length ?? 0 } });
  }
  return json({ error: { code: "INVALID_ACTION", message: "Use mark_read or mark_all_read." } }, 400);
});