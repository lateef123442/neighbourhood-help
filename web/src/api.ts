import { createClient, type User } from "@supabase/supabase-js";

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? "";
const SUPABASE_PUBLISHABLE_KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ?? "";

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  console.error("Neighbourhood Help web configuration is missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.");
}

export const supabase = createClient(
  SUPABASE_URL || "https://invalid.supabase.co",
  SUPABASE_PUBLISHABLE_KEY || "missing-publishable-key",
  {
    auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true, flowType: "pkce" },
  },
);

export type AccountType = "customer" | "helper";
export interface AuthProfile { id: string; name: string; email: string; phone: string; area: string; address: string; accountType: AccountType; }
export interface Service { id: string; name: string; description: string; icon: string; amount_minor?: number | null; currency?: string | null; }
export interface Area { id: string; name: string; }
export interface Catalog { services: Service[]; areas: Area[]; }
export interface ServiceRequest {
  id: string; service_id: string; service_name: string; area_id: string; area: string;
  task_title: string; description: string; address_snapshot: { address?: string; area?: string };
  preferred_window: string; scheduled_at: string | null;
  status: "matching" | "assigned" | "on_the_way" | "in_progress" | "awaiting_confirmation" | "completed" | "cancelled";
  payment_state?: string; created_at: string; cancelled_at?: string | null;
  customer_budget_minor?: number | null; agreed_price_minor?: number | null; agreed_currency?: string | null;
  helper_id?: string | null; helper_name?: string | null; helper_phone?: string | null;
}
export interface HelperApplication {
  id: string; status: string; full_name: string; phone_e164: string; whatsapp_e164?: string | null;
  manual_nin_status?: string | null; review_due_at?: string | null; availability_preference: boolean;
  consent_version?: string; submitted_at?: string | null; reviewed_at?: string | null;
  decision_reason_code?: string | null; services: string[]; areas: string[];
  evidence_count?: number; evidence_upload_enabled?: boolean;
}
export interface HelperEvidence { id: string; kind: "identity_front" | "identity_back"; mime_type: string; byte_size: number; review_state: "pending" | "accepted" | "rejected"; created_at: string; }
export interface HelperOffer {
  offer_id: string; request_id: string; service_id: string; service_name: string; area: string;
  task_title: string; description: string; preferred_window: string; scheduled_at: string | null;
  offered_at: string; expires_at: string; address_snapshot?: { address?: string; area?: string };
  customer_budget_minor?: number | null; current_offer_minor?: number | null;
  current_offer_by?: "customer" | "helper" | null; current_offer_message?: string | null;
}
export interface HelperJob {
  assignment_id: string; request_id: string; status: "assigned" | "on_the_way" | "in_progress" | "awaiting_confirmation";
  service_id: string; service_name: string; area: string; task_title: string; description: string;
  address_snapshot: { address?: string; area?: string }; preferred_window: string;
  scheduled_at: string | null; assigned_at: string; customer_name?: string | null;
  customer_phone?: string | null; agreed_price_minor?: number | null; agreed_currency?: string | null;
}
export interface HelperWork { availability_state: "online" | "offline" | "busy"; offers: HelperOffer[]; jobs: HelperJob[]; generated_at: string; }
export interface HelperSchedule { days: number[]; startTime: string; endTime: string; timezone?: string; }
export interface ChatSummary {
  chat_id: string; request_id: string; request_offer_id: string; task_title: string; service_id: string;
  counterpart_name: string; counterpart_role: "customer" | "helper"; request_status: string;
  agreed_price_minor: number | null; agreed_currency: string; last_message: string;
  last_message_type: "text" | "price_offer" | "system"; last_message_at: string;
  last_sender_id: string | null; created_at: string; actor_role?: "customer" | "helper"; can_send?: boolean;
}
export interface ChatMessage { id: string; chat_id: string; sender_id: string | null; message_type: "text" | "price_offer" | "system"; body: string; proposal_id: string | null; metadata: Record<string, unknown>; created_at: string; }
export interface ChatThread { chat: ChatSummary; messages: ChatMessage[]; }
export interface CustomerAddress { id: string; label: string | null; address_line: string; area_id: string; area: string | null; instructions: string | null; is_default: boolean; created_at: string; updated_at: string; }
export interface CustomerRoutine { id: string; service_id: string; area_id: string; area: string | null; service_name: string | null; title: string; address: string | null; frequency: string; next_run_at: string; timezone: string; status: string; }
export interface SupportCase { id: string; request_id: string | null; category: string; priority: string; status: string; created_at: string; updated_at: string; }
export interface SupportMessage { id: string; case_id: string; author_id: string; body: string; created_at: string; }
export interface CustomerWorkflows {
  reviews: Array<{ id: string; request_id: string; helper_id: string; rating: number; comment: string | null; created_at: string }>;
  support_cases: SupportCase[]; support_messages: SupportMessage[]; routines: CustomerRoutine[];
  saved_addresses: CustomerAddress[]; customer_profile: { display_name: string | null; default_area_id: string | null; phone_e164: string | null; email: string | null };
  service_areas: Area[];
  notification_preferences: { request_updates: boolean; routine_reminders: boolean; community_news: boolean; sms_request_updates: boolean; sms_routine_reminders: boolean };
}
export interface Notice { id: string; kind: string; payload_reference: Record<string, unknown>; read_at: string | null; created_at: string; }
export interface SupportData { cases: SupportCase[]; messages: SupportMessage[]; }

