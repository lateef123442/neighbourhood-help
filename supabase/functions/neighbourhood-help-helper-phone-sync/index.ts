import { createClient } from "npm:@supabase/supabase-js@2";
const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anon || !service) throw new Error("Helper phone verification API is not configured.");
const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "GET") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET to sync verified phone status." } }, 405);
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to verify your helper phone number." } }, 401);
  const { data, error } = await auth.auth.getUser(bearer[1].trim());
  if (error || !data.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
  const phone = data.user.phone?.trim();
  const confirmedAt = data.user.phone_confirmed_at;
  if (!phone || !confirmedAt) return json({ error: { code: "PHONE_NOT_CONFIRMED", message: "Enter the SMS code from your phone before continuing." } }, 409);

  const { data: result, error: syncError } = await db.rpc("mark_helper_phone_verified", {
    p_user_id: data.user.id,
    p_phone_e164: phone,
  });
  if (syncError) {
    const message = syncError.message ?? "";
    if (message.includes("PHONE_DOES_NOT_MATCH_HELPER_APPLICATION")) return json({ error: { code: "PHONE_DOES_NOT_MATCH_APPLICATION", message: "The verified number must match the number on your helper application. Request a correction if it has changed." } }, 409);
    if (message.includes("HELPER_ROLE_REQUIRED")) return json({ error: { code: "HELPER_ROLE_REQUIRED", message: "Submit a helper application before verifying this phone for helper work." } }, 403);
    if (message.includes("ACTIVE_VERIFIED_ACCOUNT_REQUIRED")) return json({ error: { code: "VERIFIED_EMAIL_REQUIRED", message: "Verify your email address before verifying your helper phone." } }, 403);
    console.error("Helper phone sync failed", { code: syncError.code, message });
    return json({ error: { code: "PHONE_SYNC_FAILED", message: "Your SMS was verified, but the helper account could not be updated. Contact support." } }, 503);
  }
  return json({ data: result });
});