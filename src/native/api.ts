import type { PaymentState } from "./model";
import "react-native-url-polyfill/auto";
import { AppState, Platform } from "react-native";
import { File as ExpoFile } from "expo-file-system";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient, type User } from "@supabase/supabase-js";
import * as Crypto from "expo-crypto";
import { GoogleOneTapSignIn, isCancelledResponse, isNoSavedCredentialFoundResponse, isSuccessResponse } from "react-native-nitro-google-signin";

export interface CustomerAuthInput { name: string; email: string; phone: string; area: string; address: string; howHeardAboutUs?: string; accountType?: "customer" | "helper"; latitude?: number; longitude?: number; }
export interface AuthenticatedProfile { id: string; name: string; email: string; phone: string; area: string; address: string; accountType: "customer" | "helper"; }

const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL || "https://czfkfufhpigdxgaooaua.supabase.co").trim().replace(/\/+$/, "");
// Publishable keys are designed for mobile clients. Never place a service-role key here.
const SUPABASE_PUBLISHABLE_KEY = (process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_rUCY1B342Vz00_SKiVZJeA_3NyZvQXn").trim();

const NETWORK_FAILURE_PATTERN = /unknownhostexception|unable to resolve host|no address associated with hostname|enotfound|eai_again|getaddrinfo|network request failed|networkerror|failed to fetch|fetch failed|internet disconnected|err_internet_disconnected|network is unreachable|econnreset|econnrefused|etimedout|connection reset|connection refused|socketexception|timed out|timeout/i;

export function isBackendNetworkError(error: unknown): boolean {
  const value = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const cause = value.cause && typeof value.cause === "object" ? value.cause as Record<string, unknown> : {};
  const message = [
    error instanceof Error ? error.message : String(error ?? ""),
    value.name, value.code, cause.name, cause.message, cause.code,
  ].filter((part) => part !== undefined && part !== null).join(" ");
  return NETWORK_FAILURE_PATTERN.test(message);
}

export function backendErrorMessage(error: unknown, fallback: string): string {
  if (isBackendNetworkError(error)) return "Check your internet connection and try again later.";
  const details = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const message = error instanceof Error ? error.message : typeof details.message === "string" ? details.message : String(error ?? "");
  return message.trim() || fallback;
}
const AUTH_REDIRECT_URL = "neighbourhoodhelp://auth/callback";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    ...(Platform.OS !== "web" ? { storage: AsyncStorage } : {}),
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: "pkce",
  },
});

if (Platform.OS !== "web") {
  AppState.addEventListener("change", (state) => {
    if (state === "active") supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

function mapAuthUser(user: User): AuthenticatedProfile {
  const metadata = user.user_metadata ?? {};
  return {
    id: user.id,
    name: typeof metadata.display_name === "string" ? metadata.display_name : (typeof metadata.full_name === "string" ? metadata.full_name : (typeof metadata.name === "string" ? metadata.name : (user.email?.split("@")[0] ?? "Neighbour"))),
    email: user.email ?? "",
    phone: typeof metadata.phone_e164 === "string" ? metadata.phone_e164 : "",
    area: typeof metadata.default_area === "string" ? metadata.default_area : "",
    address: typeof metadata.address_line === "string" ? metadata.address_line : "",
    accountType: metadata.account_type === "helper" ? "helper" : "customer",
  };
}

export async function signUpCustomer(profile: CustomerAuthInput, password: string): Promise<{ profile: AuthenticatedProfile | null; verificationRequired: boolean }> {
  const { data, error } = await supabase.auth.signUp({
    email: profile.email.trim().toLowerCase(), password,
    options: { emailRedirectTo: AUTH_REDIRECT_URL, data: {
      display_name: profile.name.trim(), phone_e164: profile.phone.trim(),
      default_area: profile.area, address_line: profile.address.trim(),
      how_heard_about_us: profile.howHeardAboutUs ?? "",
      account_type: profile.accountType === "helper" ? "helper" : "customer",
      signup_latitude: profile.latitude ?? null, signup_longitude: profile.longitude ?? null,
    } },
  });
  if (error) throw error;
  if (!data.session || !data.user) return { profile: null, verificationRequired: true };
  return { profile: mapAuthUser(data.user), verificationRequired: false };
}

export async function signInCustomer(email: string, password: string): Promise<AuthenticatedProfile> {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw error;
  if (!data.user) throw new Error("Supabase did not return an account. Please try again.");
  return mapAuthUser(data.user);
}

/** Native Google sign-in for Android/iOS development and production builds. */
export async function signInWithGoogle(): Promise<AuthenticatedProfile> {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  if (!webClientId) {
    throw new Error("Google sign-in is not configured yet. Add EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID to the app build environment first.");
  }

  // Supabase expects the raw nonce; Google receives its SHA-256 hex digest.
  const randomBytes = await Crypto.getRandomBytesAsync(32);
  const rawNonce = Array.from(randomBytes, (value) => value.toString(16).padStart(2, "0")).join("");
  const hashedNonce = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    rawNonce,
    { encoding: Crypto.CryptoEncoding.HEX },
  );

  GoogleOneTapSignIn.configure({ webClientId, nonce: hashedNonce });
  await GoogleOneTapSignIn.checkPlayServices();

  let response = await GoogleOneTapSignIn.signIn();
  if (isNoSavedCredentialFoundResponse(response)) response = await GoogleOneTapSignIn.createAccount();
  if (isNoSavedCredentialFoundResponse(response)) response = await GoogleOneTapSignIn.presentExplicitSignIn();
  if (isCancelledResponse(response)) throw new Error("Google sign-in was cancelled.");
  if (!isSuccessResponse(response) || !response.data.idToken) {
    throw new Error("Google did not return a valid sign-in token. Please try again.");
  }

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: "google",
    token: response.data.idToken,
    nonce: rawNonce,
  });
  if (error) throw error;
  if (!data.user) throw new Error("Supabase did not return an account after Google sign-in.");
  return mapAuthUser(data.user);
}

export async function getCurrentAuthProfile(): Promise<AuthenticatedProfile | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.user ? mapAuthUser(data.session.user) : null;
}

export async function signOutCustomer(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function requestPasswordReset(email: string): Promise<void> {
  const address = email.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(address)) throw new Error("Enter a valid email address.");
  const { error } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: AUTH_REDIRECT_URL });
  if (error) throw error;
}

