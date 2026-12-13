import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anon || !service) throw new Error("Missing Supabase function secrets.");
const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "GET" && request.method !== "POST") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }, 405);
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to discuss a service price." } }, 401);
  const { data: session, error: authError } = await auth.auth.getUser(bearer[1].trim());
  if (authError || !session.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
  const actorId = session.user.id;

  if (request.method === "GET") {
    const requestId = new URL(request.url).searchParams.get("requestId");
    if (!uuid(requestId)) return json({ error: { code: "INVALID_REQUEST_ID", message: "Choose a valid service request." } }, 400);
    const { data: row, error: requestError } = await db.from("service_requests")
      .select("id,customer_id,status,payment_state,customer_budget_minor,agreed_price_minor,agreed_currency,price_agreed_at")
      .eq("id", requestId).maybeSingle();
    if (requestError) return json({ error: { code: "PRICE_NEGOTIATION_UNAVAILABLE", message: "Price details could not be loaded." } }, 503);
    if (!row) return json({ error: { code: "REQUEST_NOT_FOUND", message: "This request is not available." } }, 404);
    const isCustomer = row.customer_id === actorId;
    let offerQuery = db.from("request_offers").select("id,request_id,helper_id,expires_at,status")
      .eq("request_id", requestId).eq("status", "offered").gt("expires_at", new Date().toISOString());
    if (!isCustomer) offerQuery = offerQuery.eq("helper_id", actorId);
    const { data: offerRows, error: offersError } = await offerQuery.order("offered_at", { ascending: true });
    if (offersError) return json({ error: { code: "PRICE_OFFERS_UNAVAILABLE", message: "Helper offers could not be loaded." } }, 503);
    if (!isCustomer && !(offerRows ?? []).length) return json({ error: { code: "PRICE_NEGOTIATION_ACCESS_DENIED", message: "This price discussion is not available to your account." } }, 403);
    const helperIds = Array.from(new Set((offerRows ?? []).map((offer: Record<string, any>) => offer.helper_id)));
    const offerIds = (offerRows ?? []).map((offer: Record<string, any>) => offer.id);
    const [profilesResult, proposalsResult] = await Promise.all([
      helperIds.length ? db.from("helper_profiles").select("user_id,public_name").in("user_id", helperIds) : Promise.resolve({ data: [], error: null }),
      offerIds.length ? db.from("request_price_proposals").select("id,request_offer_id,round_no,sender_role,amount_minor,currency,message,status,created_at").in("request_offer_id", offerIds).order("round_no", { ascending: false }) : Promise.resolve({ data: [], error: null }),
    ]);
    if (profilesResult.error || proposalsResult.error) return json({ error: { code: "PRICE_NEGOTIATION_UNAVAILABLE", message: "Price negotiation history could not be loaded." } }, 503);
    const names = new Map((profilesResult.data ?? []).map((profile: Record<string, any>) => [profile.user_id, profile.public_name]));
    const latest = new Map<string, Record<string, any>>();
    for (const proposal of proposalsResult.data ?? []) if (!latest.has(proposal.request_offer_id)) latest.set(proposal.request_offer_id, proposal);
    const offers = (offerRows ?? []).map((offer: Record<string, any>) => ({
      request_offer_id: offer.id, helper_id: offer.helper_id, helper_name: names.get(offer.helper_id) ?? "Verified nearby helper",
      expires_at: offer.expires_at, current_proposal: latest.get(offer.id) ?? null,
    }));
    return json({ data: { request_id: row.id, customer_budget_minor: row.customer_budget_minor,
      agreed_price_minor: row.agreed_price_minor, agreed_currency: String(row.agreed_currency ?? "NGN").trim(),
      price_agreed_at: row.price_agreed_at, offers } });
  }

  let input: Record<string, unknown>;
  try { const raw = await request.text(); if (raw.length > 8192) return json({ error: { code: "PAYLOAD_TOO_LARGE" } }, 413); input = JSON.parse(raw) as Record<string, unknown>; }
  catch { return json({ error: { code: "INVALID_JSON", message: "The request body must be valid JSON." } }, 400); }

  if (input.action === "counter_offer") {
    if (!uuid(input.requestOfferId) || typeof input.amountMinor !== "number" || !Number.isSafeInteger(input.amountMinor)
        || input.amountMinor < 10000 || input.amountMinor > 100000000000
        || (input.message !== undefined && (typeof input.message !== "string" || input.message.trim().length > 240))) {
      return json({ error: { code: "INVALID_PRICE_PROPOSAL", message: "Enter a valid counteroffer of at least ₦100." } }, 400);
    }
    const { data, error } = await db.rpc("submit_request_price_counteroffer", {
      p_actor_id: actorId, p_request_offer_id: input.requestOfferId,
      p_amount_minor: input.amountMinor, p_message: typeof input.message === "string" ? input.message.trim() : "",
    });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("WAITING_FOR_OTHER_SIDE") || message.includes("CUSTOMER_BUDGET_ALREADY_SUBMITTED")) return json({ error: { code: "WAITING_FOR_OTHER_SIDE", message: "Your last price is already sent. Wait for the other person to respond." } }, 409);
      if (message.includes("REQUEST_OFFER_EXPIRED") || message.includes("PRICE_NEGOTIATION_CLOSED")) return json({ error: { code: "PRICE_NEGOTIATION_CLOSED", message: "This request is no longer open for price negotiation." } }, 409);
      if (message.includes("NEGOTIATION_ROUND_LIMIT")) return json({ error: { code: "NEGOTIATION_ROUND_LIMIT", message: "This price discussion has reached its limit. Please contact support." } }, 409);
      if (message.includes("ACCESS_DENIED") || message.includes("VERIFIED_ACCOUNT_REQUIRED")) return json({ error: { code: "PRICE_PROPOSAL_ACCESS_DENIED", message: "Your account cannot change this price offer." } }, 403);
      console.error("Price counteroffer failed", { code: error.code, message });
      return json({ error: { code: "PRICE_PROPOSAL_FAILED", message: "Your counteroffer could not be saved. Please refresh and try again." } }, 409);
    }
    return json({ data });
  }

  if (input.action === "accept_offer") {
    if (!uuid(input.requestOfferId)) return json({ error: { code: "INVALID_REQUEST_OFFER", message: "Choose a valid helper offer." } }, 400);
    const { data, error } = await db.rpc("accept_negotiated_price_offer", {
      p_actor_id: actorId, p_request_offer_id: input.requestOfferId,
    });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("NO_OFFER_FROM_OTHER_SIDE") || message.includes("PRICE_NEGOTIATION_CLOSED") || message.includes("REQUEST_OFFER_EXPIRED")) return json({ error: { code: "PRICE_OFFER_NOT_AVAILABLE", message: "That price offer is no longer available. Refresh the request." } }, 409);
      if (message.includes("PRICE_ACCEPTANCE_ACCESS_DENIED") || message.includes("VERIFIED_ACCOUNT_REQUIRED")) return json({ error: { code: "PRICE_ACCEPTANCE_ACCESS_DENIED", message: "Your account cannot accept this price offer." } }, 403);
      if (message.includes("CUSTOMER_BUDGET_NOT_AVAILABLE")) return json({ error: { code: "CUSTOMER_BUDGET_NOT_AVAILABLE", message: "The customer's opening budget is not available." } }, 409);
      console.error("Negotiated price acceptance failed", { code: error.code, message });
      return json({ error: { code: "PRICE_ACCEPTANCE_FAILED", message: "The price could not be agreed and the job was not assigned. Refresh and try again." } }, 409);
    }
    return json({ data });
  }
  return json({ error: { code: "INVALID_ACTION", message: "Use counter_offer or accept_offer." } }, 400);
});