const callbackUrl = () => window.location.origin + "/auth/callback";
function profileFromUser(user: User): AuthProfile {
  const meta = user.user_metadata || {};
  return {
    id: user.id,
    name: typeof meta.display_name === "string" ? meta.display_name : (typeof meta.full_name === "string" ? meta.full_name : (user.email?.split("@")[0] || "Neighbour")),
    email: user.email || "", phone: typeof meta.phone_e164 === "string" ? meta.phone_e164 : "",
    area: typeof meta.default_area === "string" ? meta.default_area : "",
    address: typeof meta.address_line === "string" ? meta.address_line : "",
    accountType: meta.account_type === "helper" ? "helper" : "customer",
  };
}
export async function getProfile(): Promise<AuthProfile | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.user ? profileFromUser(data.session.user) : null;
}
export async function signIn(email: string, password: string): Promise<AuthProfile> {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw error;
  if (!data.user) throw new Error("The account could not be loaded. Please try again.");
  return profileFromUser(data.user);
}
export async function signUp(input: { name: string; email: string; phone: string; area: string; address: string; password: string; accountType: AccountType }): Promise<{ profile: AuthProfile | null; verificationRequired: boolean }> {
  const { data, error } = await supabase.auth.signUp({
    email: input.email.trim().toLowerCase(), password: input.password,
    options: { emailRedirectTo: callbackUrl(), data: {
      display_name: input.name.trim(), phone_e164: input.phone.trim(), default_area: input.area.trim(),
      address_line: input.address.trim(), account_type: input.accountType,
    } },
  });
  if (error) throw error;
  if (!data.session || !data.user) return { profile: null, verificationRequired: true };
  return { profile: profileFromUser(data.user), verificationRequired: false };
}
export async function signInGoogle(): Promise<void> {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google", options: { redirectTo: callbackUrl(), queryParams: { access_type: "offline", prompt: "select_account" } },
  });
  if (error) throw error;
}
export async function signOut(): Promise<void> { const { error } = await supabase.auth.signOut(); if (error) throw error; }
export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: callbackUrl() });
  if (error) throw error;
}
export async function updatePassword(password: string): Promise<void> { const { error } = await supabase.auth.updateUser({ password }); if (error) throw error; }