export async function updateMyPassword(password: string): Promise<void> {
  if (password.length < 10) throw new Error("Use at least 10 characters for your new password.");
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Your password-reset link has expired. Request a new link and try again.");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
}

export async function handleAuthRedirect(url: string): Promise<AuthenticatedProfile | null> {
  const parsed = new URL(url);
  if (parsed.protocol !== "neighbourhoodhelp:" || parsed.hostname !== "auth" || parsed.pathname !== "/callback") return null;
  const code = parsed.searchParams.get("code");
  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw error;
    return data.user ? mapAuthUser(data.user) : null;
  }
  const hash = new URLSearchParams(parsed.hash.replace(/^#/, ""));
  const accessToken = parsed.searchParams.get("access_token") ?? hash.get("access_token");
  const refreshToken = parsed.searchParams.get("refresh_token") ?? hash.get("refresh_token");
  if (accessToken && refreshToken) {
    const { data, error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    if (error) throw error;
    return data.user ? mapAuthUser(data.user) : null;
  }
  const tokenHash = parsed.searchParams.get("token_hash") ?? hash.get("token_hash");
  const type = parsed.searchParams.get("type") ?? hash.get("type");
  if (tokenHash && (type === "signup" || type === "email" || type === "recovery")) {
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) throw error;
    return data.user ? mapAuthUser(data.user) : null;
  }
  throw new Error("The confirmation link is incomplete or expired. Please sign in or request a new link.");
}

export interface RemoteService { id: string; name: string; description: string; icon: string; amount_minor?: number | null; currency?: string | null; }
export interface RemoteArea { id: string; name: string; }
interface HealthResponse { status: "ok"; database: "connected"; activeServices: number; }
export interface BackendSnapshot { health: HealthResponse; services: RemoteService[]; areas: RemoteArea[]; }

const FUNCTION_URL = `${SUPABASE_URL}/functions/v1/neighbourhood-help-api`;

async function readEndpoint<T>(action: "health" | "services" | "areas" | "support_contact"): Promise<T> {
  const response = await fetch(`${FUNCTION_URL}?action=${action}`, {
    method: "GET",
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Accept: "application/json" },
  });
  let payload: { data?: T; error?: { message?: string } };
  try { payload = await response.json() as { data?: T; error?: { message?: string } }; }
  catch { throw new Error("Supabase returned an unreadable response."); }
  if (!response.ok || payload.error || payload.data === undefined) {
    throw new Error(payload.error?.message ?? `Supabase request failed (${response.status}).`);
  }
  return payload.data;
}

export async function getBackendSnapshot(): Promise<BackendSnapshot> {
  const [health, services, areas] = await Promise.all([
    readEndpoint<HealthResponse>("health"),
    readEndpoint<RemoteService[]>("services"),
    readEndpoint<RemoteArea[]>("areas"),
  ]);
  if (health.status !== "ok" || health.database !== "connected") {
    throw new Error("Neighbourhood Help database health check failed.");
  }
  return { health, services, areas };
}


export interface CreatedServiceRequest {
  id: string; service_id: string; service_name: string; area_id: string; area: string;
  task_title: string; description: string; address_snapshot: { address: string; area: string };
  preferred_window: string; scheduled_at: string | null; status: "matching"; payment_state?: PaymentState; created_at: string; customer_budget_minor?: number | null;
}

export async function createServiceRequest(input: {
  serviceId: string; description: string; area: string; address: string;
  preferredWindow: string; scheduledAt?: string; latitude: number; longitude: number; budgetMinor?: number;
}): Promise<CreatedServiceRequest> {
  if (!Number.isFinite(input.latitude) || !Number.isFinite(input.longitude) || input.latitude < -90 || input.latitude > 90 || input.longitude < -180 || input.longitude > 180) throw new Error("Get your current GPS location before sending this request.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error("Sign in with a verified customer account before submitting a real request.");
  const idempotencyKey = `nhreq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 16)}`;
  const response = await fetch(`${SUPABASE_URL}/functions/v1/neighbourhood-help-requests`, {
    method: "POST",
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey, Accept: "application/json" },
    body: JSON.stringify({ serviceId: input.serviceId, description: input.description, area: input.area, address: input.address,
      preferredWindow: input.preferredWindow, scheduledAt: input.scheduledAt, latitude: input.latitude, longitude: input.longitude,
      customerBudgetMinor: input.budgetMinor }),
  });
  let payload: { data?: CreatedServiceRequest; error?: { code?: string; message?: string } };
  try { payload = await response.json() as typeof payload; }
  catch { throw new Error("The request service returned an unreadable response."); }
  if (!response.ok || payload.error || !payload.data?.id) throw new Error(payload.error?.message ?? `Your request could not be saved (${response.status}).`);
  return payload.data;
}


export interface RemoteCustomerRequest {
  id: string; service_id: string; service_name: string; area_id: string; area: string;
  task_title: string; description: string; address_snapshot: { address?: string; area?: string };
  preferred_window: string; scheduled_at: string | null; status: "matching" | "assigned" | "on_the_way" | "in_progress" | "awaiting_confirmation" | "completed" | "cancelled";
  payment_state?: PaymentState; created_at: string; cancelled_at?: string | null;
  customer_budget_minor?: number | null; agreed_price_minor?: number | null; agreed_currency?: string | null;
  helper_id?: string | null; helper_name?: string | null; helper_phone?: string | null; helper_photo_url?: string | null;
}

