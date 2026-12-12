import { createClient } from "npm:@supabase/supabase-js@2";
const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
const headers = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-paystack-signature", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");
const safeEqual = (a: string, b: string) => { if (a.length !== b.length) return false; let diff = 0; for (let i=0;i<a.length;i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i); return diff === 0; };
const admin = url && service ? createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const auth = url && anon ? createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } }) : null;

async function verifyProviderTransaction(reference: string) {
  if (!paystackSecret) throw new Error("PAYSTACK_NOT_CONFIGURED");
  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    method: "GET", headers: { Authorization: `Bearer ${paystackSecret}`, Accept: "application/json" },
  });
  const payload = await response.json().catch(() => null) as { status?: boolean; message?: string; data?: { status?: string; reference?: string; amount?: number; currency?: string; id?: number } } | null;
  if (!response.ok || !payload?.status || !payload.data) throw new Error("PAYSTACK_VERIFY_UNAVAILABLE");
  return payload.data;
}

async function settleVerifiedPayment(intent: { id: string; provider_reference: string; amount_minor: number; currency: string }, verified: { status?: string; reference?: string; amount?: number; currency?: string }, rawForDigest: string) {
  if (!admin) throw new Error("BACKEND_NOT_CONFIGURED");
  if (verified.status !== "success" || verified.reference !== intent.provider_reference) return { status: verified.status ?? "pending" };
  if (Number(verified.amount) !== Number(intent.amount_minor) || String(verified.currency ?? "").toUpperCase() !== String(intent.currency).trim().toUpperCase()) {
    throw new Error("PAYMENT_AMOUNT_OR_CURRENCY_MISMATCH");
  }
  const digest = hex(await crypto.subtle.digest("SHA-256", encoder.encode(rawForDigest)));
  const { data, error } = await admin.rpc("record_paystack_payment_success", {
    p_payment_intent_id: intent.id,
    p_provider_reference: intent.provider_reference,
    p_provider_event_id: `paystack:charge.success:${intent.provider_reference}`,
    p_amount_minor: Number(verified.amount),
    p_currency: String(verified.currency).toUpperCase(),
    p_payload_digest: digest,
  });
  if (error) throw new Error(error.message.includes("MISMATCH") ? "PAYMENT_AMOUNT_OR_CURRENCY_MISMATCH" : "PAYMENT_CONFIRMATION_FAILED");
  return data as { status: string; request_id: string; matching?: unknown };
}