async function call<T>(slug: string, method: "GET" | "POST" = "GET", body?: unknown, query = "", requireAuth = true): Promise<T> {
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) throw new Error("The website is not connected to Supabase yet. Check its Vercel environment variables.");
  const headers: Record<string, string> = { apikey: SUPABASE_PUBLISHABLE_KEY, Accept: "application/json" };
  if (requireAuth) {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    const token = data.session?.access_token;
    if (!token) throw new Error("Please sign in to continue.");
    headers.Authorization = "Bearer " + token;
  }
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(SUPABASE_URL + "/functions/v1/" + slug + query, {
    method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let payload: { data?: T; error?: { code?: string; message?: string } };
  try { payload = await response.json() as typeof payload; }
  catch { throw new Error("Supabase returned an unreadable response. Please try again."); }
  if (!response.ok || payload.error) throw new Error(payload.error?.message || ("Request failed (" + response.status + ")."));
  return payload.data as T;
}

export async function getCatalog(): Promise<Catalog> {
  const [services, areas] = await Promise.all([
    call<Service[]>("neighbourhood-help-api", "GET", undefined, "?action=services", false),
    call<Area[]>("neighbourhood-help-api", "GET", undefined, "?action=areas", false),
  ]);
  return { services, areas };
}
export async function createRequest(input: { serviceId: string; description: string; area: string; address: string; preferredWindow: string; scheduledAt?: string; latitude: number; longitude: number }): Promise<ServiceRequest> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error("Sign in with a verified customer account before submitting a request.");
  const response = await fetch(SUPABASE_URL + "/functions/v1/neighbourhood-help-requests", {
    method: "POST",
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: "Bearer " + token,
      "Content-Type": "application/json", Accept: "application/json",
      "Idempotency-Key": "nhweb-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 14),
    },
    body: JSON.stringify({ serviceId: input.serviceId, description: input.description, area: input.area, address: input.address, preferredWindow: input.preferredWindow, scheduledAt: input.scheduledAt, latitude: input.latitude, longitude: input.longitude }),
  });
  let payload: { data?: ServiceRequest; error?: { message?: string } };
  try { payload = await response.json() as typeof payload; }
  catch { throw new Error("The request service returned an unreadable response."); }
  if (!response.ok || payload.error || !payload.data?.id) throw new Error(payload.error?.message || "Your request could not be saved.");
  return payload.data;
}
export const getRequests = () => call<ServiceRequest[]>("neighbourhood-help-requests");
export const cancelRequest = (requestId: string) => call<unknown>("neighbourhood-help-requests", "POST", { action: "cancel", requestId });
export const issueCompletionCode = (requestId: string) => call<{ requestId: string; code: string; expiresAt: string }>("neighbourhood-help-requests", "POST", { action: "issue_completion_code", requestId });

export const getCustomerWorkflows = () => call<CustomerWorkflows>("neighbourhood-help-customer-workflows");
export const saveAddress = (input: { label?: string; addressLine: string; area: string; instructions?: string; isDefault?: boolean }) => call<CustomerAddress>("neighbourhood-help-customer-workflows", "POST", { action: "save_customer_address", ...input });
export const deleteAddress = (addressId: string) => call<{ id: string; deleted: boolean }>("neighbourhood-help-customer-workflows", "POST", { action: "delete_customer_address", addressId });
export const setDefaultAddress = (addressId: string) => call<CustomerAddress>("neighbourhood-help-customer-workflows", "POST", { action: "set_customer_address_default", addressId });
export const createRoutine = (input: { serviceId: string; area: string; title: string; address: string; frequency: string; scheduledAt: string; timezone: string }) => call<CustomerRoutine>("neighbourhood-help-customer-workflows", "POST", { action: "save_routine", ...input });
export const setRoutineStatus = (routineId: string, status: "active" | "paused" | "cancelled") => call<{ id: string; status: string; next_run_at: string }>("neighbourhood-help-customer-workflows", "POST", { action: "set_routine_status", routineId, status });
export const updateNotificationPreferences = (preferences: { requestUpdates: boolean; routineReminders: boolean; communityNews: boolean; smsRequestUpdates: boolean; smsRoutineReminders: boolean }) => call("neighbourhood-help-customer-workflows", "POST", { action: "update_notification_preferences", ...preferences });
export const createReview = (input: { requestId: string; rating: number; comment?: string }) => call("neighbourhood-help-customer-workflows", "POST", { action: "create_review", ...input });
export const createCustomerSupportCase = (input: { requestId?: string | null; category: string; message: string; priority?: string }) => call<SupportCase>("neighbourhood-help-customer-workflows", "POST", { action: "create_support_case", ...input });
export const sendCustomerSupportMessage = (caseId: string, message: string) => call<SupportMessage>("neighbourhood-help-customer-workflows", "POST", { action: "send_support_message", caseId, message });
export async function updateCustomerProfile(displayName: string, phone: string, email: string) {
  const saved = await call<{ display_name: string; phone_e164: string | null }>("neighbourhood-help-customer-workflows", "POST", {
    action: "update_profile", displayName: displayName.trim(), phoneE164: phone.trim(),
  });
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const currentEmail = data.session?.user.email?.toLowerCase();
  const nextEmail = email.trim().toLowerCase();
  let emailChangeRequested = false;
  if (nextEmail && nextEmail !== currentEmail) {
    const result = await supabase.auth.updateUser({ email: nextEmail }, { emailRedirectTo: callbackUrl() });
    if (result.error) throw new Error("Your name and phone were saved, but email change failed: " + result.error.message);
    emailChangeRequested = true;
  }
  return { ...saved, emailChangeRequested };
};