async function authenticatedRequestFetch(method: "GET" | "POST", body?: unknown) {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error("Sign in to access your saved requests.");
  const response = await fetch(SUPABASE_URL + "/functions/v1/neighbourhood-help-requests", {
    method,
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: "Bearer " + token, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json() as { data?: unknown; error?: { message?: string } };
  if (!response.ok || payload.error) throw new Error(payload.error?.message ?? "The request service is unavailable.");
  return payload.data;
}

export async function getCustomerRequests(): Promise<RemoteCustomerRequest[]> {
  const data = await authenticatedRequestFetch("GET");
  return Array.isArray(data) ? data as RemoteCustomerRequest[] : [];
}

export async function cancelCustomerRequest(requestId: string): Promise<void> {
  await authenticatedRequestFetch("POST", { action: "cancel", requestId });
}


export interface RemoteHelperApplication {
  id: string; status: string; full_name: string; phone_e164: string; specialty?: string;
  whatsapp_e164?: string | null; manual_nin_status?: string | null;
  review_due_at?: string | null;
  availability_preference: boolean; consent_version?: string; submitted_at?: string | null;
  reviewed_at?: string | null; decision_reason_code?: string | null; reviewer_note?: string | null;
  services: string[]; areas: string[]; evidence_count?: number; evidence_upload_enabled?: boolean;
}

async function authenticatedHelperApplicationFetch(method: "GET" | "POST" | "PATCH", body?: unknown): Promise<unknown> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error("Sign in with a verified customer account to access helper applications.");
  const response = await fetch(SUPABASE_URL + "/functions/v1/neighbourhood-help-helper-applications", {
    method,
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: "Bearer " + token, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let payload: { data?: unknown; error?: { code?: string; message?: string } };
  try { payload = await response.json() as typeof payload; }
  catch { throw new Error("The helper application service returned an unreadable response."); }
  if (!response.ok || payload.error) throw new Error(payload.error?.message ?? "The helper application service is unavailable.");
  return payload.data;
}

export async function getMyHelperApplication(): Promise<RemoteHelperApplication | null> {
  const data = await authenticatedHelperApplicationFetch("GET");
  return data && typeof data === "object" ? data as RemoteHelperApplication : null;
}

export async function updateApprovedHelperProfile(input: {
  fullName: string; specialty: string; services: string[]; areas: string[];
}): Promise<RemoteHelperApplication> {
  const data = await authenticatedHelperApplicationFetch("PATCH", { action: "update_profile", ...input });
  if (!data || typeof data !== "object" || !("id" in data)) {
    throw new Error("The server did not confirm your helper profile update.");
  }
  return data as RemoteHelperApplication;
}

export async function submitHelperApplication(input: {
  fullName: string; phone: string; whatsapp: string;
  services: string[]; areas: string[];
  available: boolean; verificationConsent: true; consentVersion: string;
}): Promise<RemoteHelperApplication> {
  const data = await authenticatedHelperApplicationFetch("POST", input);
  if (!data || typeof data !== "object" || !("id" in data)) throw new Error("The server did not confirm your helper application.");
  return data as RemoteHelperApplication;
}


export type HelperEvidenceKind = "identity_front" | "identity_back";
export interface RemoteHelperEvidence {
  id: string;
  kind: HelperEvidenceKind;
  mime_type: string;
  byte_size: number;
  review_state: "pending" | "accepted" | "rejected";
  created_at: string;
}

async function authenticatedHelperEvidenceFetch(method: "GET" | "POST", body?: unknown): Promise<unknown> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error("Sign in with a verified customer account to upload verification documents.");
  const response = await fetch(SUPABASE_URL + "/functions/v1/neighbourhood-help-helper-evidence", {
    method,
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: "Bearer " + token,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let payload: { data?: unknown; error?: { code?: string; message?: string } };
  try { payload = await response.json() as typeof payload; }
  catch { throw new Error("The private evidence service returned an unreadable response."); }
  if (!response.ok || payload.error) throw new Error(payload.error?.message ?? "The private evidence service is unavailable.");
  return payload.data;
}

export async function getMyHelperEvidence(): Promise<RemoteHelperEvidence[]> {
  const data = await authenticatedHelperEvidenceFetch("GET");
  if (!data || typeof data !== "object" || !("evidence" in data)) return [];
  return (data as { evidence: RemoteHelperEvidence[] }).evidence ?? [];
}

export async function uploadHelperEvidence(
  applicationId: string,
  kind: HelperEvidenceKind,
  localUri: string,
): Promise<RemoteHelperEvidence> {
  // Use Expo's native File reader for file:// and Android content:// URIs.
  // Response.blob().slice().arrayBuffer() is not reliable across all RN runtimes.
  const file = new ExpoFile(localUri);
  if (!file.exists) throw new Error("The selected document could not be opened on this phone. Please choose it again.");
  if (!file.size || file.size > 8 * 1024 * 1024) throw new Error("Each verification image must be smaller than 8 MB.");
  if (typeof file.bytes !== "function") throw new Error("This app version cannot read the selected image. Update Neighbourhood Help and try again.");
  const bytes = await file.bytes();
  const header = bytes.subarray(0, 12);
  const isJpeg = header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  const isPng = header.length >= 8 && header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47 && header[4] === 0x0d && header[5] === 0x0a && header[6] === 0x1a && header[7] === 0x0a;
  const isWebp = header.length >= 12 && String.fromCharCode(...header.subarray(0, 4)) === "RIFF" && String.fromCharCode(...header.subarray(8, 12)) === "WEBP";
  const mimeType = isJpeg ? "image/jpeg" : isPng ? "image/png" : isWebp ? "image/webp" : null;
  if (!mimeType) throw new Error("We could not identify this as a JPG, PNG or WebP image. Please choose the image again.");

  const prepared = await authenticatedHelperEvidenceFetch("POST", { action: "prepare", applicationId, kind, mimeType });
  if (!prepared || typeof prepared !== "object" || !("path" in prepared) || !("token" in prepared) || !("bucket" in prepared)) {
    throw new Error("The server did not prepare a private upload.");
  }
  const upload = prepared as { bucket: string; path: string; token: string };
  const storageBucket = supabase.storage.from(upload.bucket);
  if (typeof storageBucket.uploadToSignedUrl !== "function") {
    throw new Error("The secure document uploader is unavailable in this app version. Update Neighbourhood Help and try again.");
  }
  const { error: uploadError } = await storageBucket.uploadToSignedUrl(
    upload.path,
    upload.token,
    file,
    { contentType: mimeType },
  );
  if (uploadError) throw new Error("The private document upload failed. Please retry on a stable connection.");

  const finalized = await authenticatedHelperEvidenceFetch("POST", { action: "finalize", applicationId, kind, path: upload.path, mimeType });
  if (!finalized || typeof finalized !== "object" || !("id" in finalized)) {
    throw new Error("The file is private, but the server could not finish its verification record. Contact support before retrying.");
  }
  return finalized as RemoteHelperEvidence;
}


export type HelperJobStage = "on_the_way" | "in_progress" | "awaiting_confirmation";
export interface RemoteHelperOffer {
  offer_id: string; request_id: string; service_id: string; service_name: string;
  area: string; task_title: string; description: string; preferred_window: string;
  scheduled_at: string | null; offered_at: string; expires_at: string;
  address_snapshot?: { address?: string; area?: string };
  customer_budget_minor?: number | null; current_offer_minor?: number | null; current_offer_by?: "customer" | "helper" | null; current_offer_message?: string | null;
}
export interface RemoteRequestChat {
  chat_id: string; request_id: string; request_offer_id: string; task_title: string; service_id: string;
  counterpart_name: string; counterpart_role: "customer" | "helper"; request_status: string;
  agreed_price_minor: number | null; agreed_currency: string; last_message: string;
  last_message_type: "text" | "price_offer" | "system"; last_message_at: string;
  last_sender_id: string | null; created_at: string; actor_role?: "customer" | "helper"; can_send?: boolean;
}
export interface RemoteRequestChatMessage {
  id: string; chat_id: string; sender_id: string | null; message_type: "text" | "price_offer" | "system";
  body: string; proposal_id: string | null; metadata: Record<string, unknown>; created_at: string;
}
export interface RemoteRequestChatThread { chat: RemoteRequestChat; messages: RemoteRequestChatMessage[]; }

export interface RemotePriceProposal {
  id: string; round_no: number; sender_role: "customer" | "helper"; amount_minor: number;
  currency: string; message: string; status: "pending" | "countered" | "accepted" | "rejected"; created_at: string;
}
export interface RemotePriceNegotiation {
  request_id: string; customer_budget_minor: number | null; agreed_price_minor: number | null;
  agreed_currency: string; price_agreed_at: string | null;
  offers: Array<{ request_offer_id: string; helper_id: string; helper_name: string; expires_at: string; current_proposal: RemotePriceProposal | null }>;
}

export interface RemoteHelperJob {
  assignment_id: string; request_id: string;
  status: "assigned" | "on_the_way" | "in_progress" | "awaiting_confirmation";
  service_id: string; service_name: string; area: string; task_title: string;
  description: string; address_snapshot: { address?: string; area?: string };
  preferred_window: string; scheduled_at: string | null; assigned_at: string;
  customer_name?: string | null; customer_phone?: string | null;
  agreed_price_minor?: number | null; agreed_currency?: string | null;
}
export interface RemoteHelperWork {
  availability_state: "online" | "offline" | "busy";
  offers: RemoteHelperOffer[];
  jobs: RemoteHelperJob[];
  generated_at: string;
}

async function authenticatedFunctionFetch<T>(slug: string, method: "GET" | "POST", body?: unknown): Promise<T> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error("Sign in to use this feature.");
  const response = await fetch(`${SUPABASE_URL}/functions/v1/${slug}`, {
    method,
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let payload: { data?: T; error?: { code?: string; message?: string } };
  try { payload = await response.json() as typeof payload; }
  catch { throw new Error("The service returned an unreadable response."); }
  if (!response.ok || payload.error) throw new Error(payload.error?.message ?? "The service is unavailable.");
  return payload.data as T;
}

export async function getHelperWork(): Promise<RemoteHelperWork> {
  return authenticatedFunctionFetch<RemoteHelperWork>("neighbourhood-help-helper-jobs", "GET");
}

export interface RemoteHelperAvailabilitySchedule {
  days: number[];
  startTime: string;
  endTime: string;
  timezone?: string;
}

export async function getHelperAvailabilitySchedule(): Promise<RemoteHelperAvailabilitySchedule> {
  return authenticatedFunctionFetch<RemoteHelperAvailabilitySchedule>("neighbourhood-help-helper-schedule", "GET");
}

export async function saveHelperAvailabilitySchedule(
  schedule: RemoteHelperAvailabilitySchedule,
): Promise<RemoteHelperAvailabilitySchedule> {
  return authenticatedFunctionFetch<RemoteHelperAvailabilitySchedule>("neighbourhood-help-helper-schedule", "POST", {
    action: "save", days: schedule.days, startTime: schedule.startTime, endTime: schedule.endTime,
  });
}

export async function getRequestPriceNegotiation(requestId: string): Promise<RemotePriceNegotiation> {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Sign in to view price offers.");
  const response = await fetch(`${SUPABASE_URL}/functions/v1/neighbourhood-help-price-negotiation?requestId=${encodeURIComponent(requestId)}`, {
    method: "GET", headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const payload = await response.json() as { data?: RemotePriceNegotiation; error?: { message?: string } };
  if (!response.ok || payload.error || !payload.data) throw new Error(payload.error?.message ?? "Price offers could not be loaded.");
  return payload.data;
}

export async function sendPriceCounterOffer(requestOfferId: string, amountMinor: number, message = ""): Promise<RemotePriceProposal> {
  return authenticatedFunctionFetch<RemotePriceProposal>("neighbourhood-help-price-negotiation", "POST", { action: "counter_offer", requestOfferId, amountMinor, message });
}

export async function acceptNegotiatedPrice(requestOfferId: string): Promise<{ success: boolean; requestId: string; agreedPriceMinor: number; currency: string; assignmentId: string }> {
  return authenticatedFunctionFetch<{ success: boolean; requestId: string; agreedPriceMinor: number; currency: string; assignmentId: string }>("neighbourhood-help-price-negotiation", "POST", { action: "accept_offer", requestOfferId });
}

export async function getMyRequestChats(): Promise<RemoteRequestChat[]> {
  return authenticatedFunctionFetch<RemoteRequestChat[]>("neighbourhood-help-request-chats?list=1", "GET");
}
export async function getRequestChat(requestOfferId: string): Promise<RemoteRequestChatThread> {
  return authenticatedFunctionFetch<RemoteRequestChatThread>("neighbourhood-help-request-chats?requestOfferId=" + encodeURIComponent(requestOfferId), "GET");
}
export async function sendRequestChatMessage(chatId: string, message: string): Promise<RemoteRequestChatMessage> {
  return authenticatedFunctionFetch<RemoteRequestChatMessage>("neighbourhood-help-request-chats", "POST", { action: "send_message", chatId, message });
}
export function subscribeToRequestChatMessages(chatId: string, onInsert: (message: RemoteRequestChatMessage) => void): () => void {
  const channel = supabase.channel("neighbourhood-help-chat-" + chatId)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "request_chat_messages", filter: "chat_id=eq." + chatId },
      (payload) => onInsert(payload.new as RemoteRequestChatMessage))
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "request_chat_messages", filter: "chat_id=eq." + chatId },
      (payload) => onInsert(payload.new as RemoteRequestChatMessage))
    .subscribe();
  return () => { void supabase.removeChannel(channel); };
}

export interface RemoteRequestLiveLocation {
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  recorded_at: string;
  expires_at: string;
}
const LIVE_LOCATION_CONSENT_VERSION = "neighbourhood-help-location-v1";

export async function startRequestLocationSharing(
  requestId: string,
  point: { latitude: number; longitude: number; accuracyM?: number | null },
): Promise<void> {
  await authenticatedFunctionFetch("neighbourhood-help-location", "POST", {
    action: "start_tracking", requestId, ...point, consentVersion: LIVE_LOCATION_CONSENT_VERSION,
  });
}
export async function publishRequestLocation(
  requestId: string,
  point: { latitude: number; longitude: number; accuracyM?: number | null },
): Promise<void> {
  await authenticatedFunctionFetch("neighbourhood-help-location", "POST", {
    action: "update_location", requestId, ...point,
  });
}
export async function stopRequestLocationSharing(requestId: string): Promise<void> {
  await authenticatedFunctionFetch("neighbourhood-help-location", "POST", {
    action: "stop_tracking", requestId,
  });
}
export async function getRequestLiveLocation(requestId: string): Promise<RemoteRequestLiveLocation | null> {
  return authenticatedFunctionFetch<RemoteRequestLiveLocation | null>(
    "neighbourhood-help-location?requestId=" + encodeURIComponent(requestId), "GET",
  );
}

export async function setHelperAvailability(available: boolean, location?: { latitude: number; longitude: number }): Promise<{ availability_state: "online" | "offline" | "busy" }> {
  if (available && (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude))) {
    throw new Error("Allow location access before going online so nearby jobs can be matched to you.");
  }
  return authenticatedFunctionFetch("neighbourhood-help-helper-jobs", "POST", {
    action: "set_availability", available,
    ...(location ? { latitude: location.latitude, longitude: location.longitude } : {}),
  });
}

export async function sendHelperLocationHeartbeat(location: { latitude: number; longitude: number }): Promise<{ accepted: boolean; reason?: string }> {
  return authenticatedFunctionFetch("neighbourhood-help-helper-jobs", "POST", {
    action: "location_heartbeat", latitude: location.latitude, longitude: location.longitude,
  });
}

export async function respondToHelperOffer(offerId: string, accept: boolean): Promise<{ success: boolean; status?: string; assignmentId?: string; requestId?: string }> {
  return authenticatedFunctionFetch("neighbourhood-help-helper-jobs", "POST", { action: "respond_offer", offerId, accept });
}

export async function updateHelperJobStatus(requestId: string, nextStatus: HelperJobStage): Promise<{ success: boolean; requestId: string; status: string }> {
  return authenticatedFunctionFetch("neighbourhood-help-helper-jobs", "POST", { action: "update_job_status", requestId, nextStatus });
}

export async function confirmHelperJobCompletion(requestId: string, code: string): Promise<{ success: boolean; requestId: string; status: string }> {
  return authenticatedFunctionFetch("neighbourhood-help-helper-jobs", "POST", { action: "confirm_completion", requestId, code });
}

export async function issueCustomerCompletionCode(requestId: string): Promise<{ requestId: string; code: string; expiresAt: string }> {
  return authenticatedRequestFetch("POST", { action: "issue_completion_code", requestId }) as Promise<{ requestId: string; code: string; expiresAt: string }>;
}

export interface RemoteReviewEvidence extends RemoteHelperEvidence { application_id: string; }
export interface RemoteReviewApplication {
  id: string; status: string; full_name: string; email: string; phone_e164: string | null;
  review_due_at: string | null;
  availability_preference: boolean; submitted_at: string | null; created_at: string;
  services: Array<{ id: string; name: string }>;
  areas: string[];
  evidence: RemoteReviewEvidence[];
}
export interface RemoteReviewQueue { applications: RemoteReviewApplication[]; generated_at: string; }

export async function getVerificationReviewQueue(): Promise<RemoteReviewQueue> {
  return authenticatedFunctionFetch<RemoteReviewQueue>("neighbourhood-help-verification-review", "GET");
}

export async function getReviewerEvidenceLink(evidenceId: string): Promise<{ evidenceId: string; signedUrl: string; expiresInSeconds: number }> {
  return authenticatedFunctionFetch("neighbourhood-help-verification-review", "POST", { action: "evidence-link", evidenceId });
}


export async function decideHelperApplication(applicationId: string, decision: "approved" | "rejected" | "more_information_required", reasonCode: string, notesReference?: string, reviewerNote?: string): Promise<{ id: string; status: string; reviewed_at: string; reviewer_note?: string | null }> {
  return authenticatedFunctionFetch("neighbourhood-help-verification-review", "POST", { applicationId, decision, reasonCode, notesReference, reviewerNote });
}


export interface RemoteNotification {
  id: string;
  kind: string;
  payload_reference: { eventId?: string; eventType?: string; aggregateType?: string; aggregateId?: string; createdAt?: string; decision?: string; reviewerNote?: string | null };
  read_at: string | null;
  created_at: string;
}

export async function getMyNotifications(): Promise<RemoteNotification[]> {
  return authenticatedFunctionFetch<RemoteNotification[]>("neighbourhood-help-notifications", "GET");
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  await authenticatedFunctionFetch("neighbourhood-help-notifications", "POST", { action: "mark_read", notificationId });
}

export async function markAllNotificationsRead(): Promise<void> {
  await authenticatedFunctionFetch("neighbourhood-help-notifications", "POST", { action: "mark_all_read" });
}

export async function registerExpoPushToken(token: string, platform: "android" | "ios"): Promise<void> {
  await authenticatedFunctionFetch("neighbourhood-help-push-tokens", "POST", { action: "register", token, platform });
}

export async function unregisterExpoPushToken(token: string): Promise<void> {
  await authenticatedFunctionFetch("neighbourhood-help-push-tokens", "POST", { action: "unregister", token });
}

export function subscribeToMyNotifications(
  userId: string,
  onInsert: (notification: RemoteNotification) => void,
): () => void {
  const channel = supabase
    .channel("neighbourhood-help-notifications-" + userId)
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "notifications",
      filter: "user_id=eq." + userId,
    }, (payload) => {
      onInsert(payload.new as RemoteNotification);
    })
    .subscribe();
  return () => { void supabase.removeChannel(channel); };
}


