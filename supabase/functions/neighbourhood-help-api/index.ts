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
      const [{ data: serviceRows, error: serviceError }, { data: priceRows, error: priceError }] = await Promise.all([
        db.from("services").select("id, name, description, icon").eq("active", true).order("name", { ascending: true }),
        db.from("service_pricing").select("service_id, amount_minor, currency").is("request_id", null).eq("active", true),
      ]);
      if (serviceError || priceError) throw serviceError ?? priceError;
      const prices = new Map((priceRows ?? []).map((price: { service_id: string; amount_minor: number; currency: string }) => [price.service_id, price]));
      return json({ data: (serviceRows ?? []).map((service: { id: string; name: string; description: string; icon: string }) => {
        const price = prices.get(service.id);
        return { ...service, amount_minor: price?.amount_minor ?? null, currency: price ? String(price.currency).trim() : null };
      }) });
    }
    if (action === "areas") {
      const { data, error } = await db.from("areas").select("id, name").eq("active", true).order("name", { ascending: true });
      if (error) throw error;
      return json({ data: data ?? [] });
    }

    if (action === "support_contact") {
      const { data, error } = await db.from("app_settings").select("setting_value").eq("setting_key", "support_contact").maybeSingle();
      if (error) throw error;
      const phone = data?.setting_value?.phone_e164 ?? null;
      return json({ data: { phone_e164: typeof phone === "string" && /^\+[1-9][0-9]{7,14}$/.test(phone) ? phone : null } });
    }
    return json({ error: { code: "NOT_FOUND", message: "This API route does not exist." } }, 404);
  } catch (error) {
    console.error("Neighbourhood Help API request failed", error);
    return json({ error: { code: "SERVICE_UNAVAILABLE", message: "The service is temporarily unavailable." } }, 503);
  }
});
