import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anonKey || !serviceKey) throw new Error("Admin API environment is not configured.");
const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers }); }
function fail(code: string, message: string, status = 400) { return json({ error: { code, message } }, status); }
function isUuid(value: unknown): value is string { return typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value); }
function safeText(value: unknown, min: number, max: number): value is string { return typeof value === "string" && value.trim().length >= min && value.trim().length <= max; }
function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number { return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max; }
async function actorFrom(request: Request) {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") ?? "");
  if (!match) return { error: fail("AUTH_REQUIRED", "Sign in to access this workspace.", 401) };
  const { data, error } = await authClient.auth.getUser(match[1].trim());
  if (error || !data.user) return { error: fail("INVALID_SESSION", "Your session is invalid or expired.", 401) };
  const [{ data: account, error: accountError }, { data: roleRows, error: roleError }] = await Promise.all([
    db.from("users").select("id,status,email_verified_at,deleted_at").eq("id", data.user.id).maybeSingle(),
    db.from("user_roles").select("role").eq("user_id", data.user.id),
  ]);
  if (accountError || roleError) return { error: fail("ACCOUNT_CHECK_FAILED", "Your account permissions could not be checked.", 503) };
  if (!account || account.status !== "active" || !account.email_verified_at || account.deleted_at) return { error: fail("ACTIVE_VERIFIED_ACCOUNT_REQUIRED", "Verify your email and use an active account.", 403) };
  return { actor: { id: data.user.id, roles: (roleRows ?? []).map((row: { role: string }) => row.role) } };
}
function requireRole(roles: string[], allowed: string[]) { return allowed.some((role) => roles.includes(role)); }
async function runRpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(name, args);
  if (error) {
    const message = error.message ?? "";
    if (message.includes("ADMIN_ACCESS_REQUIRED")) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    if (message.includes("SUPPORT_ACCESS_REQUIRED")) return fail("SUPPORT_ACCESS_REQUIRED", "A support-agent account is required.", 403);
    if (message.includes("CUSTOMER_ACCESS_REQUIRED")) return fail("CUSTOMER_ACCESS_REQUIRED", "A verified customer account is required.", 403);
    if (message.includes("NOT_FOUND")) return fail("NOT_FOUND", "The requested record could not be found.", 404);
    if (message.includes("NOT_PENDING") || message.includes("EXPIRED") || message.includes("NOT_PAYABLE") || message.includes("NOT_QUOTABLE")) return fail("STATE_CONFLICT", "This item has changed and can no longer be updated. Refresh and try again.", 409);
    if (message.includes("INVALID_")) return fail("INVALID_INPUT", "Check the supplied details and try again.", 400);
    console.error("Admin RPC failed", { name, code: error.code, message: error.message });
    return fail("ADMIN_ACTION_FAILED", "The change could not be saved. Please refresh and try again.", 503);
  }
  return json({ data });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "GET" && request.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use GET or POST.", 405);
  const actorResult = await actorFrom(request);
  if ("error" in actorResult) return actorResult.error;
  const actor = actorResult.actor;
  const urlObj = new URL(request.url);
  if (request.method === "GET") {
    const action = urlObj.searchParams.get("action") ?? "overview";
    if (action === "overview") {
      if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
      const [services, areas, prices, quotes, settings, requests] = await Promise.all([
        db.from("services").select("id,name,description,icon,active,updated_at").order("name"),
        db.from("areas").select("id,name,parent_area_id,active,created_at").order("name"),
        db.from("service_pricing").select("id,service_id,amount_minor,currency,active,updated_at").is("request_id", null).order("updated_at", { ascending: false }),
        db.from("service_quotes").select("id,request_id,customer_id,scope_description,labour_minor,materials_minor,transport_minor,platform_fee_minor,total_minor,currency,status,expires_at,created_at").eq("status", "pending_customer_approval").order("created_at", { ascending: false }).limit(100),
        db.from("app_settings").select("setting_value").eq("setting_key", "support_contact").maybeSingle(),
        db.from("service_requests").select("id,service_id,task_title,description,customer_id,status,payment_state,created_at,areas(name),services(name)").eq("status", "matching").eq("payment_state", "unpaid").order("created_at", { ascending: false }).limit(100),
      ]);
      const failed = [services, areas, prices, quotes, requests].some((item) => item.error);
      if (failed) return fail("ADMIN_DATA_UNAVAILABLE", "The operations data could not be loaded.", 503);
      return json({ data: {
        services: services.data ?? [], areas: areas.data ?? [], fixed_prices: prices.data ?? [],
        pending_quotes: quotes.data ?? [], requests: requests.data ?? [],
        support_contact: settings.data?.setting_value ?? { phone_e164: null },
      } });
    }


    if (action === "reviews") {
      if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
      const { data: reviewRows, error: reviewsError, count } = await db.from("reviews")
        .select("id,request_id,customer_id,helper_id,rating,comment,moderation_state,created_at", { count: "exact" })
        .order("created_at", { ascending: false }).limit(200);
      if (reviewsError) return fail("ADMIN_REVIEWS_UNAVAILABLE", "Customer reviews could not be loaded.", 503);
      const rows = (reviewRows ?? []) as Array<Record<string, any>>;
      const customerIds = Array.from(new Set(rows.map((row) => row.customer_id).filter(Boolean)));
      const helperIds = Array.from(new Set(rows.map((row) => row.helper_id).filter(Boolean)));
      const requestIds = Array.from(new Set(rows.map((row) => row.request_id).filter(Boolean)));
      const [customerProfiles, customerUsers, helperProfiles, requests, pendingReviews] = await Promise.all([
        customerIds.length ? db.from("customer_profiles").select("user_id,display_name").in("user_id", customerIds) : Promise.resolve({ data: [], error: null }),
        customerIds.length ? db.from("users").select("id,email").in("id", customerIds) : Promise.resolve({ data: [], error: null }),
        helperIds.length ? db.from("helper_profiles").select("user_id,public_name").in("user_id", helperIds) : Promise.resolve({ data: [], error: null }),
        requestIds.length ? db.from("service_requests").select("id,task_title").in("id", requestIds) : Promise.resolve({ data: [], error: null }),
        db.from("reviews").select("id", { count: "exact", head: true }).eq("moderation_state", "pending"),
      ]);
      if (customerProfiles.error || customerUsers.error || helperProfiles.error || requests.error || pendingReviews.error) {
        return fail("ADMIN_REVIEWS_UNAVAILABLE", "Customer review details could not be loaded.", 503);
      }
      const customerNames = new Map((customerProfiles.data ?? []).map((row: Record<string, any>) => [row.user_id, row.display_name]));
      const customerEmails = new Map((customerUsers.data ?? []).map((row: Record<string, any>) => [row.id, row.email]));
      const helperNames = new Map((helperProfiles.data ?? []).map((row: Record<string, any>) => [row.user_id, row.public_name]));
      const requestTitles = new Map((requests.data ?? []).map((row: Record<string, any>) => [row.id, row.task_title]));
      return json({ data: {
        reviews: rows.map((row) => ({
          ...row,
          customer_name: customerNames.get(row.customer_id) ?? "Customer",
          customer_email: customerEmails.get(row.customer_id) ?? null,
          helper_name: helperNames.get(row.helper_id) ?? "Helper",
          request_title: requestTitles.get(row.request_id) ?? null,
        })),
        total: count ?? 0,
        pending_count: pendingReviews.count ?? 0,
      } });
    }

    if (action === "users") {
      if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
      const requestedPage = Number(urlObj.searchParams.get("page") ?? "1");
      const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 10000) : 1;
      const pageSize = 50;
      const start = (page - 1) * pageSize;
      const { data: accounts, error: accountsError, count } = await db.from("users")
        .select("id,email,phone_e164,status,email_verified_at,phone_verified_at,created_at,deleted_at", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(start, start + pageSize - 1);
      if (accountsError) return fail("ADMIN_USERS_UNAVAILABLE", "The user directory could not be loaded.", 503);
      const accountRows = (accounts ?? []) as Array<Record<string, any>>;
      const ids = accountRows.map((item) => item.id);
      if (!ids.length) return json({ data: { users: [], total: count ?? 0, page, page_size: pageSize } });
      const [customers, helpers, roleRows] = await Promise.all([
        db.from("customer_profiles").select("user_id,display_name").in("user_id", ids),
        db.from("helper_profiles").select("user_id,public_name,approval_state,availability_state,rating_average,completed_jobs").in("user_id", ids),
        db.from("user_roles").select("user_id,role").in("user_id", ids),
      ]);
      if (customers.error || helpers.error || roleRows.error) return fail("ADMIN_USERS_UNAVAILABLE", "User profile and role information could not be loaded.", 503);
      const customerById = new Map((customers.data ?? []).map((item: Record<string, any>) => [item.user_id, item]));
      const helperById = new Map((helpers.data ?? []).map((item: Record<string, any>) => [item.user_id, item]));
      const rolesById = new Map<string, string[]>();
      for (const item of roleRows.data ?? []) {
        const current = rolesById.get(item.user_id) ?? [];
        current.push(item.role);
        rolesById.set(item.user_id, current);
      }
      return json({ data: {
        users: accountRows.map((account) => {
          const customer = customerById.get(account.id);
          const helper = helperById.get(account.id);
          return {
            id: account.id,
            email: account.email,
            phone_e164: account.phone_e164,
            status: account.status,
            email_verified_at: account.email_verified_at,
            phone_verified_at: account.phone_verified_at,
            created_at: account.created_at,
            deleted_at: account.deleted_at,
            display_name: customer?.display_name ?? helper?.public_name ?? null,
            helper_approval_state: helper?.approval_state ?? null,
            helper_availability_state: helper?.availability_state ?? null,
            helper_rating_average: helper?.rating_average ?? null,
            helper_completed_jobs: helper?.completed_jobs ?? null,
            roles: rolesById.get(account.id) ?? [],
          };
        }),
        total: count ?? 0,
        page,
        page_size: pageSize,
      } });
    }

    if (action === "jobs") {
      if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const fields = "id,customer_id,service_id,area_id,task_title,description,address_snapshot,scheduled_at,status,payment_state,customer_latitude,customer_longitude,agreed_price_minor,agreed_currency,created_at,updated_at,completed_at,cancelled_at,services(name),areas(name)";
      const [active, completed, cancelled] = await Promise.all([
        db.from("service_requests").select(fields).in("status", ["matching","assigned","on_the_way","in_progress","awaiting_confirmation"]).order("created_at", { ascending: false }).limit(150),
        db.from("service_requests").select(fields).eq("status", "completed").gte("completed_at", cutoff).order("completed_at", { ascending: false }).limit(30),
        db.from("service_requests").select(fields).eq("status", "cancelled").gte("cancelled_at", cutoff).order("cancelled_at", { ascending: false }).limit(20),
      ]);
      if (active.error || completed.error || cancelled.error) return fail("ADMIN_JOBS_UNAVAILABLE", "Service jobs could not be loaded.", 503);
      const requestMap = new Map<string, Record<string, any>>();
      for (const row of [...(active.data ?? []), ...(completed.data ?? []), ...(cancelled.data ?? [])] as Array<Record<string, any>>) requestMap.set(row.id, row);
      const rows = Array.from(requestMap.values()).sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0,200);
      if (!rows.length) return json({ data: [] });
      const requestIds = rows.map((row) => row.id);
      const customerIds = Array.from(new Set(rows.map((row) => row.customer_id)));
      const [assignments, customerProfiles, customerUsers, sessions] = await Promise.all([
        db.from("assignments").select("request_id,helper_id,status,assigned_at,ended_at").in("request_id", requestIds).order("assigned_at", { ascending: false }),
        db.from("customer_profiles").select("user_id,display_name").in("user_id", customerIds),
        db.from("users").select("id,phone_e164").in("id", customerIds),
        db.from("location_sessions").select("id,request_id,helper_id,started_at,stopped_at").in("request_id", requestIds).order("started_at", { ascending: false }),
      ]);
      if (assignments.error || customerProfiles.error || customerUsers.error || sessions.error) return fail("ADMIN_JOBS_UNAVAILABLE", "Job participants or location sessions could not be loaded.", 503);
      const assignmentByRequest = new Map<string, Record<string, any>>();
      for (const item of assignments.data ?? []) if (!assignmentByRequest.has(item.request_id)) assignmentByRequest.set(item.request_id, item);
      const helperIds = Array.from(new Set(Array.from(assignmentByRequest.values()).map((item) => item.helper_id)));
      const [helperProfiles, helperUsers] = await Promise.all([
        helperIds.length ? db.from("helper_profiles").select("user_id,public_name,approval_state").in("user_id", helperIds) : Promise.resolve({ data: [], error: null }),
        helperIds.length ? db.from("users").select("id,phone_e164").in("id", helperIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (helperProfiles.error || helperUsers.error) return fail("ADMIN_JOBS_UNAVAILABLE", "Helper contact details could not be loaded.", 503);
      const sessionByRequest = new Map<string, Record<string, any>>();
      for (const item of sessions.data ?? []) {
        const assignment = assignmentByRequest.get(item.request_id);
        if (assignment && assignment.helper_id === item.helper_id && !sessionByRequest.has(item.request_id)) sessionByRequest.set(item.request_id, item);
      }
      const sessionIds = Array.from(new Set(Array.from(sessionByRequest.values()).map((item) => item.id)));
      const now = new Date().toISOString();
      const { data: points, error: pointsError } = sessionIds.length
        ? await db.from("location_updates").select("session_id,latitude,longitude,accuracy_m,recorded_at,expires_at").in("session_id", sessionIds).gt("expires_at", now).order("recorded_at", { ascending: false }).limit(10000)
        : { data: [], error: null };
      if (pointsError) return fail("ADMIN_LOCATION_UNAVAILABLE", "Recent route positions could not be loaded.", 503);
      const latestBySession = new Map<string, Record<string, any>>();
      for (const point of points ?? []) if (!latestBySession.has(point.session_id)) latestBySession.set(point.session_id, point);
      const customers = new Map((customerProfiles.data ?? []).map((item: Record<string, any>) => [item.user_id, item]));
      const customerPhones = new Map((customerUsers.data ?? []).map((item: Record<string, any>) => [item.id, item.phone_e164]));
      const helpers = new Map((helperProfiles.data ?? []).map((item: Record<string, any>) => [item.user_id, item]));
      const helperPhones = new Map((helperUsers.data ?? []).map((item: Record<string, any>) => [item.id, item.phone_e164]));
      return json({ data: rows.map((row) => {
        const assignment = assignmentByRequest.get(row.id);
        const session = sessionByRequest.get(row.id);
        const point = session ? latestBySession.get(session.id) : null;
        const customer = customers.get(row.customer_id);
        const helper = assignment ? helpers.get(assignment.helper_id) : null;
        return {
          ...row,
          service_name: row.services?.name ?? row.task_title,
          area_name: row.areas?.name ?? null,
          customer_name: customer?.display_name ?? "Customer",
          customer_phone: customerPhones.get(row.customer_id) ?? null,
          assignment: assignment ? { helper_id: assignment.helper_id, status: assignment.status, assigned_at: assignment.assigned_at } : null,
          helper_name: helper?.public_name ?? null,
          helper_phone: assignment ? helperPhones.get(assignment.helper_id) ?? null : null,
          location_session_started_at: session?.started_at ?? null,
          location_session_stopped_at: session?.stopped_at ?? null,
          location_is_live: Boolean(session && !session.stopped_at && point && Date.now() - Date.parse(point.recorded_at) < 90000),
          latest_location: point ? { latitude: Number(point.latitude), longitude: Number(point.longitude), accuracy_m: point.accuracy_m, recorded_at: point.recorded_at } : null,
          has_route_history: Boolean(session && point),
        };
      }) });
    }
    if (action === "tracking") {
      if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
      const requestId = urlObj.searchParams.get("requestId");
      if (!isUuid(requestId)) return fail("INVALID_REQUEST_ID", "A valid service request ID is required.");
      const { data: job, error: jobError } = await db.from("service_requests")
        .select("id,customer_id,service_id,area_id,task_title,description,address_snapshot,scheduled_at,status,payment_state,customer_latitude,customer_longitude,agreed_price_minor,agreed_currency,created_at,updated_at,completed_at,cancelled_at,services(name),areas(name)")
        .eq("id", requestId).maybeSingle();
      if (jobError) return fail("ADMIN_TRACKING_UNAVAILABLE", "The service request could not be loaded.", 503);
      if (!job) return fail("REQUEST_NOT_FOUND", "This service request was not found.", 404);
      const [assignmentResult, customerProfileResult, customerUserResult, sessionResult] = await Promise.all([
        db.from("assignments").select("id,helper_id,status,assigned_at,ended_at").eq("request_id", requestId).order("assigned_at", { ascending: false }).limit(1).maybeSingle(),
        db.from("customer_profiles").select("display_name").eq("user_id", job.customer_id).maybeSingle(),
        db.from("users").select("phone_e164").eq("id", job.customer_id).maybeSingle(),
        db.from("location_sessions").select("id,helper_id,started_at,stopped_at,consent_version").eq("request_id", requestId).order("started_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (assignmentResult.error || customerProfileResult.error || customerUserResult.error || sessionResult.error) return fail("ADMIN_TRACKING_UNAVAILABLE", "Tracking participants could not be loaded.", 503);
      const assignment = assignmentResult.data;
      const session = sessionResult.data;
      let helper: Record<string, any> | null = null;
      let helperPhone: string | null = null;
      if (assignment) {
        const [profileResult, userResult] = await Promise.all([
          db.from("helper_profiles").select("public_name,approval_state").eq("user_id", assignment.helper_id).maybeSingle(),
          db.from("users").select("phone_e164").eq("id", assignment.helper_id).maybeSingle(),
        ]);
        if (profileResult.error || userResult.error) return fail("ADMIN_TRACKING_UNAVAILABLE", "The assigned helper could not be loaded.", 503);
        helper = profileResult.data;
        helperPhone = userResult.data?.phone_e164 ?? null;
      }
      const { data: routePoints, error: routeError } = session
        ? await db.from("location_updates").select("latitude,longitude,accuracy_m,recorded_at,expires_at").eq("session_id", session.id).gt("expires_at", new Date().toISOString()).order("recorded_at", { ascending: true }).limit(1800)
        : { data: [], error: null };
      if (routeError) return fail("ADMIN_TRACKING_UNAVAILABLE", "The consented route history could not be loaded.", 503);
      const points = (routePoints ?? []).map((point: Record<string, any>) => ({
        latitude: Number(point.latitude), longitude: Number(point.longitude),
        accuracy_m: point.accuracy_m === null ? null : Number(point.accuracy_m),
        recorded_at: point.recorded_at,
      }));
      const latest = points.length ? points[points.length - 1] : null;
      const address = job.address_snapshot && typeof job.address_snapshot === "object" ? job.address_snapshot : {};
      return json({ data: {
        request: {
          id: job.id, task_title: job.task_title, description: job.description,
          service_name: job.services?.name ?? job.task_title, area_name: job.areas?.name ?? null,
          status: job.status, payment_state: job.payment_state, scheduled_at: job.scheduled_at,
          created_at: job.created_at, completed_at: job.completed_at, cancelled_at: job.cancelled_at,
          agreed_price_minor: job.agreed_price_minor, agreed_currency: job.agreed_currency,
        },
        customer: {
          name: customerProfileResult.data?.display_name ?? "Customer",
          phone: customerUserResult.data?.phone_e164 ?? null,
          address,
          latitude: job.customer_latitude === null ? null : Number(job.customer_latitude),
          longitude: job.customer_longitude === null ? null : Number(job.customer_longitude),
        },
        helper: helper ? {
          id: assignment.helper_id, name: helper.public_name, phone: helperPhone,
          approval_state: helper.approval_state,
          assignment_status: assignment.status, assigned_at: assignment.assigned_at,
        } : null,
        tracking: {
          consented: Boolean(session?.consent_version),
          started_at: session?.started_at ?? null,
          stopped_at: session?.stopped_at ?? null,
          is_live: Boolean(session && !session.stopped_at && latest && Date.now() - Date.parse(latest.recorded_at) < 90000),
          last_seen_at: latest?.recorded_at ?? null,
          point_count: points.length,
        },
        route_points: points,
      } });
    }
    if (action === "payments") {
      if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
      const [intents, refunds, payouts] = await Promise.all([
        db.from("payment_intents").select("id,request_id,customer_id,provider,provider_reference,amount_minor,currency,status,created_at,updated_at,paid_at").order("created_at", { ascending: false }).limit(200),
        db.from("refunds").select("id,payment_intent_id,amount_minor,reason_code,status,provider_reference,created_at").order("created_at", { ascending: false }).limit(100),
        db.from("helper_payouts").select("id,helper_id,request_id,gross_minor,fee_minor,net_minor,currency,status,provider_reference,created_at,updated_at").order("created_at", { ascending: false }).limit(100),
      ]);
      if (intents.error || refunds.error || payouts.error) return fail("ADMIN_PAYMENTS_UNAVAILABLE", "Payment, refund and payout records could not be loaded.", 503);
      return json({ data: { payments: intents.data ?? [], refunds: refunds.data ?? [], payouts: payouts.data ?? [] } });
    }

    if (action === "support") {
      if (!requireRole(actor.roles, ["support_agent", "operations_admin"])) return fail("SUPPORT_ACCESS_REQUIRED", "A support-agent account is required.", 403);
      let caseQuery = db.from("support_cases").select("id,customer_id,request_id,category,priority,status,assigned_agent_id,created_at,updated_at").order("updated_at", { ascending: false }).limit(100);
      if (!actor.roles.includes("operations_admin")) caseQuery = caseQuery.or(`assigned_agent_id.is.null,assigned_agent_id.eq.${actor.id}`);
      const { data: cases, error: casesError } = await caseQuery;
      if (casesError) return fail("SUPPORT_QUEUE_UNAVAILABLE", "Support cases could not be loaded.", 503);
      const ids = (cases ?? []).map((item: { id: string }) => item.id);
      const customerIds = Array.from(new Set((cases ?? []).map((item: Record<string, any>) => item.customer_id)));
      const [messagesResult, profilesResult, usersResult] = await Promise.all([
        ids.length
          ? db.from("support_messages").select("id,case_id,author_id,body,created_at").in("case_id", ids).order("created_at", { ascending: true }).limit(1500)
          : Promise.resolve({ data: [], error: null }),
        customerIds.length ? db.from("customer_profiles").select("user_id,display_name").in("user_id", customerIds) : Promise.resolve({ data: [], error: null }),
        customerIds.length ? db.from("users").select("id,phone_e164").in("id", customerIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (messagesResult.error || profilesResult.error || usersResult.error) return fail("SUPPORT_MESSAGES_UNAVAILABLE", "Support conversations could not be loaded.", 503);
      const customerNames = new Map((profilesResult.data ?? []).map((item: Record<string, any>) => [item.user_id, item.display_name]));
      const customerPhones = new Map((usersResult.data ?? []).map((item: Record<string, any>) => [item.id, item.phone_e164]));
      const enrichedCases = (cases ?? []).map((item: Record<string, any>) => ({
        ...item, customer_name: customerNames.get(item.customer_id) ?? "Customer",
        customer_phone: customerPhones.get(item.customer_id) ?? null,
      }));
      return json({ data: { support_cases: enrichedCases, support_messages: messagesResult.data ?? [] } });
    }
    return fail("NOT_FOUND", "This admin route does not exist.", 404);
  }

  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 12000) return fail("PAYLOAD_TOO_LARGE", "The request is too large.", 413);
    input = JSON.parse(raw);
  } catch { return fail("INVALID_JSON", "Send a valid JSON request.", 400); }
  const action = input.action;
  if (action === "set_user_status") {
    if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    if (!isUuid(input.userId) || !["active", "suspended", "deleted"].includes(String(input.status))) return fail("INVALID_USER_STATUS", "Choose a valid account and status.");
    const userId = input.userId;
    const nextStatus = String(input.status);
    if (userId === actor.id) return fail("SELF_ACCOUNT_CHANGE_BLOCKED", "You cannot suspend or delete your own staff account.", 409);
    const { data: target, error: targetError } = await db.from("users").select("id,status,deleted_at").eq("id", userId).maybeSingle();
    if (targetError || !target) return fail("USER_NOT_FOUND", "The account could not be found.", 404);
    const { data: targetRoles, error: targetRolesError } = await db.from("user_roles").select("role").eq("user_id", userId);
    if (targetRolesError) return fail("USER_ROLE_CHECK_FAILED", "The account roles could not be checked.", 503);
    if ((targetRoles ?? []).some((row: { role: string }) => row.role === "operations_admin") && nextStatus !== "active") {
      const { data: adminRoleRows, error: adminRolesError } = await db.from("user_roles").select("user_id").eq("role", "operations_admin");
      if (adminRolesError) return fail("ADMIN_SAFETY_CHECK_FAILED", "Administrator safety could not be checked.", 503);
      const adminIds = (adminRoleRows ?? []).map((row: { user_id: string }) => row.user_id);
      const { count, error: adminCountError } = await db.from("users").select("id", { count: "exact", head: true }).eq("status", "active").is("deleted_at", null).in("id", adminIds);
      if (adminCountError) return fail("ADMIN_SAFETY_CHECK_FAILED", "Administrator safety could not be checked.", 503);
      if ((count ?? 0) <= 1) return fail("LAST_ADMIN_PROTECTED", "The last active operations administrator cannot be suspended or deleted.", 409);
    }
    const { error: updateError } = await db.from("users").update({ status: nextStatus, deleted_at: nextStatus === "deleted" ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq("id", userId);
    if (updateError) return fail("USER_STATUS_UPDATE_FAILED", "The account status could not be updated.", 503);
    const { error: authError } = await db.auth.admin.updateUserById(userId, { ban_duration: nextStatus === "active" ? "none" : "876000h" });
    if (authError) {
      await db.from("users").update({ status: target.status, deleted_at: target.deleted_at, updated_at: new Date().toISOString() }).eq("id", userId);
      return fail("AUTH_ACCOUNT_UPDATE_FAILED", "The account access change could not be completed. No change was kept.", 503);
    }
    const { error: auditError } = await db.from("audit_events").insert({ actor_id: actor.id, action: "user.account_status_changed", resource_type: "user", resource_id: userId, reason_code: "admin_account_status_change", metadata: { previous_status: target.status, next_status: nextStatus } });
    if (auditError) console.error("Account status audit event failed", { userId, code: auditError.code });
    return json({ data: { user_id: userId, status: nextStatus } });
  }

  if (action === "save_service") {
    if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    if (!safeText(input.id, 2, 40) || !safeText(input.name, 2, 80) || !safeText(input.description, 1, 500) || !safeText(input.icon, 1, 80) || typeof input.active !== "boolean") return fail("INVALID_SERVICE_INPUT", "Enter a valid service ID, name, description and icon.");
    return await runRpc("admin_save_service", { p_actor_id: actor.id, p_id: input.id.trim().toLowerCase(), p_name: input.name.trim(), p_description: input.description.trim(), p_icon: input.icon.trim(), p_active: input.active });
  }
  if (action === "save_area") {
    if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    if (!safeText(input.name, 2, 80) || typeof input.active !== "boolean" || (input.id !== undefined && input.id !== null && !isUuid(input.id)) || (input.parentAreaId !== undefined && input.parentAreaId !== null && !isUuid(input.parentAreaId))) return fail("INVALID_AREA_INPUT", "Enter a valid neighbourhood name.");
    return await runRpc("admin_save_area", { p_actor_id: actor.id, p_area_id: input.id ?? null, p_name: input.name.trim(), p_parent_area_id: input.parentAreaId ?? null, p_active: input.active });
  }
  if (action === "set_fixed_price") {
    if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    if (!safeText(input.serviceId, 2, 40) || !integer(input.amountMinor, 1) || typeof input.currency !== "string" || !/^[A-Z]{3}$/.test(input.currency)) return fail("INVALID_SERVICE_PRICE", "Enter a positive amount and a three-letter currency code.");
    return await runRpc("admin_set_fixed_price", { p_actor_id: actor.id, p_service_id: input.serviceId, p_amount_minor: input.amountMinor, p_currency: input.currency });
  }
  if (action === "clear_fixed_price") {
    if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    if (!safeText(input.serviceId, 2, 40)) return fail("INVALID_SERVICE_ID", "Choose a service.");
    return await runRpc("admin_clear_fixed_price", { p_actor_id: actor.id, p_service_id: input.serviceId });
  }
  if (action === "set_support_phone") {
    if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    const phone = input.phone === null || input.phone === "" ? null : input.phone;
    if (phone !== null && (typeof phone !== "string" || !/^\+[1-9][0-9]{7,14}$/.test(phone))) return fail("INVALID_SUPPORT_PHONE", "Use an international phone number such as +2348012345678.");
    return await runRpc("admin_set_support_phone", { p_actor_id: actor.id, p_phone_e164: phone });
  }
  if (action === "create_quote") {
    if (!requireRole(actor.roles, ["operations_admin"])) return fail("ADMIN_ACCESS_REQUIRED", "An operations administrator account is required.", 403);
    if (!isUuid(input.requestId) || !safeText(input.scopeDescription, 10, 3000) || !integer(input.labourMinor) || !integer(input.materialsMinor) || !integer(input.transportMinor) || !integer(input.platformFeeMinor) || typeof input.currency !== "string" || !/^[A-Z]{3}$/.test(input.currency) || typeof input.expiresAt !== "string") return fail("INVALID_SERVICE_QUOTE", "Check the quote description, itemised amounts, currency and expiry.");
    const expiry = new Date(input.expiresAt);
    if (Number.isNaN(expiry.getTime())) return fail("INVALID_SERVICE_QUOTE", "Choose a valid quote expiry time.");
    return await runRpc("admin_create_service_quote", { p_actor_id: actor.id, p_request_id: input.requestId, p_scope_description: input.scopeDescription.trim(), p_labour_minor: input.labourMinor, p_materials_minor: input.materialsMinor, p_transport_minor: input.transportMinor, p_platform_fee_minor: input.platformFeeMinor, p_currency: input.currency, p_expires_at: expiry.toISOString() });
  }
  if (action === "respond_quote") {
    if (!actor.roles.includes("customer")) return fail("CUSTOMER_ACCESS_REQUIRED", "A verified customer account is required.", 403);
    if (!isUuid(input.quoteId) || !["approved", "rejected"].includes(String(input.decision))) return fail("INVALID_QUOTE_DECISION", "Choose approve or reject for this quote.");
    return await runRpc("customer_respond_service_quote", { p_customer_id: actor.id, p_quote_id: input.quoteId, p_decision: input.decision });
  }

  if (action === "claim_support") {
    if (!requireRole(actor.roles, ["support_agent", "operations_admin"])) return fail("SUPPORT_ACCESS_REQUIRED", "A support-agent account is required.", 403);
    if (!isUuid(input.caseId)) return fail("INVALID_SUPPORT_CASE_INPUT", "Choose a valid complaint case.");
    const { data: claimed, error } = await db.from("support_cases")
      .update({ assigned_agent_id: actor.id, status: "in_progress", updated_at: new Date().toISOString() })
      .eq("id", input.caseId)
      .or("assigned_agent_id.is.null,assigned_agent_id.eq." + actor.id)
      .select("id,customer_id,request_id,category,priority,status,assigned_agent_id,created_at,updated_at")
      .maybeSingle();
    if (error) return fail("SUPPORT_CASE_CLAIM_FAILED", "The complaint could not be assigned to this account.", 503);
    if (!claimed) return fail("SUPPORT_CASE_ALREADY_ASSIGNED", "Another support agent already owns this complaint.", 409);
    await db.from("audit_events").insert({
      actor_id: actor.id, action: "support.case_claimed", resource_type: "support_case",
      resource_id: claimed.id, reason_code: "staff_claimed_case",
    });
    return json({ data: claimed });
  }

  if (action === "reply_support") {
    if (!requireRole(actor.roles, ["support_agent", "operations_admin"])) return fail("SUPPORT_ACCESS_REQUIRED", "A support-agent account is required.", 403);
    if (!isUuid(input.caseId) || !safeText(input.message, 1, 5000)) return fail("INVALID_SUPPORT_MESSAGE_INPUT", "Enter a message of up to 5,000 characters.");
    return await runRpc("send_support_case_message", { p_actor_id: actor.id, p_case_id: input.caseId, p_body: input.message.trim() });
  }
  if (action === "close_support") {
    if (!requireRole(actor.roles, ["support_agent", "operations_admin"])) return fail("SUPPORT_ACCESS_REQUIRED", "A support-agent account is required.", 403);
    if (!isUuid(input.caseId) || typeof input.resolved !== "boolean") return fail("INVALID_SUPPORT_CASE_INPUT", "Choose the support case and resolution state.");
    return await runRpc("admin_close_support_case", { p_actor_id: actor.id, p_case_id: input.caseId, p_resolved: input.resolved });
  }
  return fail("INVALID_ACTION", "This admin action is not supported.");
});