export async function startHelperPhoneVerification(phone: string): Promise<void> {
  const normalized = phone.trim();
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) throw new Error("Enter a valid international phone number including its country code.");
  const { data, error } = await supabase.auth.updateUser({ phone: normalized });
  if (error) throw new Error(error.message || "Supabase could not send the phone verification code.");
  if (!data.user) throw new Error("The phone verification request did not return an account.");
}

export async function confirmHelperPhoneVerification(phone: string, code: string): Promise<void> {
  const normalized = phone.trim();
  const token = code.trim();
  if (!/^\+[1-9]\d{7,14}$/.test(normalized) || !/^\d{6}$/.test(token)) {
    throw new Error("Enter the six-digit code sent to your international phone number.");
  }
  const { error } = await supabase.auth.verifyOtp({ phone: normalized, token, type: "phone_change" });
  if (error) throw new Error(error.message || "The phone verification code could not be confirmed.");
  const synced = await authenticatedFunctionFetch<{ verified: boolean; phone_e164: string }>("neighbourhood-help-helper-phone-sync", "GET");
  if (!synced?.verified || synced.phone_e164 !== normalized) throw new Error("The phone was verified but could not be matched to the helper application.");
}


export interface RemoteCustomerReview {
  id: string; request_id: string; helper_id: string; rating: number; comment: string | null;
  moderation_state: string; created_at: string;
}
export interface RemotePublicHelperProfile {
  helper: {
    id: string; name: string; specialty: string; rating_average: number; rating_count: number; completed_jobs: number;
  };
  services: string[];
  reviews: Array<{ id: string; rating: number; comment: string | null; created_at: string }>;
}
export interface RemoteSupportCase {
  id: string; request_id: string | null; category: string; priority: string; status: string;
  assigned_agent_id: string | null; created_at: string; updated_at: string;
}
export interface RemoteSupportMessage {
  id: string; case_id: string; author_id: string; body: string; created_at: string;
}
export interface RemoteCustomerRoutine {
  id: string; service_id: string; area_id: string; area: string | null; service_name: string | null;
  title: string; address: string | null; frequency: string; next_run_at: string; timezone: string; status: string;
}
export interface RemoteCustomerAddress {
  id: string;
  label: string | null;
  address_line: string;
  area_id: string;
  area: string | null;
  instructions: string | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}
