import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !serviceRoleKey) throw new Error("Supabase function environment is not configured.");

const db = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-api-action",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "GET") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET for this endpoint." } }, 405);
  const action = request.headers.get("x-api-action") ?? new URL(request.url).searchParams.get("action") ?? "health";
  try {
    if (action === "health") {
      const { count, error } = await db.from("services").select("id", { count: "exact", head: true }).eq("active", true);
      if (error) throw error;
      return json({ data: { status: "ok", database: "connected", activeServices: count ?? 0 } });
    }
    if (action === "services") {
      const { data, error } = await db.from("services").select("id, name, description, icon").eq("active", true).order("name", { ascending: true });
      if (error) throw error;
      return json({ data: data ?? [] });
    }
    if (action === "areas") {
      const { data, error } = await db.from("areas").select("id, name").eq("active", true).order("name", { ascending: true });
      if (error) throw error;
      return json({ data: data ?? [] });
    }
    return json({ error: { code: "NOT_FOUND", message: "This API route does not exist." } }, 404);
  } catch (error) {
    console.error("Neighbourhood Help API request failed", error);
    return json({ error: { code: "SERVICE_UNAVAILABLE", message: "The service is temporarily unavailable." } }, 503);
  }
});