export const getHelperApplication = () => call<HelperApplication | null>("neighbourhood-help-helper-applications");
export const submitHelperApplication = (input: { fullName: string; phone: string; whatsapp: string; services: string[]; areas: string[]; available: boolean; verificationConsent: true; consentVersion: string }) => call<HelperApplication>("neighbourhood-help-helper-applications", "POST", input);
export const getHelperEvidence = async () => {
  const result = await call<{ evidence: HelperEvidence[] }>("neighbourhood-help-helper-evidence");
  return result.evidence || [];
};
export async function uploadHelperEvidence(applicationId: string, kind: "identity_front" | "identity_back", file: File): Promise<HelperEvidence> {
  if (!file.size || file.size > 8 * 1024 * 1024) throw new Error("Each verification image must be smaller than 8 MB.");
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Choose a JPG, PNG or WebP image for verification.");
  const prepared = await call<{ bucket: string; path: string; token: string }>("neighbourhood-help-helper-evidence", "POST", { action: "prepare", applicationId, kind, mimeType: file.type });
  if (!prepared?.bucket || !prepared.path || !prepared.token) throw new Error("The server did not prepare a private upload.");
  const { error } = await supabase.storage.from(prepared.bucket).uploadToSignedUrl(prepared.path, prepared.token, file, { contentType: file.type, upsert: false });
  if (error) throw new Error("The private document upload failed. Please retry on a stable connection.");
  return call<HelperEvidence>("neighbourhood-help-helper-evidence", "POST", { action: "finalize", applicationId, kind, path: prepared.path, mimeType: file.type });
}

export const getHelperWork = () => call<HelperWork>("neighbourhood-help-helper-jobs");
export const respondToOffer = (offerId: string, accept: boolean) => call("neighbourhood-help-helper-jobs", "POST", { action: "respond_offer", offerId, accept });
export const updateHelperJobStatus = (requestId: string, nextStatus: "on_the_way" | "in_progress" | "awaiting_confirmation") => call("neighbourhood-help-helper-jobs", "POST", { action: "update_job_status", requestId, nextStatus });
export const confirmJobCompletion = (requestId: string, code: string) => call("neighbourhood-help-helper-jobs", "POST", { action: "confirm_completion", requestId, code });
export const setHelperAvailability = (available: boolean, location?: { latitude: number; longitude: number }) => call("neighbourhood-help-helper-jobs", "POST", { action: "set_availability", available, ...(location ? { latitude: location.latitude, longitude: location.longitude } : {}) });
export const helperHeartbeat = (location: { latitude: number; longitude: number }) => call("neighbourhood-help-helper-jobs", "POST", { action: "location_heartbeat", ...location });
export const getHelperSchedule = () => call<HelperSchedule>("neighbourhood-help-helper-schedule");
export const saveHelperSchedule = (schedule: HelperSchedule) => call<HelperSchedule>("neighbourhood-help-helper-schedule", "POST", { action: "save", days: schedule.days, startTime: schedule.startTime, endTime: schedule.endTime });