export interface RemoteCustomerProfile {
  display_name: string | null;
  default_area_id: string | null;
  phone_e164: string | null;
  email: string | null;
}
export interface RemoteServiceArea {
  id: string;
  name: string;
}
export interface RemoteCustomerWorkflows {
  reviews: RemoteCustomerReview[];
  support_cases: RemoteSupportCase[];
  support_messages: RemoteSupportMessage[];
  routines: RemoteCustomerRoutine[];
  saved_addresses: RemoteCustomerAddress[];
  customer_profile: RemoteCustomerProfile;
  service_areas: RemoteServiceArea[];
  notification_preferences: { request_updates: boolean; routine_reminders: boolean; community_news: boolean; sms_request_updates: boolean; sms_routine_reminders: boolean };
}

export async function getMyCustomerWorkflows(): Promise<RemoteCustomerWorkflows> {
  return authenticatedFunctionFetch<RemoteCustomerWorkflows>("neighbourhood-help-customer-workflows", "GET");
}
export async function saveMyCustomerAddress(input: {
  addressId?: string | null;
  label?: string | null;
  addressLine: string;
  area: string;
  instructions?: string | null;
  isDefault?: boolean;
}): Promise<RemoteCustomerAddress> {
  return authenticatedFunctionFetch<RemoteCustomerAddress>("neighbourhood-help-customer-workflows", "POST", {
    action: "save_customer_address", ...input,
  });
}
export async function setMyCustomerAddressDefault(addressId: string): Promise<RemoteCustomerAddress> {
  return authenticatedFunctionFetch<RemoteCustomerAddress>("neighbourhood-help-customer-workflows", "POST", {
    action: "set_customer_address_default", addressId,
  });
}
export async function deleteMyCustomerAddress(addressId: string): Promise<{ id: string; deleted: boolean }> {
  return authenticatedFunctionFetch("neighbourhood-help-customer-workflows", "POST", {
    action: "delete_customer_address", addressId,
  });
}
function normalizeCustomerPhoneE164(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  let normalized = raw.replace(/[\s().-]/g, "");
  if (/^0[0-9]{10}$/.test(normalized)) normalized = "+234" + normalized.slice(1);
  else if (/^234[0-9]{10}$/.test(normalized)) normalized = "+" + normalized;
  else if (/^[789][0-9]{9}$/.test(normalized)) normalized = "+234" + normalized;
  if (!/^\+[1-9][0-9]{7,14}$/.test(normalized)) {
    throw new Error("Enter a valid international number, such as +2348012345678.");
  }
  return normalized;
}
export async function updateMyCustomerProfile(input: {
  displayName: string;
  phone: string;
  email: string;
}): Promise<{ display_name: string; phone_e164: string | null; emailChangeRequested: boolean; pendingEmail: string | null }> {
  const displayName = input.displayName.trim();
  if (displayName.length < 2 || displayName.length > 100) {
    throw new Error("Your name must contain between 2 and 100 characters.");
  }
  const requestedEmail = input.email.trim().toLowerCase();
  if (!/^[A-Z0-9._%+-]+@(?:[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?\.)+[A-Z]{2,}$/i.test(requestedEmail)) {
    throw new Error("Enter a valid email address.");
  }
  const phoneE164 = normalizeCustomerPhoneE164(input.phone);
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const currentEmail = sessionData.session?.user.email?.trim().toLowerCase() ?? "";
  if (!sessionData.session) throw new Error("Sign in to update your profile.");
  const profile = await authenticatedFunctionFetch<{ user_id: string; display_name: string; phone_e164: string | null }>(
    "neighbourhood-help-customer-workflows", "POST",
    { action: "update_profile", displayName, phoneE164 },
  );
  if (requestedEmail === currentEmail) {
    return { display_name: profile.display_name, phone_e164: profile.phone_e164, emailChangeRequested: false, pendingEmail: null };
  }
  const { error: emailError } = await supabase.auth.updateUser(
    { email: requestedEmail },
    { emailRedirectTo: AUTH_REDIRECT_URL },
  );
  if (emailError) {
    throw new Error("Your name and phone were saved, but the email change could not be requested: " + emailError.message);
  }
  return { display_name: profile.display_name, phone_e164: profile.phone_e164, emailChangeRequested: true, pendingEmail: requestedEmail };
}

export async function getPublicHelperProfile(helperId: string): Promise<RemotePublicHelperProfile> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(helperId)) {
    throw new Error("This helper profile is not available for this request.");
  }
  return authenticatedFunctionFetch<RemotePublicHelperProfile>(
    `neighbourhood-help-customer-workflows?helperId=${encodeURIComponent(helperId)}`,
    "GET",
  );
}

