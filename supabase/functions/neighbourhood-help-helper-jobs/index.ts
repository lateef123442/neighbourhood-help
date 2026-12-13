import { createClient } from "npm:@supabase/supabase-js@2";
const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anon || !service) throw new Error("Missing Supabase function secrets.");
const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
async function hashCode(code: string) { const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)); return Array.from(new Uint8Array(h)).map((v) => v.toString(16).padStart(2, "0")).join(""); }
Deno.serve(async (req: Request) => {
 if (req.method === "OPTIONS") return new Response("ok", { headers });
 if (req.method !== "GET" && req.method !== "POST") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }, 405);
 const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.get("Authorization") ?? "");
 if (!bearer) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to access helper jobs." } }, 401);
 const { data: session, error: authError } = await auth.auth.getUser(bearer[1].trim());
 if (authError || !session.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
 const helperId = session.user.id;
 if (req.method === "GET") {
   const { data, error } = await db.rpc("get_helper_work", { p_helper_id: helperId });
   if (error) return json({ error: { code: error.message?.includes("HELPER_NOT_VERIFIED") ? "HELPER_NOT_VERIFIED" : "HELPER_WORK_UNAVAILABLE", message: error.message?.includes("HELPER_NOT_VERIFIED") ? "Identity review and phone verification are required before job access." : "Helper jobs could not be loaded." } }, error.message?.includes("HELPER_NOT_VERIFIED") ? 403 : 503);
   const payload = (data && typeof data === "object") ? data as Record<string, any> : {};
   const offers = Array.isArray(payload.offers) ? payload.offers : [];
   const offerIds = offers.map((offer: Record<string, any>) => offer.offer_id).filter((id: unknown) => typeof id === "string");
   const jobs = Array.isArray(payload.jobs) ? payload.jobs : [];
   const requestIds = Array.from(new Set([...offers, ...jobs].map((item: Record<string, any>) => item.request_id).filter((id: unknown) => typeof id === "string")));
   const budgetByRequest = new Map<string, { budget: number | null; agreed: number | null; currency: string }>();
   if (requestIds.length) {
     const { data: requests, error: requestError } = await db.from("service_requests")
       .select("id,customer_budget_minor,agreed_price_minor,agreed_currency").in("id", requestIds);
     if (requestError) return json({ error: { code: "PRICE_OFFERS_UNAVAILABLE", message: "Customer budgets could not be loaded. Please refresh." } }, 503);
     for (const row of requests ?? []) budgetByRequest.set(row.id, { budget: row.customer_budget_minor ?? null, agreed: row.agreed_price_minor ?? null, currency: String(row.agreed_currency ?? "NGN").trim() });
   }
   const latestByOffer = new Map<string, Record<string, any>>();
   if (offerIds.length) {
     const { data: proposals, error: proposalError } = await db.from("request_price_proposals")
       .select("id,request_offer_id,round_no,sender_role,amount_minor,currency,message,status,created_at")
       .in("request_offer_id", offerIds).order("round_no", { ascending: false });
     if (proposalError) return json({ error: { code: "PRICE_OFFERS_UNAVAILABLE", message: "Price negotiation details could not be loaded. Please refresh." } }, 503);
     for (const proposal of proposals ?? []) if (!latestByOffer.has(proposal.request_offer_id)) latestByOffer.set(proposal.request_offer_id, proposal);
   }
   const enrichedOffers = offers.map((offer: Record<string, any>) => {
     const proposal = latestByOffer.get(offer.offer_id) ?? null;
     const price = budgetByRequest.get(offer.request_id);
     return { ...offer, customer_budget_minor: price?.budget ?? null,
       current_offer_minor: proposal?.amount_minor ?? price?.budget ?? null,
       current_offer_by: proposal?.sender_role ?? "customer",
       current_offer_message: proposal?.message ?? null };
   });
   const enrichedJobs = jobs.map((job: Record<string, any>) => {
     const price = budgetByRequest.get(job.request_id);
     return { ...job, agreed_price_minor: price?.agreed ?? null, agreed_currency: price?.currency ?? "NGN" };
   });
   return json({ data: { ...payload, offers: enrichedOffers, jobs: enrichedJobs } });
 }
 let input: Record<string, unknown>;
 try { const raw = await req.text(); if (raw.length > 8192) return json({ error: { code: "PAYLOAD_TOO_LARGE", message: "The request is too large." } }, 413); input = JSON.parse(raw) as Record<string, unknown>; }
 catch { return json({ error: { code: "INVALID_JSON", message: "The request body must be valid JSON." } }, 400); }
 if (input.action === "location_heartbeat") {
   const latitude = input.latitude;
   const longitude = input.longitude;
   if (typeof latitude !== "number" || typeof longitude !== "number"
       || !Number.isFinite(latitude) || !Number.isFinite(longitude)
       || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
     return json({ error: { code: "INVALID_HELPER_LOCATION", message: "The GPS coordinates are invalid." } }, 400);
   }
   const { data, error } = await db.rpc("update_helper_location_heartbeat", {
     p_helper_id: helperId, p_latitude: latitude, p_longitude: longitude,
   });
   if (error) {
     const message = error.message ?? "";
     const notReady = message.includes("HELPER_NOT_VERIFIED") || message.includes("HELPER_ACCESS_REQUIRED");
     return json({ error: { code: notReady ? "HELPER_NOT_VERIFIED" : "LOCATION_HEARTBEAT_FAILED",
       message: notReady ? "Helper verification is required to update your location." : "Your live location could not be refreshed." } }, notReady ? 403 : 409);
   }
   return json({ data });
 }
 if (input.action === "set_availability") {
   if (typeof input.available !== "boolean") return json({ error: { code: "INVALID_AVAILABILITY", message: "Choose online or offline." } }, 400);
   const latitude = input.latitude;
   const longitude = input.longitude;
   if (input.available && (typeof latitude !== "number" || typeof longitude !== "number" || !Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180)) {
     return json({ error: { code: "LOCATION_REQUIRED", message: "Allow location access before going online." } }, 400);
   }
   const { data, error } = await db.rpc("set_helper_availability", {
     p_helper_id: helperId,
     p_available: input.available,
     p_latitude: input.available ? latitude : null,
     p_longitude: input.available ? longitude : null,
   });
   if (error) {
     const message = error.message ?? "";
     const notVerified = message.includes("HELPER_NOT_VERIFIED") || message.includes("HELPER_ACCESS_REQUIRED");
     return json({ error: { code: notVerified ? "HELPER_NOT_VERIFIED" : "AVAILABILITY_UPDATE_FAILED", message: notVerified ? "Your identity, profile and phone checks must be approved before you can go online." : "Your availability could not be updated. Refresh and try again." } }, notVerified ? 403 : 409);
   }
   return json({ data });
 }
 if (input.action === "respond_offer") {
   if (!uuid(input.offerId) || typeof input.accept !== "boolean") return json({ error: { code: "INVALID_OFFER_RESPONSE", message: "Provide an offer ID and accept/decline choice." } }, 400);
   const { data, error } = await db.rpc("respond_to_helper_offer", { p_helper_id: helperId, p_offer_id: input.offerId, p_accept: input.accept });
   if (error) return json({ error: { code: "OFFER_RESPONSE_FAILED", message: error.message?.includes("HELPER_NOT_AVAILABLE") ? "Your helper profile is not available." : "This offer could not be accepted or declined." } }, 409);
   if (data?.success === false) return json({ error: { code: data.code, message: data.code === "OFFER_EXPIRED" ? "This offer has expired." : "This request is no longer available." } }, 409);
   return json({ data });
 }
 if (input.action === "update_job_status") {
   if (!uuid(input.requestId) || !["on_the_way", "in_progress", "awaiting_confirmation"].includes(String(input.nextStatus))) return json({ error: { code: "INVALID_JOB_STATUS", message: "Choose a valid job stage." } }, 400);
   const { data, error } = await db.rpc("update_helper_assignment_status", { p_helper_id: helperId, p_request_id: input.requestId, p_next_status: input.nextStatus });
   if (error) return json({ error: { code: "JOB_STATUS_UPDATE_FAILED", message: error.message?.includes("INVALID_JOB_STATUS_TRANSITION") ? "That job stage change is not allowed." : "Could not update this assigned job." } }, 409);
   return json({ data });
 }
 if (input.action === "confirm_completion") {
   const code = typeof input.code === "string" ? input.code.trim() : "";
   if (!uuid(input.requestId) || !/^\d{6}$/.test(code)) return json({ error: { code: "INVALID_COMPLETION_CODE", message: "Enter the customer's six-digit code." } }, 400);
   const tokenHash = await hashCode(code);
   const { data, error } = await db.rpc("confirm_service_completion", { p_helper_id: helperId, p_request_id: input.requestId, p_token_hash: tokenHash });
   if (error) return json({ error: { code: "COMPLETION_CONFIRMATION_FAILED", message: "Could not confirm this job." } }, 409);
   if (data?.success === false) return json({ error: { code: data.code, message: data.code === "COMPLETION_CODE_EXPIRED" ? "The customer's code expired. Ask them to generate a new code." : "That code is incorrect." } }, 400);
   return json({ data });
 }
 return json({ error: { code: "INVALID_ACTION", message: "Use respond_offer, update_job_status or confirm_completion." } }, 400);
});