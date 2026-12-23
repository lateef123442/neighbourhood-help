import { createClient, type Session } from "@supabase/supabase-js";

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? "";
const publishableKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ?? "";

export const configurationReady = Boolean(supabaseUrl && publishableKey);
export const supabase = configurationReady
  ? createClient(supabaseUrl, publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export type ApiError = Error & { status?: number; code?: string };

async function edgeRequest<T>(
  session: Session,
  functionSlug: string,
  path: string,
  method: "GET" | "POST" = "GET",
  body?: Record<string, unknown>,
): Promise<T> {
  if (!configurationReady || !supabase) throw new Error("Add the Supabase URL and publishable key to the portal environment.");
  const response = await fetch(supabaseUrl + "/functions/v1/" + functionSlug + path, {
    method,
    headers: {
      apikey: publishableKey,
      Authorization: "Bearer " + session.access_token,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("The server returned an unreadable response (" + response.status + ").");
  }
  const record = payload as { data?: T; error?: { message?: string; code?: string } };
  if (!response.ok || record.error) {
    const error = new Error(record.error?.message ?? "The server rejected the request.") as ApiError;
    error.status = response.status;
    error.code = record.error?.code;
    throw error;
  }
  return record.data as T;
}

export function adminGet<T>(session: Session, query: string) {
  return edgeRequest<T>(session, "neighbourhood-help-admin", "?" + query, "GET");
}

export function adminPost<T>(session: Session, body: Record<string, unknown>) {
  return edgeRequest<T>(session, "neighbourhood-help-admin", "", "POST", body);
}

export function reviewerGet<T>(session: Session) {
  return edgeRequest<T>(session, "neighbourhood-help-verification-review", "", "GET");
}

export function reviewerPost<T>(session: Session, body: Record<string, unknown>) {
  return edgeRequest<T>(session, "neighbourhood-help-verification-review", "", "POST", body);
}

export async function probeCapabilities(session: Session) {
  const [overview, support, review] = await Promise.all([
    adminGet<unknown>(session, "action=overview").then(() => true).catch((error: ApiError) => {
      if (error.status !== 403) throw error;
      return false;
    }),
    adminGet<unknown>(session, "action=support").then(() => true).catch((error: ApiError) => {
      if (error.status !== 403) throw error;
      return false;
    }),
    reviewerGet<unknown>(session).then(() => true).catch((error: ApiError) => {
      if (error.status !== 403) throw error;
      return false;
    }),
  ]);
  return { operations: overview, support, reviewer: review };
}

export type HelperEvidence = {
  id: string;
  kind: "identity_front" | "identity_back";
  mime_type: string;
  byte_size: number;
  review_state: "pending" | "accepted" | "rejected";
  created_at: string;
};

export type HelperApplication = {
  id: string;
  status: string;
  full_name: string;
  email: string;
  phone_e164: string | null;
  whatsapp_e164?: string | null;
  review_due_at?: string | null;
  submitted_at?: string | null;
  reviewer_note?: string | null;
  availability_preference: boolean;
  services: Array<{ id: string; name: string }>;
  areas: string[];
  evidence: HelperEvidence[];
};

export type ReviewQueue = { applications: HelperApplication[]; generated_at: string };

export type JobRow = {
  id: string;
  task_title: string;
  description: string;
  service_name?: string;
  area_name?: string | null;
  status: string;
  payment_state: string;
  customer_name: string;
  customer_phone?: string | null;
  customer_latitude?: number | null;
  customer_longitude?: number | null;
  helper_name?: string | null;
  helper_phone?: string | null;
  assignment?: { helper_id: string; status: string; assigned_at: string } | null;
  location_is_live?: boolean;
  latest_location?: { latitude: number; longitude: number; recorded_at: string } | null;
  has_route_history?: boolean;
  created_at: string;
  completed_at?: string | null;
};

export type TrackingData = {
  request: {
    id: string;
    task_title: string;
    description: string;
    service_name: string;
    area_name?: string | null;
    status: string;
    payment_state: string;
    scheduled_at?: string | null;
    created_at: string;
    completed_at?: string | null;
    agreed_price_minor?: number | null;
    agreed_currency?: string;
  };
  customer: {
    name: string;
    phone?: string | null;
    address?: Record<string, unknown>;
    latitude?: number | null;
    longitude?: number | null;
  };
  helper: {
    id: string;
    name: string;
    phone?: string | null;
    approval_state: string;
    assignment_status: string;
    assigned_at: string;
  } | null;
  tracking: {
    consented: boolean;
    started_at?: string | null;
    stopped_at?: string | null;
    is_live: boolean;
    last_seen_at?: string | null;
    point_count: number;
  };
  route_points: Array<{ latitude: number; longitude: number; accuracy_m?: number | null; recorded_at: string }>;
};

export type SupportCase = {
  id: string;
  customer_id: string;
  customer_name?: string;
  customer_phone?: string | null;
  request_id?: string | null;
  category: string;
  priority: string;
  status: string;
  assigned_agent_id?: string | null;
  created_at: string;
  updated_at: string;
};

export type SupportMessage = {
  id: string;
  case_id: string;
  author_id: string;
  body: string;
  created_at: string;
};

export type SupportQueue = { support_cases: SupportCase[]; support_messages: SupportMessage[] };

export type PaymentData = {
  payments: Array<{
    id: string;
    request_id: string;
    customer_id: string;
    provider: string;
    provider_reference?: string | null;
    amount_minor: number;
    currency: string;
    status: string;
    created_at: string;
    updated_at: string;
    paid_at?: string | null;
  }>;
  refunds: Array<{
    id: string;
    payment_intent_id: string;
    amount_minor: number;
    reason_code: string;
    status: string;
    provider_reference?: string | null;
    created_at: string;
  }>;
  payouts: Array<{
    id: string;
    helper_id: string;
    request_id: string;
    gross_minor: number;
    fee_minor: number;
    net_minor: number;
    currency: string;
    status: string;
    provider_reference?: string | null;
    created_at: string;
    updated_at: string;
  }>;
};


export type UserDirectoryRow = {
  id: string;
  email?: string | null;
  phone_e164?: string | null;
  status: string;
  email_verified_at?: string | null;
  created_at: string;
  deleted_at?: string | null;
  display_name?: string | null;
  helper_approval_state?: string | null;
  helper_availability_state?: string | null;
  helper_rating_average?: number | null;
  helper_completed_jobs?: number | null;
  roles: string[];
};
export type UserDirectoryData = { users: UserDirectoryRow[]; total: number; page: number; page_size: number };

export type CustomerReviewRow = {
  id: string;
  request_id: string;
  customer_id: string;
  helper_id: string;
  rating: number;
  comment: string | null;
  moderation_state: string;
  created_at: string;
  customer_name: string;
  customer_email: string | null;
  helper_name: string;
  request_title: string | null;
};
export type CustomerReviewsData = {
  reviews: CustomerReviewRow[];
  total: number;
  pending_count: number;
};

export type OverviewData = {
  services: Array<{ id: string; name: string; description: string; icon?: string; active: boolean }>;
  areas: Array<{ id: string; name: string; parent_area_id?: string | null; active: boolean }>;
  fixed_prices: Array<{ id: string; service_id: string; amount_minor: number; currency: string; active: boolean }>;
  pending_quotes: Array<{ id: string; request_id: string; total_minor: number; currency: string; status: string }>;
  requests: Array<{ id: string; task_title: string; status: string; payment_state: string }>;
  support_contact: { phone_e164?: string | null };
};

export function money(minor?: number | null, currency = "NGN") {
  if (minor === null || minor === undefined) return "—";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100);
}

export function shortId(value: string) {
  return value ? value.slice(0, 8).toUpperCase() : "—";
}

export function cleanPhone(value?: string | null) {
  return (value ?? "").replace(/[^0-9]/g, "");
}

export function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
}