export async function createCustomerReview(input: { requestId: string; rating: number; comment?: string }): Promise<RemoteCustomerReview> {
  return authenticatedFunctionFetch("neighbourhood-help-customer-workflows", "POST", { action: "create_review", ...input });
}
export async function createCustomerSupportCase(input: { requestId?: string | null; category: string; message: string; priority?: "low" | "normal" | "high" | "urgent" }): Promise<{ id: string; request_id: string | null; category: string; priority: string; status: string; created_at: string; first_message?: { id: string; body: string; created_at: string } }> {
  return authenticatedFunctionFetch("neighbourhood-help-customer-workflows", "POST", { action: "create_support_case", ...input });
}
export async function sendCustomerSupportMessage(caseId: string, message: string): Promise<RemoteSupportMessage> {
  return authenticatedFunctionFetch("neighbourhood-help-customer-workflows", "POST", { action: "send_support_message", caseId, message });
}

export interface RemoteHelperSupportCase {
  id: string; request_id: string | null; category: string; priority: string; status: string; created_at: string; updated_at: string;
}
export interface RemoteHelperSupportData {
  cases: RemoteHelperSupportCase[];
  messages: RemoteSupportMessage[];
}
export async function getMyHelperSupport(): Promise<RemoteHelperSupportData> {
  return authenticatedFunctionFetch<RemoteHelperSupportData>("neighbourhood-help-helper-support", "GET");
}
export async function createHelperSupportCase(input: { requestId?: string | null; category: string; message: string; priority?: "low" | "normal" | "high" | "urgent" }): Promise<{ id: string; request_id: string | null; category: string; priority: string; status: string; created_at: string; first_message?: { id: string; body: string; created_at: string } }> {
  return authenticatedFunctionFetch("neighbourhood-help-helper-support", "POST", { action: "create_support_case", ...input });
}
export async function sendHelperSupportMessage(caseId: string, message: string): Promise<RemoteSupportMessage> {
  return authenticatedFunctionFetch("neighbourhood-help-helper-support", "POST", { action: "send_support_message", caseId, message });
}
export async function saveCustomerRoutine(input: { routineId?: string | null; serviceId: string; area: string; title: string; address: string; frequency: string; scheduledAt: string; timezone: string }): Promise<RemoteCustomerRoutine> {
  return authenticatedFunctionFetch("neighbourhood-help-customer-workflows", "POST", { action: "save_routine", ...input });
}
export async function setCustomerRoutineStatus(routineId: string, status: "active" | "paused" | "cancelled"): Promise<{ id: string; status: string; next_run_at: string }> {
  return authenticatedFunctionFetch("neighbourhood-help-customer-workflows", "POST", { action: "set_routine_status", routineId, status });
}
export async function updateCustomerNotificationPreferences(preferences: { requestUpdates: boolean; routineReminders: boolean; communityNews: boolean; smsRequestUpdates: boolean; smsRoutineReminders: boolean }): Promise<{ request_updates: boolean; routine_reminders: boolean; community_news: boolean; sms_request_updates: boolean; sms_routine_reminders: boolean; updated_at: string }> {
  return authenticatedFunctionFetch("neighbourhood-help-customer-workflows", "POST", { action: "update_notification_preferences", ...preferences });
}


