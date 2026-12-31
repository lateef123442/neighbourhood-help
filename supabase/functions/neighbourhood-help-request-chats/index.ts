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
const activeRequest = (status: string) => ["matching","assigned","on_the_way","in_progress","awaiting_confirmation"].includes(status);

async function profileName(userId: string, role: "customer" | "helper") {
  if (role === "helper") {
    const { data } = await db.from("helper_profiles").select("public_name").eq("user_id", userId).maybeSingle();
    if (data?.public_name) return data.public_name;
  }
  const { data } = await db.from("users").select("email").eq("id", userId).maybeSingle();
  return typeof data?.email === "string" ? data.email.split("@")[0] : (role === "helper" ? "Verified helper" : "Neighbour");
}

async function chatSummary(chat: Record<string, any>, actorId: string) {
  const [{ data: request }, { data: latest }] = await Promise.all([
    db.from("service_requests").select("id,task_title,service_id,status,agreed_price_minor,agreed_currency").eq("id",chat.request_id).maybeSingle(),
    db.from("request_chat_messages").select("id,body,message_type,created_at,sender_id,metadata").eq("chat_id",chat.id).order("created_at",{ascending:false}).limit(1).maybeSingle(),
  ]);
  const actorIsCustomer = chat.customer_id === actorId;
  const counterpartId = actorIsCustomer ? chat.helper_id : chat.customer_id;
  const counterpartRole = actorIsCustomer ? "helper" : "customer";
  const counterpartName = await profileName(counterpartId,counterpartRole);
  return {
    chat_id: chat.id, request_id: chat.request_id, request_offer_id: chat.request_offer_id,
    task_title: request?.task_title ?? "Service request", service_id: request?.service_id ?? "",
    counterpart_name: counterpartName, counterpart_role: counterpartRole,
    request_status: request?.status ?? "unknown", agreed_price_minor: request?.agreed_price_minor ?? null,
    agreed_currency: String(request?.agreed_currency ?? "NGN").trim(),
    last_message: latest?.body ?? "Start the conversation with your helper.",
    last_message_type: latest?.message_type ?? "system", last_message_at: latest?.created_at ?? chat.created_at,
    last_sender_id: latest?.sender_id ?? null, created_at: chat.created_at,
  };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "GET" && request.method !== "POST") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use GET or POST." } }, 405);
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!bearer) return json({ error: { code: "AUTH_REQUIRED", message: "Sign in to use chat." } }, 401);
  const { data: session, error: authError } = await auth.auth.getUser(bearer[1].trim());
  if (authError || !session.user) return json({ error: { code: "INVALID_SESSION", message: "Your session is invalid or expired." } }, 401);
  const actorId = session.user.id;

  if (request.method === "GET") {
    const parsed = new URL(request.url);
    const requestOfferId = parsed.searchParams.get("requestOfferId");
    if (!requestOfferId && parsed.searchParams.get("list") === "1") {
      const { data: rows, error } = await db.from("request_chats").select("id,request_id,request_offer_id,customer_id,helper_id,created_at,last_message_at,closed_at")
        .or(`customer_id.eq.${actorId},helper_id.eq.${actorId}`).order("last_message_at",{ascending:false}).limit(100);
      if (error) return json({ error: { code: "CHAT_LIST_UNAVAILABLE", message: "Your conversations could not be loaded." } },503);
      const chats = await Promise.all((rows ?? []).map((row: Record<string,any>) => chatSummary(row,actorId)));
      return json({ data: chats });
    }
    if (!uuid(requestOfferId)) return json({ error: { code: "INVALID_CHAT_TARGET", message: "Choose a valid request and helper conversation." } },400);
    const { data: offer, error: offerError } = await db.from("request_offers").select("id,request_id,helper_id,status,expires_at").eq("id",requestOfferId).maybeSingle();
    if (offerError || !offer) return json({ error: { code: "CHAT_NOT_FOUND", message: "This helper conversation is unavailable." } },404);
    const { data: serviceRequest, error: requestError } = await db.from("service_requests").select("id,customer_id,task_title,service_id,status,customer_budget_minor,agreed_price_minor,agreed_currency,created_at").eq("id",offer.request_id).maybeSingle();
    if (requestError || !serviceRequest) return json({ error: { code: "CHAT_NOT_FOUND", message: "This service request is unavailable." } },404);
    const isCustomer = serviceRequest.customer_id === actorId;
    const isHelper = offer.helper_id === actorId;
    if (!isCustomer && !isHelper) return json({ error: { code: "CHAT_ACCESS_DENIED", message: "This conversation belongs to another customer and helper." } },403);
    if (!("offered accepted withdrawn declined expired".split(" ").includes(offer.status))) return json({ error: { code: "CHAT_NOT_AVAILABLE", message: "This helper did not receive an offer for this request." } },409);

    let { data: chat, error: chatError } = await db.from("request_chats").select("id,request_id,request_offer_id,customer_id,helper_id,created_at,last_message_at,closed_at").eq("request_offer_id",requestOfferId).maybeSingle();
    if (!chat && !chatError) {
      const { data: created, error: createError } = await db.from("request_chats").insert({
        request_id: serviceRequest.id, request_offer_id: offer.id,
        customer_id: serviceRequest.customer_id, helper_id: offer.helper_id,
      }).select("id,request_id,request_offer_id,customer_id,helper_id,created_at,last_message_at,closed_at").single();
      if (createError && createError.code !== "23505") return json({ error: { code: "CHAT_CREATE_FAILED", message: "The conversation could not be opened. Please try again." } },503);
      chat = created;
      if (!chat) {
        const retry = await db.from("request_chats").select("id,request_id,request_offer_id,customer_id,helper_id,created_at,last_message_at,closed_at").eq("request_offer_id",requestOfferId).single();
        chat = retry.data;
      }
    }
    if (!chat || chatError) return json({ error: { code: "CHAT_UNAVAILABLE", message: "The conversation could not be opened." } },503);

    // Read event history and negotiation proposals together. Earlier code made
    // these checks as three serial round-trips every time a chat was opened.
    const [existingEventsResult, proposalsResult] = await Promise.all([
      db.from("request_chat_messages").select("id,message_type,proposal_id,metadata")
        .eq("chat_id",chat.id).in("message_type",["price_offer","system"]),
      db.from("request_price_proposals")
        .select("id,sender_id,sender_role,amount_minor,currency,round_no,status,created_at")
        .eq("request_offer_id",requestOfferId).order("round_no",{ascending:true}),
    ]);
    const existingEvents = existingEventsResult.data ?? [];

    // Preserve the customer's opening budget as the first price card.
    if (Number(serviceRequest.customer_budget_minor ?? 0) >= 10000
      && !existingEvents.some((item: Record<string,any>) => item.metadata?.origin === "customer_budget")) {
      await db.from("request_chat_messages").insert({
        chat_id: chat.id, sender_id: serviceRequest.customer_id, message_type: "price_offer",
        body: "Customer's opening budget", created_at: serviceRequest.created_at,
        metadata: { origin: "customer_budget", sender_role: "customer", amount_minor: serviceRequest.customer_budget_minor,
          currency: "NGN", round_no: 0, status: serviceRequest.agreed_price_minor != null ? "accepted" : "pending" },
      });
    }

    // Backfill only proposal events that are not already present.
    const existingProposalIds = new Set((existingEvents as Array<Record<string,any>>)
      .map((item) => item.proposal_id ?? item.metadata?.proposal_id).filter(Boolean));
    const proposals = proposalsResult.data ?? [];
    const missingProposalEvents = proposals.filter((proposal: Record<string,any>) => !existingProposalIds.has(proposal.id));
    if (missingProposalEvents.length) {
      const events = missingProposalEvents.map((proposal: Record<string,any>) => ({
        chat_id: chat!.id, sender_id: proposal.sender_id, message_type: "price_offer",
        body: proposal.sender_role === "helper" ? "Helper sent a price offer" : "Customer sent a counteroffer",
        proposal_id: proposal.id, created_at: proposal.created_at,
        metadata: { proposal_id: proposal.id, sender_role: proposal.sender_role,
          amount_minor: proposal.amount_minor, currency: String(proposal.currency ?? "NGN").trim(),
          round_no: proposal.round_no, status: proposal.status },
      }));
      await db.from("request_chat_messages").upsert(events,{onConflict:"proposal_id",ignoreDuplicates:true});
    }

    if (serviceRequest.agreed_price_minor != null
      && !existingEvents.some((item: Record<string,any>) => item.metadata?.event === "price_agreed")) {
      await db.from("request_chat_messages").insert({
        chat_id: chat.id, sender_id: null, message_type: "system",
        body: "The customer and helper agreed on the service price.",
        metadata: { event: "price_agreed", amount_minor: serviceRequest.agreed_price_minor,
          currency: String(serviceRequest.agreed_currency ?? "NGN").trim() },
      });
    }

    // Load history and the other participant's display name in parallel.
    const [messagesResult, counterpartName] = await Promise.all([
      db.from("request_chat_messages")
        .select("id,chat_id,sender_id,message_type,body,proposal_id,metadata,created_at")
        .eq("chat_id",chat.id).order("created_at",{ascending:true}).limit(300),
      profileName(isCustomer ? offer.helper_id : serviceRequest.customer_id, isCustomer ? "helper" : "customer"),
    ]);
    if (messagesResult.error) return json({ error: { code: "CHAT_HISTORY_UNAVAILABLE", message: "This conversation history could not be loaded." } },503);
    const messages = messagesResult.data ?? [];
    const actorRole = isCustomer ? "customer" : "helper";
    const counterpartRole = isCustomer ? "helper" : "customer";
    const latestMessage = messages[messages.length - 1] ?? null;
    const chatCanSend = activeRequest(serviceRequest.status) && !chat.closed_at
      && ((offer.status === "offered" && serviceRequest.status === "matching")
        || (offer.status === "accepted" && serviceRequest.status !== "matching"));

    // Build the response from data already loaded above. The previous
    // chatSummary() call repeated request, latest-message, and profile queries.
    const summary = {
      chat_id: chat.id, request_id: chat.request_id, request_offer_id: chat.request_offer_id,
      task_title: serviceRequest.task_title ?? "Service request", service_id: serviceRequest.service_id ?? "",
      counterpart_name: counterpartName, counterpart_role: counterpartRole,
      request_status: serviceRequest.status, agreed_price_minor: serviceRequest.agreed_price_minor ?? null,
      agreed_currency: String(serviceRequest.agreed_currency ?? "NGN").trim(),
      last_message: latestMessage?.body ?? "Start the conversation with your helper.",
      last_message_type: latestMessage?.message_type ?? "system", last_message_at: latestMessage?.created_at ?? chat.created_at,
      last_sender_id: latestMessage?.sender_id ?? null, created_at: chat.created_at,
      actor_role: actorRole, can_send: chatCanSend,
    };
    return json({ data: { chat: summary, messages } });
  }

  let input: Record<string, unknown>;
  try { const raw = await request.text(); if (raw.length > 8192) return json({ error: { code: "PAYLOAD_TOO_LARGE" } },413); input = JSON.parse(raw) as Record<string,unknown>; }
  catch { return json({ error: { code: "INVALID_JSON", message: "The message could not be read." } },400); }
  if (input.action !== "send_message" || !uuid(input.chatId) || typeof input.message !== "string") {
    return json({ error: { code: "INVALID_CHAT_MESSAGE", message: "Enter a message and try again." } },400);
  }
  const body = input.message.trim();
  if (!body || body.length > 2000) return json({ error: { code: "INVALID_CHAT_MESSAGE", message: "Messages must contain 1 to 2,000 characters." } },400);
  const { data: chat, error: chatError } = await db.from("request_chats").select("id,request_id,request_offer_id,customer_id,helper_id,closed_at").eq("id",input.chatId).maybeSingle();
  if (chatError || !chat) return json({ error: { code: "CHAT_NOT_FOUND", message: "This conversation is not available." } },404);
  if (chat.customer_id !== actorId && chat.helper_id !== actorId) return json({ error: { code: "CHAT_ACCESS_DENIED", message: "You cannot send messages to this conversation." } },403);
  if (chat.closed_at) return json({ error: { code: "CHAT_CLOSED", message: "This conversation is closed." } },409);
  const { data: serviceRequest } = await db.from("service_requests").select("status").eq("id",chat.request_id).maybeSingle();
  if (!serviceRequest || !activeRequest(serviceRequest.status)) return json({ error: { code: "CHAT_READ_ONLY", message: "This request has ended. You can still read your conversation history." } },409);
  const { data: offer } = await db.from("request_offers").select("status").eq("id",chat.request_offer_id).maybeSingle();
  if (!offer || !["offered","accepted"].includes(offer.status)) return json({ error: { code: "CHAT_NOT_ACTIVE", message: "This helper is no longer assigned to this request." } },409);
  const { data: saved, error: saveError } = await db.from("request_chat_messages").insert({
    chat_id: chat.id, sender_id: actorId, message_type: "text", body,
  }).select("id,chat_id,sender_id,message_type,body,proposal_id,metadata,created_at").single();
  if (saveError || !saved) return json({ error: { code: "CHAT_MESSAGE_NOT_SAVED", message: "Your message was not sent. Please try again." } },503);
  return json({ data: saved },201);
});