export const getChats = () => call<ChatSummary[]>("neighbourhood-help-request-chats", "GET", undefined, "?list=1");
export const getChat = (requestOfferId: string) => call<ChatThread>("neighbourhood-help-request-chats", "GET", undefined, "?requestOfferId=" + encodeURIComponent(requestOfferId));
export const sendChatMessage = (chatId: string, message: string) => call<ChatMessage>("neighbourhood-help-request-chats", "POST", { action: "send_message", chatId, message });
export function subscribeToChat(chatId: string, onMessage: (message: ChatMessage) => void): () => void {
  const channel = supabase.channel("neighbourhood-help-web-chat-" + chatId)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "request_chat_messages", filter: "chat_id=eq." + chatId }, (payload) => onMessage(payload.new as ChatMessage))
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "request_chat_messages", filter: "chat_id=eq." + chatId }, (payload) => onMessage(payload.new as ChatMessage))
    .subscribe();
  return () => { void supabase.removeChannel(channel); };
}
export const sendCounterOffer = (requestOfferId: string, amountMinor: number, message = "") => call("neighbourhood-help-price-negotiation", "POST", { action: "counter_offer", requestOfferId, amountMinor, message });
export const acceptPriceOffer = (requestOfferId: string) => call("neighbourhood-help-price-negotiation", "POST", { action: "accept_offer", requestOfferId });
export const getPriceNegotiation = (requestId: string) => call<{ request_id: string; offers: Array<{ request_offer_id: string; helper_name: string; expires_at: string; current_proposal: { amount_minor: number; currency: string; message: string; sender_role: string; status: string } | null }> }>("neighbourhood-help-price-negotiation", "GET", undefined, "?requestId=" + encodeURIComponent(requestId));

export const getNotifications = () => call<Notice[]>("neighbourhood-help-notifications");
export const markNotificationRead = (notificationId: string) => call("neighbourhood-help-notifications", "POST", { action: "mark_read", notificationId });
export const markAllNotificationsRead = () => call("neighbourhood-help-notifications", "POST", { action: "mark_all_read" });
export const getHelperSupport = () => call<SupportData>("neighbourhood-help-helper-support");
export const createHelperSupportCase = (input: { requestId?: string | null; category: string; message: string; priority?: string }) => call<SupportCase>("neighbourhood-help-helper-support", "POST", { action: "create_support_case", ...input });
export const sendHelperSupportMessage = (caseId: string, message: string) => call<SupportMessage>("neighbourhood-help-helper-support", "POST", { action: "send_support_message", caseId, message });

export async function startLocationSharing(requestId: string, latitude: number, longitude: number, accuracyM?: number | null): Promise<void> {
  await call("neighbourhood-help-location", "POST", { action: "start_tracking", requestId, latitude, longitude, accuracyM, consentVersion: "neighbourhood-help-location-v1" });
}
export const updateSharedLocation = (requestId: string, latitude: number, longitude: number, accuracyM?: number | null) => call("neighbourhood-help-location", "POST", { action: "update_location", requestId, latitude, longitude, accuracyM });
export const stopLocationSharing = (requestId: string) => call("neighbourhood-help-location", "POST", { action: "stop_tracking", requestId });
export const getLiveLocation = (requestId: string) => call<{ latitude: number; longitude: number; accuracy_m: number | null; recorded_at: string; expires_at: string } | null>("neighbourhood-help-location", "GET", undefined, "?requestId=" + encodeURIComponent(requestId));

export const getPaystackQuote = (requestId: string) => call<{ status: string; request_id: string; service_name: string; pricing_id?: string | null; intent_id?: string | null; amount_minor?: number | null; currency?: string | null; reference?: string | null; authorization_url?: string | null; paid_at?: string | null; message?: string; quote?: { scope_description: string; total_minor: number; currency: string; expires_at: string } }>("neighbourhood-help-payments", "POST", { action: "quote", requestId });
export const createPaystackCheckout = (requestId: string, pricingId: string) => call<{ status: string; intent_id: string; request_id: string; authorization_url?: string; amount_minor: number; currency: string; reference: string }>("neighbourhood-help-payments", "POST", { action: "create_checkout", requestId, pricingId });
export const verifyPaystackPayment = (paymentIntentId: string) => call<{ status: string; request_id: string }>("neighbourhood-help-payments", "POST", { action: "verify", paymentIntentId });