export interface RemotePrivacyRequest {
  id: string; request_type: "data_export" | "account_deletion"; status: string;
  reason?: string | null; requested_at: string; updated_at: string;
  completed_at?: string | null; result_reference?: string | null;
}
export async function getMyPrivacyRequests(): Promise<RemotePrivacyRequest[]> {
  return authenticatedFunctionFetch<RemotePrivacyRequest[]>("neighbourhood-help-privacy", "GET");
}
export async function requestMyDataExport(reason?: string): Promise<{ request: RemotePrivacyRequest; export: Record<string, unknown> }> {
  return authenticatedFunctionFetch("neighbourhood-help-privacy", "POST", { action: "request_export", reason });
}
export async function requestMyAccountDeletion(reason?: string): Promise<RemotePrivacyRequest & { message?: string; already_pending?: boolean }> {
  return authenticatedFunctionFetch("neighbourhood-help-privacy", "POST", { action: "request_deletion", reason });
}
export async function cancelMyPrivacyRequest(requestId: string): Promise<{ id: string; status: string; updated_at: string }> {
  return authenticatedFunctionFetch("neighbourhood-help-privacy", "POST", { action: "cancel_request", requestId });
}


export interface PaystackQuote {
  status: "ready" | "not_configured" | "payment_pending" | "initializing" | "paid" | "refund_pending" | "no_payment_required" | "quote_pending";
  request_id: string;
  service_name: string;
  pricing_id?: string | null;
  intent_id?: string | null;
  amount_minor?: number | null;
  currency?: string | null;
  reference?: string | null;
  authorization_url?: string | null;
  paid_at?: string | null;
  message?: string;
  quote?: { id: string; scope_description: string; labour_minor: number; materials_minor: number; transport_minor: number; platform_fee_minor: number; total_minor: number; currency: string; expires_at: string };
}
export interface PaystackCheckout {
  status: "ready" | "initializing" | "payment_pending" | "captured" | "refund_pending" | "failed" | "abandoned";
  intent_id: string;
  request_id: string;
  authorization_url?: string;
  amount_minor: number;
  currency: string;
  reference: string;
}
export async function getPaystackQuote(requestId: string): Promise<PaystackQuote> {
  return authenticatedFunctionFetch<PaystackQuote>("neighbourhood-help-payments", "POST", { action: "quote", requestId });
}
export async function createPaystackCheckout(requestId: string, pricingId: string): Promise<PaystackCheckout> {
  return authenticatedFunctionFetch<PaystackCheckout>("neighbourhood-help-payments", "POST", { action: "create_checkout", requestId, pricingId });
}
export async function verifyPaystackPayment(paymentIntentId: string): Promise<{ status: string; request_id: string; matching?: unknown; intent_id?: string; amount_minor?: number; currency?: string; reference?: string }> {
  return authenticatedFunctionFetch("neighbourhood-help-payments", "POST", { action: "verify", paymentIntentId });
}