async function handleWebhook(request: Request) {
  if (!paystackSecret || !admin) return json({ error: { code: "PAYSTACK_NOT_CONFIGURED" } }, 503);
  const raw = await request.text();
  const supplied = request.headers.get("x-paystack-signature") ?? "";
  const key = await crypto.subtle.importKey("raw", encoder.encode(paystackSecret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const signature = hex(await crypto.subtle.sign("HMAC", key, encoder.encode(raw)));
  if (!safeEqual(signature, supplied.toLowerCase())) return json({ error: { code: "INVALID_WEBHOOK_SIGNATURE" } }, 401);
  let event: { event?: string; data?: { reference?: string } };
  try { event = JSON.parse(raw); } catch { return json({ error: { code: "INVALID_WEBHOOK_PAYLOAD" } }, 400); }
  if (event.event !== "charge.success" || typeof event.data?.reference !== "string") return json({ received: true, ignored: true });
  const { data: intent, error } = await admin.from("payment_intents")
    .select("id,provider_reference,amount_minor,currency,status")
    .eq("provider", "paystack").eq("provider_reference", event.data.reference).maybeSingle();
  if (error) return json({ error: { code: "PAYMENT_LOOKUP_FAILED" } }, 503);
  if (!intent) return json({ received: true, ignored: true });
  try {
    const verified = await verifyProviderTransaction(intent.provider_reference);
    if (verified.status !== "success") return json({ received: true, pending: true });
    await settleVerifiedPayment(intent, verified, raw);
    return json({ received: true });
  } catch (error) {
    console.error("Paystack webhook settlement failed", error instanceof Error ? error.message : "unknown");
    return json({ error: { code: "WEBHOOK_SETTLEMENT_FAILED" } }, 503);
  }
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return json({ error: { code: "METHOD_NOT_ALLOWED" } }, 405);
  if (request.headers.has("x-paystack-signature")) return handleWebhook(request);
  if (!auth || !admin) return json({ error: { code: "BACKEND_NOT_CONFIGURED" } }, 503);
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to manage your payments." } }, 401);
  const { data: authData, error: authError } = await auth.auth.getUser(bearer[1].trim());
  if (authError || !authData.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
  if (!paystackSecret) return json({ error: { code: "PAYSTACK_NOT_CONFIGURED", message: "Paystack is connected, but the backend payment secret has not been installed." } }, 503);

  let input: Record<string, unknown>;
  try { const raw = await request.text(); if (raw.length > 8192) return json({ error: { code: "PAYLOAD_TOO_LARGE" } }, 413); input = JSON.parse(raw); }
  catch { return json({ error: { code: "INVALID_JSON" } }, 400); }

  if (input.action === "create_checkout") {
    if (typeof input.requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.requestId)) return json({ error: { code: "INVALID_REQUEST_ID", message: "Choose a valid service request." } }, 400);
    const { data: intent, error } = await admin.rpc("create_paystack_payment_intent", { p_customer_id: authData.user.id, p_request_id: input.requestId });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("SERVICE_PRICE_NOT_CONFIGURED")) return json({ error: { code: "SERVICE_PRICE_NOT_CONFIGURED", message: "A service price has not been approved and configured yet. No payment has been created." } }, 409);
      if (message.includes("REQUEST_ALREADY_PAID")) return json({ error: { code: "REQUEST_ALREADY_PAID", message: "This request has already been paid." } }, 409);
      if (message.includes("PAYMENT_REQUEST_NOT_FOUND")) return json({ error: { code: "PAYMENT_REQUEST_NOT_FOUND", message: "This request does not belong to your account." } }, 404);
      if (message.includes("VERIFIED_CUSTOMER_REQUIRED")) return json({ error: { code: "VERIFIED_CUSTOMER_REQUIRED", message: "Verify your email before paying." } }, 403);
      return json({ error: { code: "CHECKOUT_NOT_AVAILABLE", message: "Checkout could not be prepared for this request." } }, 409);
    }
    if (intent.checkout_url) return json({ data: { intent_id: intent.intent_id, authorization_url: intent.checkout_url, amount_minor: intent.amount_minor, currency: intent.currency, reference: intent.provider_reference } });
    const initResponse = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${paystackSecret}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ email: intent.customer_email, amount: Number(intent.amount_minor), currency: String(intent.currency).trim().toUpperCase(), reference: intent.provider_reference, metadata: { payment_intent_id: intent.intent_id, request_id: intent.request_id } }),
    });
    const init = await initResponse.json().catch(() => null) as { status?: boolean; data?: { authorization_url?: string; reference?: string } } | null;
    if (!initResponse.ok || !init?.status || !init.data?.authorization_url || init.data.reference !== intent.provider_reference) {
      await admin.from("payment_intents").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", intent.intent_id).eq("status", "created");
      return json({ error: { code: "PAYSTACK_INITIALIZATION_FAILED", message: "Paystack could not start checkout. No payment has been confirmed." } }, 502);
    }
    const { error: updateError } = await admin.from("payment_intents").update({ status: "requires_action", checkout_url: init.data.authorization_url, updated_at: new Date().toISOString() }).eq("id", intent.intent_id).eq("provider", "paystack");
    if (updateError) return json({ error: { code: "CHECKOUT_SAVE_FAILED", message: "Checkout was started, but its secure session could not be saved. Contact support before retrying." } }, 503);
    return json({ data: { intent_id: intent.intent_id, authorization_url: init.data.authorization_url, amount_minor: intent.amount_minor, currency: intent.currency, reference: intent.provider_reference } }, 201);
  }

  if (input.action === "verify") {
    if (typeof input.paymentIntentId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.paymentIntentId)) return json({ error: { code: "INVALID_PAYMENT_INTENT_ID" } }, 400);
    const { data: intent, error } = await admin.from("payment_intents")
      .select("id,request_id,provider_reference,amount_minor,currency,status")
      .eq("id", input.paymentIntentId).eq("customer_id", authData.user.id).eq("provider", "paystack").maybeSingle();
    if (error || !intent) return json({ error: { code: "PAYMENT_INTENT_NOT_FOUND", message: "The payment could not be found for your account." } }, 404);
    if (intent.status === "captured") return json({ data: { status: "captured", request_id: intent.request_id } });
    if (!intent.provider_reference) return json({ error: { code: "PAYMENT_REFERENCE_MISSING" } }, 409);
    let verified;
    try { verified = await verifyProviderTransaction(intent.provider_reference); }
    catch { return json({ error: { code: "PAYSTACK_VERIFY_UNAVAILABLE", message: "Paystack could not be reached to verify this payment. Please try again." } }, 503); }
    if (verified.status !== "success") {
      if (verified.status === "failed" || verified.status === "abandoned") await admin.from("payment_intents").update({ status: verified.status === "failed" ? "failed" : "cancelled", updated_at: new Date().toISOString() }).eq("id", intent.id);
      return json({ data: { status: verified.status ?? "pending", request_id: intent.request_id } });
    }
    try {
      const result = await settleVerifiedPayment(intent, verified, JSON.stringify(verified));
      return json({ data: { ...result, request_id: intent.request_id } });
    } catch (error) {
      return json({ error: { code: error instanceof Error ? error.message : "PAYMENT_CONFIRMATION_FAILED", message: "The payment could not be verified against the exact amount and currency. Contact support before retrying." } }, 409);
    }
  }
  return json({ error: { code: "INVALID_ACTION", message: "Use create_checkout or verify." } }, 400);
});
