import { createClient } from "npm:@supabase/supabase-js@2";
import { verifyPaystackWebhookSignature } from "./webhook.ts";
const url = Deno.env.get("SUPABASE_URL");
const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
const paystackWebhookSecret = Deno.env.get("PAYSTACK_WEBHOOK_SECRET");
const headers = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, paystack-signature, x-paystack-signature", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");
const admin = url && service ? createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const auth = url && anon ? createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } }) : null;

async function verifyProviderTransaction(reference: string) {
  if (!paystackSecret) throw new Error("PAYSTACK_NOT_CONFIGURED");
  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    method: "GET", headers: { Authorization: `Bearer ${paystackSecret}`, Accept: "application/json" },
  });
  const payload = await response.json().catch(() => null) as { status?: boolean; message?: string; data?: { status?: string; reference?: string; amount?: number; currency?: string; id?: number } } | null;
  if (response.status === 404 || (response.status === 400 && /reference.*not found/i.test(payload?.message ?? ""))) {
    throw new Error("PAYSTACK_REFERENCE_NOT_FOUND");
  }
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
  if (raw.length > 1_000_000) return json({ error: { code: "WEBHOOK_PAYLOAD_TOO_LARGE" } }, 413);
  const verification = await verifyPaystackWebhookSignature({
    rawBody: raw,
    legacySignature: request.headers.get("x-paystack-signature"),
    modernSignature: request.headers.get("paystack-signature"),
    apiSecret: paystackSecret,
    webhookSecret: paystackWebhookSecret,
  });
  if (!verification.valid) {
    if (verification.reason === "WEBHOOK_SECRET_NOT_CONFIGURED") {
      return json({ error: { code: "PAYSTACK_WEBHOOK_SECRET_NOT_CONFIGURED" } }, 503);
    }
    return json({ error: { code: "INVALID_WEBHOOK_SIGNATURE" } }, 401);
  }
  let event: { event?: string; data?: { reference?: string; id?: string | number; transfer_code?: string } };
  try { event = JSON.parse(raw); } catch { return json({ error: { code: "INVALID_WEBHOOK_PAYLOAD" } }, 400); }

  if (["transfer.success", "transfer.failed", "transfer.reversed"].includes(event.event ?? "")) {
    const reference = event.data?.reference;
    if (typeof reference !== "string") return json({ error: { code: "INVALID_TRANSFER_WEBHOOK" } }, 400);
    const digest = hex(await crypto.subtle.digest("SHA-256", encoder.encode(raw)));
    const providerEventId = `${event.event}:${String(event.data?.id ?? reference)}`;
    const { error } = await admin.rpc("record_helper_transfer_event", {
      p_provider_event_id: providerEventId,
      p_provider_reference: reference,
      p_event_type: event.event,
      p_payload_digest: digest,
      p_transfer_code: typeof event.data?.transfer_code === "string" ? event.data.transfer_code : null,
    });
    if (error) {
      console.error("Paystack transfer webhook settlement failed", error.message);
      return json({ error: { code: "TRANSFER_WEBHOOK_SETTLEMENT_FAILED" } }, 503);
    }
    return json({ received: true });
  }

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
  if (request.headers.has("paystack-signature") || request.headers.has("x-paystack-signature")) return handleWebhook(request);
  if (!auth || !admin) return json({ error: { code: "BACKEND_NOT_CONFIGURED" } }, 503);
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to manage your payments." } }, 401);
  const { data: authData, error: authError } = await auth.auth.getUser(bearer[1].trim());
  if (authError || !authData.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
  let input: Record<string, unknown>;
  try { const raw = await request.text(); if (raw.length > 8192) return json({ error: { code: "PAYLOAD_TOO_LARGE" } }, 413); input = JSON.parse(raw); }
  catch { return json({ error: { code: "INVALID_JSON" } }, 400); }

  if (input.action === "quote") {
    if (typeof input.requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.requestId)) return json({ error: { code: "INVALID_REQUEST_ID", message: "Choose a valid service request." } }, 400);
    const { data: requestRow, error: requestError } = await admin.from("service_requests")
      .select("id,service_id,task_title,status,payment_state")
      .eq("id", input.requestId).eq("customer_id", authData.user.id).maybeSingle();
    if (requestError) return json({ error: { code: "QUOTE_LOOKUP_FAILED", message: "Your service total could not be loaded. Please try again." } }, 503);
    if (!requestRow) return json({ error: { code: "PAYMENT_REQUEST_NOT_FOUND", message: "This request does not belong to your account." } }, 404);
    const { data: service } = await admin.from("services").select("name").eq("id", requestRow.service_id).maybeSingle();
    const { data: latestIntent, error: intentError } = await admin.from("payment_intents")
      .select("id,service_pricing_id,provider_reference,amount_minor,currency,status,checkout_url,paid_at,created_at")
      .eq("request_id", requestRow.id).eq("customer_id", authData.user.id).eq("provider", "paystack")
      .in("status", ["captured", "created", "requires_action"])
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (intentError) return json({ error: { code: "PAYMENT_HISTORY_UNAVAILABLE", message: "Your payment status could not be loaded. Please refresh." } }, 503);
    if (requestRow.payment_state === "paid" || latestIntent?.status === "captured") {
      return json({ data: { status: "paid", request_id: requestRow.id, service_name: service?.name ?? requestRow.task_title,
        intent_id: latestIntent?.id ?? null, amount_minor: latestIntent?.amount_minor ?? null,
        currency: latestIntent?.currency ? String(latestIntent.currency).trim() : null,
        reference: latestIntent?.provider_reference ?? null, paid_at: latestIntent?.paid_at ?? null } });
    }
    if (requestRow.payment_state === "refund_pending") return json({ data: { status: "refund_pending", request_id: requestRow.id, service_name: service?.name ?? requestRow.task_title,
      intent_id: latestIntent?.id ?? null, amount_minor: latestIntent?.amount_minor ?? null,
      currency: latestIntent?.currency ? String(latestIntent.currency).trim() : null, reference: latestIntent?.provider_reference ?? null } });
    if (requestRow.payment_state === "not_required") return json({ data: { status: "no_payment_required", request_id: requestRow.id, service_name: service?.name ?? requestRow.task_title } });
    // Checkout is only offered after helper completion is confirmed by the customer.
    if (requestRow.status !== "completed" || requestRow.payment_state !== "unpaid") return json({ error: { code: "REQUEST_NOT_PAYABLE", message: "This request is no longer awaiting payment." } }, 409);
    if (latestIntent && ["created", "requires_action"].includes(latestIntent.status)) {
      return json({ data: { status: latestIntent.checkout_url ? "payment_pending" : "initializing", request_id: requestRow.id,
        service_name: service?.name ?? requestRow.task_title, pricing_id: latestIntent.service_pricing_id,
        intent_id: latestIntent.id, amount_minor: latestIntent.amount_minor,
        currency: String(latestIntent.currency).trim(), reference: latestIntent.provider_reference,
        authorization_url: latestIntent.checkout_url ?? null } });
    }
    const { data: pendingQuote, error: quoteError } = await admin.from("service_quotes")
      .select("id,scope_description,labour_minor,materials_minor,transport_minor,platform_fee_minor,total_minor,currency,status,expires_at")
      .eq("request_id", requestRow.id).eq("customer_id", authData.user.id).eq("status", "pending_customer_approval")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (quoteError) return json({ error: { code: "QUOTE_LOOKUP_FAILED", message: "Your service estimate could not be loaded. Please try again." } }, 503);
    if (pendingQuote && new Date(pendingQuote.expires_at).getTime() > Date.now()) {
      return json({ data: { status: "quote_pending", request_id: requestRow.id, service_name: service?.name ?? requestRow.task_title,
        quote: { id: pendingQuote.id, scope_description: pendingQuote.scope_description, labour_minor: pendingQuote.labour_minor,
          materials_minor: pendingQuote.materials_minor, transport_minor: pendingQuote.transport_minor, platform_fee_minor: pendingQuote.platform_fee_minor,
          total_minor: pendingQuote.total_minor, currency: String(pendingQuote.currency).trim(), expires_at: pendingQuote.expires_at } } });
    }
    if (pendingQuote) await admin.from("service_quotes").update({ status: "expired", updated_at: new Date().toISOString() }).eq("id", pendingQuote.id).eq("status", "pending_customer_approval");
    let { data: price, error: priceError } = await admin.from("service_pricing")
      .select("id,amount_minor,currency,updated_at").eq("service_id", requestRow.service_id).eq("request_id", requestRow.id).eq("active", true).maybeSingle();
    if (!price && !priceError) {
      const globalPrice = await admin.from("service_pricing").select("id,amount_minor,currency,updated_at")
        .eq("service_id", requestRow.service_id).is("request_id", null).eq("active", true).maybeSingle();
      price = globalPrice.data;
      priceError = globalPrice.error;
    }
    if (priceError) return json({ error: { code: "PRICE_LOOKUP_FAILED", message: "The service total could not be loaded. Please try again." } }, 503);
    if (!price) return json({ data: { status: "not_configured", request_id: requestRow.id, service_name: service?.name ?? requestRow.task_title,
      message: "A final price is not available yet. Please contact support for an estimate. No payment has been started." } });
    return json({ data: { status: "ready", request_id: requestRow.id, service_name: service?.name ?? requestRow.task_title,
      pricing_id: price.id, amount_minor: price.amount_minor, currency: String(price.currency).trim(), price_updated_at: price.updated_at } });

  }

  if (input.action === "respond_quote") {
    if (typeof input.quoteId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.quoteId) || !["approved", "rejected"].includes(String(input.decision))) {
      return json({ error: { code: "INVALID_QUOTE_DECISION", message: "Choose whether to approve or reject this estimate." } }, 400);
    }
    const { data: result, error } = await admin.rpc("customer_respond_service_quote", {
      p_customer_id: authData.user.id, p_quote_id: input.quoteId, p_decision: input.decision,
    });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("SERVICE_QUOTE_NOT_FOUND")) return json({ error: { code: "QUOTE_NOT_FOUND", message: "This estimate is not available on your account." } }, 404);
      if (message.includes("EXPIRED")) return json({ error: { code: "QUOTE_EXPIRED", message: "This estimate has expired. Please request an updated estimate." } }, 409);
      if (message.includes("NOT_PENDING") || message.includes("NOT_PAYABLE")) return json({ error: { code: "QUOTE_STATE_CHANGED", message: "This estimate can no longer be changed. Refresh your request." } }, 409);
      console.error("Quote decision failed", { code: error.code, message: error.message });
      return json({ error: { code: "QUOTE_DECISION_FAILED", message: "Your decision could not be saved. Please try again." } }, 503);
    }
    return json({ data: result });
  }

  if (input.action === "create_checkout") {
    if (!paystackSecret) return json({ error: { code: "PAYSTACK_NOT_CONFIGURED", message: "Paystack is selected, but its private server key still needs to be installed. No payment has been taken." } }, 503);
    if (typeof input.requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.requestId)) return json({ error: { code: "INVALID_REQUEST_ID", message: "Choose a valid service request." } }, 400);
    if (typeof input.pricingId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.pricingId)) return json({ error: { code: "PRICE_CONFIRMATION_REQUIRED", message: "Refresh the service total and confirm the displayed price before paying." } }, 400);
    const { data: intent, error } = await admin.rpc("create_paystack_payment_intent", {
      p_customer_id: authData.user.id, p_request_id: input.requestId, p_service_pricing_id: input.pricingId,
    });
    if (error) {
      const message = error.message ?? "";
      if (message.includes("SERVICE_PRICE_CHANGED")) return json({ error: { code: "SERVICE_PRICE_CHANGED", message: "The service price has changed. Refresh the total and confirm the new amount before paying." } }, 409);
      if (message.includes("REQUEST_ALREADY_PAID")) return json({ error: { code: "REQUEST_ALREADY_PAID", message: "This request is already paid. You will not be charged again." } }, 409);
      if (message.includes("SERVICE_PRICE_NOT_CONFIGURED")) return json({ error: { code: "SERVICE_PRICE_NOT_CONFIGURED", message: "A service price has not been approved yet. No payment has been created." } }, 409);
      if (message.includes("PAYMENT_REQUEST_NOT_FOUND")) return json({ error: { code: "PAYMENT_REQUEST_NOT_FOUND", message: "This request does not belong to your account." } }, 404);
      if (message.includes("VERIFIED_CUSTOMER_REQUIRED")) return json({ error: { code: "VERIFIED_CUSTOMER_REQUIRED", message: "Verify your email before paying." } }, 403);
      if (message.includes("REQUEST_NOT_PAYABLE")) return json({ error: { code: "REQUEST_NOT_PAYABLE", message: "This request is no longer awaiting payment." } }, 409);
      return json({ error: { code: "CHECKOUT_NOT_AVAILABLE", message: "Checkout could not be prepared. Your request has not been charged." } }, 409);
    }

    if (intent.payment_status === "captured") return json({ data: { status: "captured", intent_id: intent.intent_id,
      request_id: intent.request_id, amount_minor: intent.amount_minor, currency: intent.currency,
      reference: intent.provider_reference } });
    if (intent.checkout_url) return json({ data: { status: "ready", intent_id: intent.intent_id, request_id: intent.request_id,
      authorization_url: intent.checkout_url, amount_minor: intent.amount_minor, currency: intent.currency,
      reference: intent.provider_reference } });
    if (!intent.initialize_required) return json({ data: { status: "initializing", intent_id: intent.intent_id,
      request_id: intent.request_id, amount_minor: intent.amount_minor, currency: intent.currency,
      reference: intent.provider_reference } }, 202);

    if (intent.recovery_required) {
      try {
        const verified = await verifyProviderTransaction(intent.provider_reference);
        if (verified.status === "success") {
          const settled = await settleVerifiedPayment(intent, verified, JSON.stringify(verified));
          return json({ data: { ...settled, status: settled.status, intent_id: intent.intent_id,
            request_id: intent.request_id, amount_minor: intent.amount_minor, currency: intent.currency,
            reference: intent.provider_reference } });
        }
        if (verified.status === "failed" || verified.status === "abandoned") {
          const nextStatus = verified.status === "failed" ? "failed" : "cancelled";
          await admin.from("payment_intents").update({ status: nextStatus, checkout_initializing_at: null, updated_at: new Date().toISOString() }).eq("id", intent.intent_id).eq("status", "created");
          return json({ data: { status: verified.status, intent_id: intent.intent_id,
            request_id: intent.request_id, amount_minor: intent.amount_minor, currency: intent.currency,
            reference: intent.provider_reference } });
        }
        // A pending transaction must never be initialized again. The same provider
        // reference is checked again later; the customer is told not to pay twice.
        return json({ data: { status: "payment_pending", intent_id: intent.intent_id,
          request_id: intent.request_id, amount_minor: intent.amount_minor, currency: intent.currency,
          reference: intent.provider_reference } }, 202);
      } catch (error) {
        if (!(error instanceof Error) || error.message !== "PAYSTACK_REFERENCE_NOT_FOUND") {
          return json({ error: { code: "PAYMENT_STATUS_UNCERTAIN", message: "We are checking the earlier checkout before starting another one. Do not pay again. Refresh the payment status shortly." } }, 503);
        }
        // A definitive provider 404 means this reference has no transaction. It is
        // safe to initialize that same reference; never generate a second reference.
      }
    }

    let initResponse: Response;
    try {
      initResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: `Bearer ${paystackSecret}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email: intent.customer_email, amount: Number(intent.amount_minor),
          currency: String(intent.currency).trim().toUpperCase(), reference: intent.provider_reference,
          metadata: { payment_intent_id: intent.intent_id, request_id: intent.request_id } }),
      });
    } catch {
      // The provider call may have completed even though the connection timed out.
      // Keep the initialization lease; a retry first verifies this same reference.
      return json({ error: { code: "PAYSTACK_INITIALIZATION_UNCERTAIN", message: "Paystack did not return a clear response. We will check this same payment reference before trying again. Do not pay again yet." } }, 503);
    }
    const init = await initResponse.json().catch(() => null) as { status?: boolean; message?: string; data?: { authorization_url?: string; reference?: string } } | null;
    if (!initResponse.ok || !init?.status || !init.data?.authorization_url || init.data.reference !== intent.provider_reference) {
      const providerMessage = String(init?.message ?? "").toLowerCase();
      const providerBody = JSON.stringify(init ?? {}).toLowerCase();
      const duplicateReference =
        (providerMessage.includes("duplicate") && (providerMessage.includes("reference") || providerMessage.includes("charge"))) ||
        (providerBody.includes("duplicate") && (providerBody.includes("reference") || providerBody.includes("charge")));

      // A duplicate-reference response can mean Paystack already accepted the
      // original initialization. Never mark that intent failed or create a new
      // reference until the existing reference has been checked with Paystack.
      if (duplicateReference || initResponse.status >= 500) {
        try {
          const existing = await verifyProviderTransaction(intent.provider_reference);
          if (existing.status === "success") {
            const settled = await settleVerifiedPayment(intent, existing, JSON.stringify(existing));
            return json({ data: { ...settled, intent_id: intent.intent_id, request_id: intent.request_id,
              amount_minor: intent.amount_minor, currency: intent.currency, reference: intent.provider_reference } });
          }
          if (existing.status === "failed" || existing.status === "abandoned") {
            const finalStatus = existing.status === "failed" ? "failed" : "cancelled";
            await admin.from("payment_intents").update({ status: finalStatus, checkout_initializing_at: null, updated_at: new Date().toISOString() })
              .eq("id", intent.intent_id).eq("status", "created");
            return json({ data: { status: existing.status, intent_id: intent.intent_id, request_id: intent.request_id,
              amount_minor: intent.amount_minor, currency: intent.currency, reference: intent.provider_reference } });
          }
          // pending/ongoing/processing/queued or any unknown non-terminal state
          // stays on the same intent and reference. Customer must not pay again.
          return json({ data: { status: "payment_pending", intent_id: intent.intent_id, request_id: intent.request_id,
            amount_minor: intent.amount_minor, currency: intent.currency, reference: intent.provider_reference,
            message: "Paystack has a record for this reference. We are checking its final status; do not pay again." } }, 202);
        } catch (verifyError) {
          // Even a failed verify call is not proof the provider did not create a
          // transaction. Keep the lease and require a later status check.
          console.error("Ambiguous Paystack initialization needs reconciliation", {
            intentId: intent.intent_id,
            duplicateReference,
            verifyCode: verifyError instanceof Error ? verifyError.message : "unknown",
          });
          return json({ error: { code: "PAYMENT_STATUS_UNCERTAIN", message: "Paystack may already have this checkout. We are checking the same reference before doing anything else. Do not pay again; refresh the payment status shortly." } }, 503);
        }
      }

      // Only a clear, non-duplicate provider rejection reaches this branch.
      await admin.from("payment_intents").update({ status: "failed", checkout_initializing_at: null, updated_at: new Date().toISOString() })
        .eq("id", intent.intent_id).eq("status", "created");
      return json({ error: { code: "PAYSTACK_INITIALIZATION_FAILED", message: "Paystack rejected this checkout. No successful payment was confirmed. Refresh the price and try again." } }, 502);
    }
    const { data: saved, error: updateError } = await admin.from("payment_intents")
      .update({ status: "requires_action", checkout_url: init.data.authorization_url, checkout_initializing_at: null, updated_at: new Date().toISOString() })
      .eq("id", intent.intent_id).eq("provider", "paystack").eq("checkout_initializing_at", intent.initializing_at)
      .is("checkout_url", null).select("id").maybeSingle();
    if (updateError) {
      // The signed provider URL can still be used; the webhook can settle against
      // the already-created payment intent and stable provider reference.
      console.error("Checkout URL persistence failed", { intentId: intent.intent_id, code: updateError.code });
    }
    if (!saved && !updateError) {
      const { data: current } = await admin.from("payment_intents").select("checkout_url,status")
        .eq("id", intent.intent_id).maybeSingle();
      if (current?.checkout_url) return json({ data: { status: "ready", intent_id: intent.intent_id,
        request_id: intent.request_id, authorization_url: current.checkout_url, amount_minor: intent.amount_minor,
        currency: intent.currency, reference: intent.provider_reference } });
      return json({ data: { status: "initializing", intent_id: intent.intent_id,
        request_id: intent.request_id, amount_minor: intent.amount_minor, currency: intent.currency,
        reference: intent.provider_reference } }, 202);
    }
    return json({ data: { status: "ready", intent_id: intent.intent_id, request_id: intent.request_id,
      authorization_url: init.data.authorization_url, amount_minor: intent.amount_minor,
      currency: intent.currency, reference: intent.provider_reference } }, 201);
  }

  if (input.action === "verify") {
    if (typeof input.paymentIntentId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.paymentIntentId)) return json({ error: { code: "INVALID_PAYMENT_INTENT_ID" } }, 400);
    const { data: intent, error } = await admin.from("payment_intents")
      .select("id,request_id,provider_reference,amount_minor,currency,status,paid_at")
      .eq("id", input.paymentIntentId).eq("customer_id", authData.user.id).eq("provider", "paystack").maybeSingle();
    if (error || !intent) return json({ error: { code: "PAYMENT_INTENT_NOT_FOUND", message: "The payment could not be found for your account." } }, 404);
    if (intent.status === "captured") return json({ data: { status: "captured", request_id: intent.request_id, intent_id: intent.id, amount_minor: intent.amount_minor, currency: String(intent.currency).trim(), reference: intent.provider_reference } });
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