export interface HelperPayoutBank { name: string; code: string; }
export interface HelperPayoutAccount {
  bank_name: string;
  account_name: string;
  account_number_last4: string;
  currency: string;
}
export interface HelperPayoutEarning {
  request_id: string;
  gross_minor: number;
  fee_minor: number;
  net_minor: number;
  currency: string;
  status: "pending" | "processing" | "paid" | "failed" | "reversed";
  created_at: string;
}
export interface HelperPayoutWithdrawal {
  id: string;
  amount_minor: number;
  currency: string;
  status: "pending" | "processing" | "paid" | "failed" | "reversed";
  provider_reference: string;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
}
export interface HelperPayoutWallet {
  total_earned_minor: number;
  available_minor: number;
  pending_withdrawal_minor: number;
  withdrawn_minor: number;
  currency: string;
  payout_account: HelperPayoutAccount | null;
  recent_earnings: HelperPayoutEarning[];
  recent_withdrawals: HelperPayoutWithdrawal[];
}
export async function getHelperPayoutWallet(): Promise<HelperPayoutWallet> {
  return authenticatedFunctionFetch<HelperPayoutWallet>("neighbourhood-help-helper-payouts", "POST", { action: "wallet" });
}
export async function getHelperPayoutBanks(): Promise<{ banks: HelperPayoutBank[] }> {
  return authenticatedFunctionFetch("neighbourhood-help-helper-payouts", "POST", { action: "banks" });
}
export async function resolveHelperPayoutBankAccount(accountNumber: string, bankCode: string): Promise<{ account_name: string; account_number_last4: string }> {
  return authenticatedFunctionFetch("neighbourhood-help-helper-payouts", "POST", { action: "resolve_account", accountNumber, bankCode });
}
export async function saveHelperPayoutBankAccount(accountNumber: string, bankCode: string, bankName: string, confirmOwnership: boolean): Promise<{ saved: boolean; payout_account: HelperPayoutAccount }> {
  return authenticatedFunctionFetch("neighbourhood-help-helper-payouts", "POST", { action: "save_account", accountNumber, bankCode, bankName, confirmOwnership });
}
export async function withdrawHelperPayout(): Promise<{ status: string; amount_minor?: number; currency?: string; reference?: string; message?: string }> {
  return authenticatedFunctionFetch("neighbourhood-help-helper-payouts", "POST", { action: "withdraw" });
}

export interface SupportContact { phone_e164: string | null; }
export async function getSupportContact(): Promise<SupportContact> { return readEndpoint<SupportContact>("support_contact"); }
export interface AdminService { id: string; name: string; description: string; icon: string; active: boolean; updated_at?: string; }
export interface AdminArea { id: string; name: string; parent_area_id: string | null; active: boolean; }
export interface AdminFixedPrice { id: string; service_id: string; amount_minor: number; currency: string; active: boolean; updated_at?: string; }
export interface AdminPendingQuote {
  id: string; request_id: string; customer_id: string; scope_description: string;
  labour_minor: number; materials_minor: number; transport_minor: number; platform_fee_minor: number;
  total_minor: number; currency: string; status: string; expires_at: string; created_at: string;
}
export interface AdminOverview {
  services: AdminService[]; areas: AdminArea[]; fixed_prices: AdminFixedPrice[];
  pending_quotes: AdminPendingQuote[]; support_contact: SupportContact;
  requests: Array<{ id: string; service_id: string; task_title: string; description: string; customer_id: string; status: string; payment_state: string; created_at: string; areas?: { name: string } | null; services?: { name: string } | null }>;
}
export interface AdminSupportCase { id: string; customer_id: string; request_id: string | null; category: string; priority: string; status: string; assigned_agent_id: string | null; created_at: string; updated_at: string; }
export interface AdminSupportMessage { id: string; case_id: string; author_id: string; body: string; created_at: string; }
export interface AdminSupportQueue { support_cases: AdminSupportCase[]; support_messages: AdminSupportMessage[]; }
export async function getAdminOverview(): Promise<AdminOverview> { return authenticatedFunctionFetch<AdminOverview>("neighbourhood-help-admin?action=overview", "GET"); }
export async function getAdminSupportQueue(): Promise<AdminSupportQueue> { return authenticatedFunctionFetch<AdminSupportQueue>("neighbourhood-help-admin?action=support", "GET"); }
export async function saveAdminService(input: { id: string; name: string; description: string; icon: string; active: boolean }): Promise<AdminService> { return authenticatedFunctionFetch("neighbourhood-help-admin", "POST", { action: "save_service", ...input }); }
export async function saveAdminArea(input: { id?: string | null; name: string; parentAreaId?: string | null; active: boolean }): Promise<AdminArea> { return authenticatedFunctionFetch("neighbourhood-help-admin", "POST", { action: "save_area", ...input }); }
export async function setAdminFixedPrice(input: { serviceId: string; amountMinor: number; currency: string }): Promise<AdminFixedPrice> { return authenticatedFunctionFetch("neighbourhood-help-admin", "POST", { action: "set_fixed_price", ...input }); }
export async function clearAdminFixedPrice(serviceId: string): Promise<{ service_id: string; deactivated: number }> { return authenticatedFunctionFetch("neighbourhood-help-admin", "POST", { action: "clear_fixed_price", serviceId }); }
export async function setAdminSupportPhone(phone: string | null): Promise<{ configured: boolean }> { return authenticatedFunctionFetch("neighbourhood-help-admin", "POST", { action: "set_support_phone", phone }); }
export async function createAdminServiceQuote(input: { requestId: string; scopeDescription: string; labourMinor: number; materialsMinor: number; transportMinor: number; platformFeeMinor: number; currency: string; expiresAt: string }): Promise<AdminPendingQuote> { return authenticatedFunctionFetch("neighbourhood-help-admin", "POST", { action: "create_quote", ...input }); }
export async function replyAdminSupportCase(caseId: string, message: string): Promise<AdminSupportMessage> { return authenticatedFunctionFetch("neighbourhood-help-admin", "POST", { action: "reply_support", caseId, message }); }
export async function closeAdminSupportCase(caseId: string, resolved = true): Promise<{ id: string; status: string }> { return authenticatedFunctionFetch("neighbourhood-help-admin", "POST", { action: "close_support", caseId, resolved }); }
export async function respondToServiceQuote(quoteId: string, decision: "approved" | "rejected"): Promise<{ id: string; request_id: string; status: string; pricing_id?: string | null }> { return authenticatedFunctionFetch("neighbourhood-help-payments", "POST", { action: "respond_quote", quoteId, decision }); }
