import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode, type InputHTMLAttributes } from "react";
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import {
  adminGet, adminPost, cleanPhone, configurationReady, formatDate, money,
  probeCapabilities, reviewerGet, reviewerPost, shortId, supabase,
  type HelperApplication, type JobRow, type OverviewData, type PaymentData,
  type ReviewQueue, type CustomerReviewsData, type SupportCase, type SupportMessage, type SupportQueue,
  type TrackingData, type UserDirectoryData,
} from "./api";
import type { Session } from "@supabase/supabase-js";

type Tab = "overview" | "jobs" | "helpers" | "reviews" | "complaints" | "payments" | "services" | "users";
type Capabilities = { operations: boolean; support: boolean; reviewer: boolean };
type ServiceDraft = { id: string; name: string; description: string; icon: string; active: boolean; priceNaira: string };
type AreaDraft = { id: string | null; name: string; parentAreaId: string; active: boolean };
const EMPTY_CAPS: Capabilities = { operations: false, support: false, reviewer: false };
const TILE_URL = import.meta.env.VITE_MAP_TILE_URL || "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";

function initials(value?: string) {
  return (value ?? "NH").trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "NH";
}

function applicantWhatsAppUrl(application: HelperApplication) {
  const digits = cleanPhone(application.whatsapp_e164);
  if (!digits) return null;
  const message = `Hello ${application.full_name}, this is Neighbourhood Help. We are contacting you about your helper application. Please reply here if you need to update any details.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

function statusTone(value?: string) {
  const normalized = (value ?? "").toLowerCase();
  if (["completed", "captured", "paid", "approved", "resolved", "verified", "succeeded"].includes(normalized)) return "good";
  if (["cancelled", "failed", "rejected", "refunded", "closed"].includes(normalized)) return "bad";
  if (["urgent", "disputed", "pending", "matching", "open", "created", "requires_action", "in_progress"].includes(normalized)) return "warn";
  return "neutral";
}

function Pill({ value }: { value?: string | null }) {
  const text = value?.replaceAll("_", " ") || "unknown";
  return <span className={"pill " + statusTone(value ?? undefined)}>{text}</span>;
}

function Button({ children, onClick, variant = "primary", disabled = false, busy = false, type = "button" }: {
  children: ReactNode; onClick?: () => void; variant?: "primary" | "secondary" | "quiet" | "danger";
  disabled?: boolean; busy?: boolean; type?: "button" | "submit";
}) {
  return <button className={"button " + variant} type={type} disabled={disabled || busy} onClick={onClick}>
    {busy ? <span className="spinner" /> : null}{children}
  </button>;
}

function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label className="field"><span>{label}</span><input {...props} /></label>;
}

function Empty({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state"><span className="empty-icon">⌁</span><strong>{title}</strong><p>{detail}</p></div>;
}

function MapFit({ points }: { points: [number, number][] }) {
  const map = useMap();
  const signature = points.map((point) => Array.isArray(point) ? point.join(",") : String(point)).join("|");
  useEffect(() => {
    if (points.length > 1) map.fitBounds(points, { padding: [36, 36], maxZoom: 15 });
    else if (points.length === 1) map.setView(points[0], 15);
  }, [map, signature]);
  return null;
}

function RouteMap({ tracking }: { tracking: TrackingData }) {
  const route: [number, number][] = tracking.route_points.map((point) => [point.latitude, point.longitude]);
  const customer = tracking.customer.latitude !== null && tracking.customer.latitude !== undefined
    && tracking.customer.longitude !== null && tracking.customer.longitude !== undefined
    ? [tracking.customer.latitude, tracking.customer.longitude] as [number, number] : null;
  const helper = route.length ? route[route.length - 1] : null;
  const fitPoints = [...route, ...(customer ? [customer] : [])];
  const hasCoordinates = fitPoints.length > 0;
  return <div className="map-shell">
    {hasCoordinates ? <MapContainer center={fitPoints[0]} zoom={12} scrollWheelZoom className="route-map">
      <TileLayer url={TILE_URL} attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
      <MapFit points={fitPoints} />
      {route.length > 1 ? <Polyline positions={route} pathOptions={{ color: "#0b8068", weight: 5, opacity: 0.86 }} /> : null}
      {route.length ? <CircleMarker center={route[0]} radius={8} pathOptions={{ color: "#ffffff", weight: 3, fillColor: "#5878c8", fillOpacity: 1 }}>
        <Popup>First recorded helper position</Popup>
      </CircleMarker> : null}
      {helper ? <CircleMarker center={helper} radius={9} pathOptions={{ color: "#ffffff", weight: 3, fillColor: "#0b8068", fillOpacity: 1 }}>
        <Popup>Latest helper GPS position</Popup>
      </CircleMarker> : null}
      {customer ? <CircleMarker center={customer} radius={9} pathOptions={{ color: "#ffffff", weight: 3, fillColor: "#d88a32", fillOpacity: 1 }}>
        <Popup>Customer service address</Popup>
      </CircleMarker> : null}
    </MapContainer> : <div className="map-unavailable"><span>◎</span><strong>No GPS coordinates received</strong><p>The helper must start location sharing for this active request. The address can still be viewed in the request details.</p></div>}
    <div className="map-legend">
      <span><i className="legend-helper" /> Helper route</span>
      <span><i className="legend-customer" /> Customer location</span>
      <span className="map-provider">OpenStreetMap</span>
    </div>
  </div>;
}

function LoginScreen({ onLogin, busy, error }: { onLogin: (email: string, password: string) => void; busy: boolean; error: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onLogin(email.trim(), password);
  };
  return <main className="login-layout">
    <section className="login-brand">
      <div className="brand-lockup"><span className="brand-mark">N</span><span>Neighbourhood <b>Help</b></span></div>
      <div className="login-copy">
        <span className="eyebrow light">OPERATIONS WORKSPACE</span>
        <h1>Keep every neighbourhood service moving.</h1>
        <p>One secure place to review helpers, resolve customer issues and monitor active jobs.</p>
      </div>
      <div className="login-foot">Staff access only · Secure Supabase session</div>
    </section>
    <section className="login-panel">
      <form className="login-card" onSubmit={submit}>
        <div className="login-icon">↗</div>
        <span className="eyebrow">WELCOME BACK</span>
        <h2>Sign in to operations</h2>
        <p className="muted">Use your pre-approved staff account.</p>
        <Field label="Work email" type="email" autoComplete="username" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Field label="Password" type="password" autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error ? <div className="inline-error">{error}</div> : null}
        <Button type="submit" busy={busy} disabled={!email || !password}>Sign in securely <span>→</span></Button>
        <div className="login-note"><span>♢</span> Staff permissions are checked by the server for every action.</div>
      </form>
    </section>
  </main>;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [capabilities, setCapabilities] = useState<Capabilities>(EMPTY_CAPS);
  const [capabilityChecking, setCapabilityChecking] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [selectedJobId, setSelectedJobId] = useState("");
  const [tracking, setTracking] = useState<TrackingData | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [reviewQueue, setReviewQueue] = useState<ReviewQueue | null>(null);
  const [customerReviews, setCustomerReviews] = useState<CustomerReviewsData | null>(null);
  const [selectedApplicationId, setSelectedApplicationId] = useState("");
  const [evidenceBusyId, setEvidenceBusyId] = useState<string | null>(null);
  const [evidencePreview, setEvidencePreview] = useState<{ id: string; url: string } | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewNote, setReviewNote] = useState("");
  const [supportQueue, setSupportQueue] = useState<SupportQueue | null>(null);
  const [selectedCaseId, setSelectedCaseId] = useState("");
  const [reply, setReply] = useState("");
  const [supportBusy, setSupportBusy] = useState(false);
  const [payments, setPayments] = useState<PaymentData | null>(null);
  const [userDirectory, setUserDirectory] = useState<UserDirectoryData | null>(null);
  const [userPage, setUserPage] = useState(1);
  const [userSearch, setUserSearch] = useState("");
  const [serviceDraft, setServiceDraft] = useState<ServiceDraft | null>(null);
  const [areaDraft, setAreaDraft] = useState<AreaDraft | null>(null);
  const [catalogueBusy, setCatalogueBusy] = useState(false);
  const [userActionBusyId, setUserActionBusyId] = useState<string | null>(null);

  const allowedTabs = useMemo(() => {
    const result: Array<{ id: Tab; label: string; icon: string }> = [];
    if (capabilities.operations) result.push(
      { id: "overview", label: "Overview", icon: "◫" },
      { id: "jobs", label: "Live jobs", icon: "⌖" },
      { id: "payments", label: "Payments", icon: "₦" },
      { id: "services", label: "Services", icon: "▦" },
      { id: "users", label: "Users", icon: "♙" },
      { id: "reviews", label: "Customer reviews", icon: "★" },
    );
    if (capabilities.reviewer) result.push({ id: "helpers", label: "Helper reviews", icon: "✓" });
    if (capabilities.support) result.push({ id: "complaints", label: "Complaints", icon: "✉" });
    return result;
  }, [capabilities]);

  const selectedJob = useMemo(() => jobs.find((job) => job.id === selectedJobId) ?? null, [jobs, selectedJobId]);
  const selectedApplication = useMemo(() => reviewQueue?.applications.find((item) => item.id === selectedApplicationId) ?? null, [reviewQueue, selectedApplicationId]);
  const selectedCase = useMemo(() => supportQueue?.support_cases.find((item) => item.id === selectedCaseId) ?? null, [supportQueue, selectedCaseId]);
  const selectedMessages = useMemo(() => (supportQueue?.support_messages ?? []).filter((message) => message.case_id === selectedCaseId), [supportQueue, selectedCaseId]);

  const flash = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3600);
  }, []);

  const refresh = useCallback(() => setReloadKey((value) => value + 1), []);

  const getSession = useCallback(() => session, [session]);

  useEffect(() => {
    if (!supabase) {
      setAuthChecking(false);
      return;
    }
    let active = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setLoginError(sessionError.message);
      setSession(data.session);
      setAuthChecking(false);
    }).catch((caught: Error) => {
      if (active) { setLoginError(caught.message); setAuthChecking(false); }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setCapabilities(EMPTY_CAPS);
          }
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!session) {
      setCapabilities(EMPTY_CAPS);
      setCapabilityChecking(false);
      return;
    }
    let active = true;
    setCapabilityChecking(true);
    probeCapabilities(session).then((result) => {
      if (!active) return;
      setCapabilities(result);
      setCapabilityChecking(false);
      if (result.operations) setTab("overview");
      else if (result.reviewer) setTab("helpers");
      else if (result.support) setTab("complaints");
    }).catch((caught: Error) => {
      if (active) {
        setError(caught.message);
        setCapabilityChecking(false);
      }
    });
    return () => { active = false; };
  }, [session]);

  const loadOverview = useCallback(async () => {
    if (!session) return;
    const result = await adminGet<OverviewData>(session, "action=overview");
    setOverview(result);
  }, [session]);

  const loadJobs = useCallback(async (showSpinner = true) => {
    if (!session) return;
    if (showSpinner) setLoading(true);
    try {
      const result = await adminGet<JobRow[]>(session, "action=jobs");
      setJobs(result);
      setSelectedJobId((current) => current && result.some((job) => job.id === current) ? current : result[0]?.id ?? "");
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, [session]);

  const loadTracking = useCallback(async (requestId: string, showSpinner = true) => {
    if (!session || !requestId) { setTracking(null); return; }
    if (showSpinner) setTrackingLoading(true);
    try {
      const result = await adminGet<TrackingData>(session, "action=tracking&requestId=" + encodeURIComponent(requestId));
      setTracking(result);
    } finally {
      if (showSpinner) setTrackingLoading(false);
    }
  }, [session]);

  const loadReviews = useCallback(async (showSpinner = true) => {
    if (!session) return;
    if (showSpinner) setLoading(true);
    try {
      const result = await reviewerGet<ReviewQueue>(session);
      setReviewQueue(result);
      setSelectedApplicationId((current) => current && result.applications.some((item) => item.id === current) ? current : result.applications[0]?.id ?? "");
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, [session]);

  const loadCustomerReviews = useCallback(async (showSpinner = true) => {
    if (!session) return;
    if (showSpinner) setLoading(true);
    try {
      const result = await adminGet<CustomerReviewsData>(session, "action=reviews");
      setCustomerReviews(result);
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, [session]);

  const loadSupport = useCallback(async (showSpinner = true) => {
    if (!session) return;
    if (showSpinner) setLoading(true);
    try {
      const result = await adminGet<SupportQueue>(session, "action=support");
      setSupportQueue(result);
      setSelectedCaseId((current) => current && result.support_cases.some((item) => item.id === current) ? current : result.support_cases[0]?.id ?? "");
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, [session]);

  const loadPayments = useCallback(async () => {
    if (!session) return;
    const result = await adminGet<PaymentData>(session, "action=payments");
    setPayments(result);
  }, [session]);

  const loadUsers = useCallback(async () => {
    if (!session) return;
    const result = await adminGet<UserDirectoryData>(session, "action=users&page=" + userPage);
    setUserDirectory(result);
  }, [session, userPage]);

  useEffect(() => {
    if (!session || capabilityChecking) return;
    let active = true;
    const run = async () => {
      setLoading(true);
      setError("");
      try {
        if (tab === "overview" && capabilities.operations) await loadOverview();
        else if (tab === "jobs" && capabilities.operations) await loadJobs(false);
        else if (tab === "helpers" && capabilities.reviewer) await loadReviews(false);
        else if (tab === "reviews" && capabilities.operations) await loadCustomerReviews(false);
        else if (tab === "complaints" && capabilities.support) await loadSupport(false);
        else if (tab === "payments" && capabilities.operations) await loadPayments();
        else if (tab === "services" && capabilities.operations) await loadOverview();
        else if (tab === "users" && capabilities.operations) await loadUsers();
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : "The selected workspace could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => { active = false; };
  }, [session, capabilityChecking, tab, reloadKey, capabilities, loadOverview, loadJobs, loadReviews, loadCustomerReviews, loadSupport, loadPayments, loadUsers]);

  useEffect(() => {
    if (!session || tab !== "jobs" || !selectedJobId) { setTracking(null); return; }
    void loadTracking(selectedJobId, true).catch((caught: Error) => setError(caught.message));
  }, [session, tab, selectedJobId, loadTracking]);

  useEffect(() => {
    if (!session || tab !== "jobs") return;
    const timer = window.setInterval(() => {
      void loadJobs(false).catch(() => undefined);
      if (selectedJobId) void loadTracking(selectedJobId, false).catch(() => undefined);
    }, 12000);
    return () => window.clearInterval(timer);
  }, [session, tab, selectedJobId, loadJobs, loadTracking]);

  const signIn = async (email: string, password: string) => {
    if (!supabase) return;
    setLoginBusy(true);
    setLoginError("");
    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) throw signInError;
      if (!data.session) throw new Error("No secure session was created.");
      setSession(data.session);
    } catch (caught) {
      setLoginError(caught instanceof Error ? caught.message : "Unable to sign in.");
    } finally {
      setLoginBusy(false);
    }
  };

  const signOut = async () => {
    if (supabase) await supabase.auth.signOut();
    setSession(null);
    setReviewQueue(null);
    setSupportQueue(null);
    setTracking(null);
    setPayments(null);
  };

  const saveService = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session || !serviceDraft) return;
    const id = serviceDraft.id || serviceDraft.name.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
    setCatalogueBusy(true);
    try {
      await adminPost(session, { action: "save_service", id, name: serviceDraft.name, description: serviceDraft.description, icon: serviceDraft.icon || "grid", active: serviceDraft.active });
      if (serviceDraft.priceNaira.trim()) {
        const amount = Number(serviceDraft.priceNaira);
        if (!Number.isFinite(amount) || amount <= 0) throw new Error("Enter a valid price greater than zero.");
        await adminPost(session, { action: "set_fixed_price", serviceId: id, amountMinor: Math.round(amount * 100), currency: "NGN" });
      }
      setServiceDraft(null);
      await loadOverview();
      flash("Service saved successfully.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The service could not be saved.");
    } finally { setCatalogueBusy(false); }
  };

  const saveArea = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session || !areaDraft) return;
    setCatalogueBusy(true);
    try {
      await adminPost(session, { action: "save_area", id: areaDraft.id, name: areaDraft.name, parentAreaId: areaDraft.parentAreaId || null, active: areaDraft.active });
      setAreaDraft(null);
      await loadOverview();
      flash("Neighbourhood saved successfully.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The neighbourhood could not be saved.");
    } finally { setCatalogueBusy(false); }
  };

  const changeUserStatus = async (user: import("./api").UserDirectoryRow, nextStatus: "active" | "suspended" | "deleted") => {
    if (!session || user.id === session.user.id) return;
    const label = nextStatus === "deleted" ? "mark this account as deleted" : nextStatus === "suspended" ? "suspend this account" : "reactivate this account";
    if (!window.confirm(`Are you sure you want to ${label}? The account's access will be updated immediately.`)) return;
    setUserActionBusyId(user.id);
    try {
      await adminPost(session, { action: "set_user_status", userId: user.id, status: nextStatus });
      await loadUsers();
      flash(nextStatus === "deleted" ? "Account marked as deleted and access disabled." : nextStatus === "suspended" ? "Account suspended." : "Account reactivated.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The account status could not be changed.");
    } finally { setUserActionBusyId(null); }
  };

  const openEvidence = async (_application: HelperApplication, evidence: import("./api").HelperEvidence) => {
    if (!session) return;
    if (evidence.review_state !== "pending") {
      setError("Only pending uploaded documents can be opened for review.");
      return;
    }
    setEvidenceBusyId(evidence.id);
    setError("");
    try {
      const link = await reviewerPost<{ evidenceId: string; signedUrl: string; expiresInSeconds: number }>(session, {
        action: "evidence-link", evidenceId: evidence.id,
      });
      setEvidencePreview({ id: evidence.id, url: link.signedUrl });
      flash("Private document opened. The viewing link expires in two minutes.");
    } catch (caught) {
      setEvidencePreview(null);
      setError(caught instanceof Error ? caught.message : "The private document could not be opened.");
    } finally {
      setEvidenceBusyId(null);
    }
  };

  const decideApplication = async (application: HelperApplication, decision: "approved" | "rejected" | "more_information_required") => {
    if (!session) return;
    const applicantNote = reviewNote.trim();
    if (decision !== "approved" && applicantNote.length < 5) {
      setError("Add a short message explaining what the applicant must correct before sending this decision.");
      return;
    }
    if (applicantNote.length > 500) { setError("Keep the applicant message within 500 characters."); return; }
    if (decision === "approved" && !(application.evidence ?? []).some((item) => item.kind === "identity_front" && item.review_state !== "rejected")) {
      setError("The applicant must upload the front image of their NIN card or slip before approval.");
      return;
    }
    const reasonCode = decision === "approved" ? "verification_completed" : decision === "rejected" ? "verification_failed" : "additional_information_required";
    setReviewBusy(true);
    try {
      await reviewerPost(session, { applicationId: application.id, decision, reasonCode, reviewerNote: applicantNote });
      setReviewNote("");
      await loadReviews(false);
      flash(decision === "approved" ? "Helper approved. They can now be activated by the matching system." : "Decision and applicant feedback sent.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The decision could not be saved.");
    } finally {
      setReviewBusy(false);
    }
  };

  const claimCase = async (item: SupportCase) => {
    if (!session) return;
    setSupportBusy(true);
    try {
      await adminPost(session, { action: "claim_support", caseId: item.id });
      await loadSupport(false);
      flash("Complaint assigned to your staff account.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "This complaint could not be claimed.");
    } finally {
      setSupportBusy(false);
    }
  };

  const sendReply = async (event: FormEvent) => {
    event.preventDefault();
    if (!session || !selectedCase || !reply.trim()) return;
    setSupportBusy(true);
    try {
      await adminPost(session, { action: "reply_support", caseId: selectedCase.id, message: reply.trim() });
      setReply("");
      await loadSupport(false);
      flash("Reply sent.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The reply could not be sent.");
    } finally {
      setSupportBusy(false);
    }
  };

  const closeCase = async (item: SupportCase) => {
    if (!session || !window.confirm("Mark this complaint as resolved and close it?")) return;
    setSupportBusy(true);
    try {
      await adminPost(session, { action: "close_support", caseId: item.id, resolved: true });
      await loadSupport(false);
      flash("Complaint marked as resolved.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The complaint could not be closed.");
    } finally {
      setSupportBusy(false);
    }
  };

  if (authChecking) return <div className="boot-screen"><div className="boot-mark">N</div><span>Preparing secure workspace…</span></div>;
  if (!configurationReady) return <div className="config-screen"><div className="config-card"><div className="brand-mark">N</div><h1>Connect the admin portal</h1><p>Add the Supabase project URL and publishable key in the hosting environment variables.</p><code>VITE_SUPABASE_URL</code><code>VITE_SUPABASE_PUBLISHABLE_KEY</code><small>Never add the service-role key to this website.</small></div></div>;
  if (!session) return <LoginScreen onLogin={signIn} busy={loginBusy} error={loginError} />;
  if (capabilityChecking) return <div className="boot-screen"><div className="boot-mark">N</div><span>Checking staff permissions…</span></div>;
  if (!capabilities.operations && !capabilities.support && !capabilities.reviewer) return <div className="config-screen"><div className="config-card"><div className="brand-mark">N</div><h1>Staff access required</h1><p>This account does not have an active operations_admin, verification_reviewer or support_agent role.</p><p>Ask an existing administrator to grant the appropriate staff role.</p><Button variant="secondary" onClick={() => void signOut()}>Sign out</Button></div></div>;

  const tabTitle: Record<Tab, string> = {
    overview: "Overview", jobs: "Live jobs", helpers: "Helper reviews",
    complaints: "Complaints", reviews: "Customer reviews", payments: "Payments", services: "Services", users: "Users",
  };
  const appError = error;
  const appNotice = notice;
  const applications = reviewQueue?.applications ?? [];
  const cases = supportQueue?.support_cases ?? [];
  const selectedApplicationEvidence = selectedApplication?.evidence ?? [];
  const activeCount = jobs.filter((job) => ["assigned", "on_the_way", "in_progress"].includes(job.status)).length;
  const onlineCount = jobs.filter((job) => job.location_is_live).length;
  const paymentTotal = (payments?.payments ?? []).filter((item) => item.status === "captured").reduce((total, item) => total + item.amount_minor, 0);

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand-lockup"><span className="brand-mark">N</span><span>Neighbourhood <b>Help</b></span></div>
      <div className="workspace-label">OPERATIONS</div>
      <nav className="side-nav">
        {allowedTabs.map((item) => <button key={item.id} className={"nav-item " + (tab === item.id ? "active" : "")} onClick={() => { setTab(item.id); setError(""); }}>
          <span className="nav-icon">{item.icon}</span><span>{item.label}</span>
          {item.id === "helpers" && applications.length > 0 ? <small>{applications.length}</small> : null}
          {item.id === "reviews" && (customerReviews?.pending_count ?? 0) > 0 ? <small>{customerReviews?.pending_count}</small> : null}
          {item.id === "complaints" && cases.filter((item) => !["resolved", "closed"].includes(item.status)).length > 0 ? <small>{cases.filter((item) => !["resolved", "closed"].includes(item.status)).length}</small> : null}
        </button>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="secure-note"><span>♢</span><div><strong>Secure workspace</strong><small>Staff actions are role-checked and audited.</small></div></div>
        <div className="user-strip"><span className="avatar">{initials(session.user.email)}</span><div className="user-meta"><strong>{session.user.email}</strong><small>{capabilities.operations ? "Operations admin" : capabilities.reviewer ? "Verification reviewer" : "Support agent"}</small></div><button className="icon-button" title="Sign out" onClick={() => void signOut()}>↗</button></div>
      </div>
    </aside>

    <main className="main-area">
      <header className="topbar">
        <div><div className="breadcrumbs">Neighbourhood Help <span>/</span> Operations</div><h1>{tabTitle[tab]}</h1></div>
        <div className="topbar-actions">
          <span className="live-indicator"><i /> Connected</span>
          <button className="refresh-button" onClick={refresh} title="Refresh current view">↻ <span>Refresh</span></button>
          <span className="top-date">{new Date().toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" })}</span>
        </div>
      </header>

      {appNotice ? <div className="toast success">{appNotice}</div> : null}
      {appError ? <div className="alert error"><span>!</span><div>{appError}</div><button onClick={() => setError("")}>×</button></div> : null}

      <div className="content-area">
        {tab === "overview" && capabilities.operations ? <section className="page-stack">
          <div className="welcome-row"><div><span className="eyebrow">YOUR OPERATIONS AT A GLANCE</span><h2>Good day. Here’s what needs attention.</h2><p className="muted">A live overview of requests, service coverage and support operations.</p></div><Button variant="secondary" onClick={() => { setTab("jobs"); }}>Monitor live jobs <span>→</span></Button></div>
          <div className="metric-grid">
            <Metric icon="⌖" label="Active jobs" value={activeCount || overview?.requests?.length || 0} detail="Matching and assigned work" tone="green" />
            <Metric icon="◉" label="GPS sharing" value={onlineCount} detail="Active consented location feeds" tone="blue" />
            <Metric icon="✉" label="Open complaints" value={cases.filter((item) => !["resolved", "closed"].includes(item.status)).length} detail="Cases awaiting attention" tone="amber" />
            <Metric icon="₦" label="Captured payments" value={money(paymentTotal)} detail="From latest loaded payment records" tone="purple" />
          </div>
          <div className="overview-grid">
            <div className="panel">
              <div className="panel-heading"><div><h3>Service coverage</h3><p>Published services and active neighbourhoods</p></div><span className="panel-icon">▦</span></div>
              <div className="coverage-numbers"><div><strong>{overview?.services?.filter((item) => item.active).length ?? "—"}</strong><span>Active services</span></div><div><strong>{overview?.areas?.filter((item) => item.active).length ?? "—"}</strong><span>Service areas</span></div></div>
              <div className="tag-list">{(overview?.services ?? []).filter((item) => item.active).slice(0, 8).map((item) => <span className="service-tag" key={item.id}>{item.name}</span>)}</div>
              <button className="text-link" onClick={() => setTab("services")}>Manage catalogue <span>→</span></button>
            </div>
            <div className="panel">
              <div className="panel-heading"><div><h3>Requests requiring attention</h3><p>New requests waiting for a suitable helper</p></div><span className="panel-icon amber">◷</span></div>
              {(overview?.requests ?? []).slice(0, 5).map((item) => <div className="mini-row" key={item.id}><div><strong>{item.task_title}</strong><small>#{shortId(item.id)}</small></div><Pill value={item.payment_state} /></div>)}
              {!overview?.requests?.length ? <Empty title="No unmatched requests" detail="New requests will appear here when matching is in progress." /> : null}
              <button className="text-link" onClick={() => setTab("jobs")}>Open job monitor <span>→</span></button>
            </div>
          </div>
          <div className="notice-strip"><span>i</span><div><strong>Location privacy</strong><p>Only helper positions shared for an active, consented request appear on the map. Route points expire after 24 hours.</p></div></div>
        </section> : null}

        {tab === "jobs" && capabilities.operations ? <section className="page-stack">
          <div className="section-intro"><div><span className="eyebrow">FIELD OPERATIONS</span><h2>Track active service journeys</h2><p className="muted">Follow the helper’s recorded GPS trail to the customer’s service location.</p></div><Pill value={onlineCount + " live GPS feeds"} /></div>
          <div className="jobs-layout">
            <div className="panel jobs-list-panel">
              <div className="panel-heading"><div><h3>Recent requests</h3><p>{jobs.length} active or recently finished jobs</p></div><span className="count-badge">{jobs.length}</span></div>
              <div className="job-list">
                {jobs.map((job) => <button key={job.id} className={"job-item " + (selectedJobId === job.id ? "selected" : "")} onClick={() => setSelectedJobId(job.id)}>
                  <span className="job-symbol">{job.location_is_live ? "⌖" : "↗"}</span>
                  <span className="job-main"><strong>{job.service_name || job.task_title}</strong><small>{job.customer_name} · {job.area_name || "Area not set"}</small><small>#{shortId(job.id)}</small></span>
                  <span className="job-side"><Pill value={job.status} />{job.location_is_live ? <small className="gps-live">● Live GPS</small> : <small>{job.has_route_history ? "Route saved" : "No GPS"}</small>}</span>
                </button>)}
                {!jobs.length ? <Empty title="No service jobs found" detail="Requests will appear when customers book a service." /> : null}
              </div>
              <div className="list-foot"><span>Automatically refreshes every 12 seconds</span><button onClick={() => void loadJobs()}>Refresh list</button></div>
            </div>
            <div className="panel tracking-panel">
              {trackingLoading ? <div className="loading-panel"><span className="spinner" />Loading request map…</div> : tracking ? <>
                <div className="tracking-heading"><div><span className="eyebrow">REQUEST #{shortId(tracking.request.id)}</span><h3>{tracking.request.service_name}</h3><p>{tracking.request.area_name || "Service area"} · {tracking.request.status.replaceAll("_", " ")}</p></div><Pill value={tracking.tracking.is_live ? "live GPS" : tracking.tracking.point_count ? "route history" : "GPS unavailable"} /></div>
                <RouteMap tracking={tracking} />
                <div className="route-stats">
                  <div><span>Helper position</span><strong>{tracking.tracking.is_live ? "Updating" : tracking.tracking.last_seen_at ? "Last recorded" : "Unavailable"}</strong><small>{formatDate(tracking.tracking.last_seen_at)}</small></div>
                  <div><span>Recorded points</span><strong>{tracking.tracking.point_count}</strong><small>{tracking.tracking.consented ? "Consent session recorded" : "No consent session"}</small></div>
                  <div><span>Request status</span><strong>{tracking.request.status.replaceAll("_", " ")}</strong><small>{tracking.request.payment_state.replaceAll("_", " ")}</small></div>
                </div>
                <div className="participants-grid">
                  <div className="participant-card"><span className="participant-avatar customer">C</span><div><small>CUSTOMER</small><strong>{tracking.customer.name}</strong><span>{tracking.customer.phone || "No phone on file"}</span></div></div>
                  <div className="participant-card"><span className="participant-avatar helper">H</span><div><small>ASSIGNED HELPER</small><strong>{tracking.helper?.name || "Not assigned"}</strong><span>{tracking.helper?.phone || "No helper contact"}</span></div></div>
                </div>
                <div className="address-strip"><span>◎</span><div><small>SERVICE ADDRESS</small><strong>{addressLabel(tracking.customer.address)}</strong></div></div>
                <div className="tracking-disclaimer">The green line is the helper’s actual recorded GPS trail, not a predicted road route. Sharing ends when the job reaches a terminal status. No background tracking is used.</div>
              </> : <Empty title="Select a service request" detail="Choose a job to view its customer, assigned helper and consented GPS history." />}
            </div>
          </div>
        </section> : null}

        {tab === "helpers" && capabilities.reviewer ? <section className="page-stack">
          <div className="section-intro"><div><span className="eyebrow">TRUST & SAFETY</span><h2>Review helper applications</h2><p className="muted">Review the applicant’s NIN image, contact details, services, working neighbourhoods and availability before deciding.</p></div><span className="review-count">{applications.length} waiting</span></div>
          <div className="review-layout">
            <div className="panel review-list">
              <div className="panel-heading"><div><h3>Review queue</h3><p>Pending manual identity checks</p></div><button className="icon-button" onClick={() => void loadReviews()} title="Refresh queue">↻</button></div>
              {applications.map((application) => <button className={"review-list-item " + (selectedApplicationId === application.id ? "selected" : "")} key={application.id} onClick={() => { setSelectedApplicationId(application.id); setReviewNote(""); }}>
                <span className="avatar">{initials(application.full_name)}</span><span className="review-person"><strong>{application.full_name}</strong><small>{application.email}</small><small>{application.services.length} services · {application.areas.length} working areas</small><small>Submitted {formatDate(application.submitted_at)}</small></span><span className="review-arrow">›</span>
              </button>)}
              {!applications.length ? <Empty title="Review queue is clear" detail="New helper applications will appear here." /> : null}
            </div>
            <div className="panel review-detail">
              {selectedApplication ? <>
                <div className="detail-heading"><div><span className="eyebrow">HELPER APPLICATION</span><h3>{selectedApplication.full_name}</h3><p>{selectedApplication.email}</p></div><Pill value={selectedApplication.status} /></div>
                <div className="review-section-title">Contact details</div>
                <div className="detail-grid">
                  <Detail label="Email address" value={selectedApplication.email} />
                  <Detail label="Phone number" value={selectedApplication.phone_e164} />
                  <Detail label="WhatsApp number" value={selectedApplication.whatsapp_e164 || "Not provided"} />
                  <Detail label="Availability preference" value={selectedApplication.availability_preference ? "Available for work when approved" : "Prefers to stay offline"} />
                  <Detail label="Review target" value={formatDate(selectedApplication.review_due_at)} />
                  <Detail label="Submitted" value={formatDate(selectedApplication.submitted_at)} />
                </div>
                <div className="contact-card">
                  <div><strong>Contact the applicant</strong><p>Use these direct links if you need to ask for a correction, missing detail or another document.</p></div>
                  <div className="contact-actions">
                    {selectedApplication.email ? <a className="button secondary" href={`mailto:${selectedApplication.email}?subject=${encodeURIComponent("Neighbourhood Help helper application")}`}>Email applicant</a> : <span className="button secondary" aria-disabled="true">No email</span>}
                    {selectedApplication.phone_e164 ? <a className="button secondary" href={`tel:${selectedApplication.phone_e164}`}>Call applicant</a> : <span className="button secondary" aria-disabled="true">No phone</span>}
                    {applicantWhatsAppUrl(selectedApplication) ? <a className="button primary" href={applicantWhatsAppUrl(selectedApplication) ?? undefined} target="_blank" rel="noopener noreferrer">WhatsApp applicant ↗</a> : <span className="button secondary" aria-disabled="true">No WhatsApp</span>}
                  </div>
                </div>
                <div className="review-section-title">Identity check</div>
                <div className="nin-card">
                  <div><small>IDENTITY CHECK</small><strong>NIN card / slip image</strong><span>The applicant uploads the card image instead of typing their NIN. Open the private image below, then approve or reject the application.</span></div>
                </div>
                <div className="review-section-title">Uploaded identity documents</div>
                <div className="evidence-review-list">
                  {(selectedApplication.evidence ?? []).filter((item) => item.kind === "identity_front" || item.kind === "identity_back").map((item) => {
                    const isNin = item.kind === "identity_front";
                    const status = item.review_state === "pending" ? "Awaiting admin review" : item.review_state === "accepted" ? "Approved with application" : "Not accepted";
                    return <div className="evidence-review-item" key={item.id}>
                      <div className="evidence-review-main">
                        <span className="evidence-icon">{isNin ? "▣" : "▤"}</span>
                        <div className="evidence-review-meta">
                          <strong>{isNin ? "NIN card / slip image" : "Additional document"}{isNin ? " · required" : " · optional"}</strong>
                          <small>{item.mime_type.toUpperCase()} · {(item.byte_size / 1024).toFixed(0)} KB · {formatDate(item.created_at)}</small>
                          <span className={"evidence-state " + (item.review_state === "accepted" ? "done" : item.review_state === "rejected" ? "rejected" : "")}>{status}</span>
                        </div>
                      </div>
                      <div className="evidence-review-actions">
                        {item.review_state === "pending" ? <Button variant="secondary" busy={evidenceBusyId === item.id} disabled={Boolean(evidenceBusyId)} onClick={() => void openEvidence(selectedApplication, item)}>{evidencePreview?.id === item.id ? "Refresh private image" : "View private image"}</Button> : <span className="evidence-state">Decision recorded</span>}
                      </div>
                      {evidencePreview?.id === item.id ? <div className="evidence-preview"><div className="evidence-preview-heading"><strong>Temporary private preview</strong><button type="button" className="hide-link" onClick={() => setEvidencePreview(null)}>Close</button></div><img src={evidencePreview.url} alt={isNin ? "Applicant's NIN card image" : "Applicant's supporting identity document"} /><small>Private viewing link expires after two minutes. Refresh to open it again.</small></div> : null}
                    </div>;
                  })}
                  {!selectedApplicationEvidence.some((item) => item.kind === "identity_front") ? <div className="evidence-empty-card required">
                    <span className="evidence-icon">▣</span><div><strong>NIN card / slip image</strong><small>Required · no completed upload found</small><p>The applicant must finish uploading a clear front image before approval can be considered.</p></div><Pill value="missing" />
                  </div> : null}
                  {!selectedApplicationEvidence.some((item) => item.kind === "identity_back") ? <div className="evidence-empty-card optional">
                    <span className="evidence-icon">▤</span><div><strong>Additional supporting image</strong><small>Optional · no file provided</small><p>This may be left empty. It is not a requirement for approval.</p></div><Pill value="optional" />
                  </div> : null}
                </div>
                <div className="review-section-title">Services offered · {selectedApplication.services.length}</div>
                <div className="tag-list">{selectedApplication.services.map((service) => <span className="service-tag" key={service.id}>{service.name}</span>)}{!selectedApplication.services.length ? <span className="muted">No services selected.</span> : null}</div>
                <div className="review-section-title">Working neighbourhoods · {selectedApplication.areas.length}</div>
                <p className="muted" style={{ padding: "0 20px", margin: "0 0 10px" }}>These are the places the applicant says they are willing to work. They are not the helper’s live/current GPS location.</p>
                <div className="tag-list">{selectedApplication.areas.map((area) => <span className="service-tag neutral-tag" key={area}>⌖ {area}</span>)}{!selectedApplication.areas.length ? <span className="muted">No working neighbourhoods selected.</span> : null}</div>
                <div className="review-section-title">Message to applicant</div>
                {selectedApplication.reviewer_note ? <p className="review-previous-note"><strong>Previous feedback:</strong> {selectedApplication.reviewer_note}</p> : null}
                <div className="review-note-field">
                  <label htmlFor="helper-review-note">What should the applicant correct?</label>
                  <textarea id="helper-review-note" rows={4} maxLength={500} value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} placeholder="Example: Please upload a clearer image of the front of your NIN card. Make sure your full name and details are readable." />
                  <small>{reviewNote.trim().length}/500 characters · Required when rejecting or requesting changes.</small>
                </div>
                <div className="review-section-title">Admin decision</div>
                <div className="decision-row">
                  <Button variant="danger" disabled={reviewBusy} onClick={() => void decideApplication(selectedApplication, "rejected")}>Reject</Button>
                  <Button variant="secondary" disabled={reviewBusy} onClick={() => void decideApplication(selectedApplication, "more_information_required")}>Request information</Button>
                  <Button disabled={reviewBusy || Boolean(evidenceBusyId) || !(selectedApplication.evidence ?? []).some((item) => item.kind === "identity_front" && item.review_state !== "rejected")} busy={reviewBusy} onClick={() => void decideApplication(selectedApplication, "approved")}>Approve helper</Button>
                </div>
              </> : <Empty title="Choose an application" detail="Select a helper from the queue to start a manual review." />}
            </div>
          </div>
        </section> : null}

        {tab === "reviews" && capabilities.operations ? <section className="page-stack">
          <div className="section-intro">
            <div><span className="eyebrow">CUSTOMER FEEDBACK</span><h2>Customer reviews</h2><p className="muted">Reviews submitted for completed services in the mobile app. These records are read directly from Supabase.</p></div>
            <Button variant="secondary" onClick={() => void loadCustomerReviews()}>Refresh reviews ↻</Button>
          </div>
          <div className="metric-grid three">
            <Metric icon="★" label="Total reviews" value={customerReviews?.total ?? 0} detail="Saved in the live database" tone="green" />
            <Metric icon="◷" label="Awaiting moderation" value={customerReviews?.pending_count ?? 0} detail="Pending admin review" tone="amber" />
            <Metric icon="☆" label="Average rating" value={customerReviews?.reviews.length ? (customerReviews.reviews.reduce((sum, item) => sum + item.rating, 0) / customerReviews.reviews.length).toFixed(1) + "/5" : "—"} detail="Across the latest 200 reviews" tone="blue" />
          </div>
          <div className="panel table-panel">
            <div className="panel-heading"><div><h3>Latest customer feedback</h3><p>{customerReviews?.reviews.length ?? 0} records loaded · newest first</p></div><Pill value="Live Supabase data" /></div>
            <div className="table-scroll"><table><thead><tr><th>Customer</th><th>Helper</th><th>Service request</th><th>Rating</th><th>Feedback</th><th>Moderation</th><th>Submitted</th></tr></thead><tbody>
              {(customerReviews?.reviews ?? []).map((item) => <tr key={item.id}>
                <td><strong>{item.customer_name}</strong><small>{item.customer_email || shortId(item.customer_id)}</small></td>
                <td>{item.helper_name}</td>
                <td><strong>{item.request_title || "Completed service"}</strong><small>#{shortId(item.request_id)}</small></td>
                <td><strong className="review-rating">{item.rating}/5 ★</strong></td>
                <td className="review-comment">{item.comment?.trim() || "No written comment"}</td>
                <td><Pill value={item.moderation_state} /></td>
                <td>{formatDate(item.created_at)}</td>
              </tr>)}
            </tbody></table></div>
            {!customerReviews?.reviews.length ? <Empty title="No customer reviews saved yet" detail="Only reviews submitted from a signed-in customer account against a completed live service request appear here. Demo feedback saved on a phone is not sent to the database." /> : null}
          </div>
          <div className="notice-strip"><span>i</span><div><strong>Review moderation</strong><p>This screen currently displays live review records and their moderation state. Publishing or hiding reviews is intentionally not enabled until an audited moderation action is implemented in the backend.</p></div></div>
        </section> : null}

        {tab === "complaints" && capabilities.support ? <section className="page-stack">
          <div className="section-intro"><div><span className="eyebrow">CUSTOMER CARE</span><h2>Complaints and support</h2><p className="muted">Receive, assign and resolve customer issues with their request history attached.</p></div><span className="review-count">{cases.filter((item) => !["resolved", "closed"].includes(item.status)).length} open cases</span></div>
          <div className="support-layout">
            <div className="panel support-list-panel">
              <div className="panel-heading"><div><h3>Complaint inbox</h3><p>Latest customer support cases</p></div><button className="icon-button" onClick={() => void loadSupport()}>↻</button></div>
              {cases.map((item) => <button className={"support-case-item " + (selectedCaseId === item.id ? "selected" : "")} key={item.id} onClick={() => setSelectedCaseId(item.id)}>
                <div className="case-top"><strong>{item.category.replaceAll("_", " ")}</strong><Pill value={item.priority} /></div>
                <span>{item.customer_name || "Customer"} · #{shortId(item.id)}</span>
                <small>{formatDate(item.updated_at)} · {item.status.replaceAll("_", " ")}</small>
              </button>)}
              {!cases.length ? <Empty title="No complaints received" detail="Customer support cases will appear here as they are submitted." /> : null}
            </div>
            <div className="panel support-detail">
              {selectedCase ? <>
                <div className="support-detail-head"><div><span className="eyebrow">CASE #{shortId(selectedCase.id)}</span><h3>{selectedCase.category.replaceAll("_", " ")}</h3><p>{selectedCase.customer_name || "Customer"} · {selectedCase.customer_phone || "No phone"}</p></div><Pill value={selectedCase.status} /></div>
                <div className="case-context"><div><small>PRIORITY</small><strong>{selectedCase.priority}</strong></div><div><small>REQUEST</small><strong>{selectedCase.request_id ? shortId(selectedCase.request_id) : "General"}</strong></div><div><small>OPENED</small><strong>{formatDate(selectedCase.created_at)}</strong></div></div>
                {!selectedCase.assigned_agent_id ? <div className="claim-banner"><span>This complaint is waiting for an agent.</span><Button busy={supportBusy} onClick={() => void claimCase(selectedCase)}>Claim complaint</Button></div> : <div className="assigned-banner">Assigned to {selectedCase.assigned_agent_id === session.user.id ? "you" : "another staff member"}.</div>}
                <div className="conversation">
                  {selectedMessages.map((message) => <div className={"message-row " + (message.author_id === selectedCase.customer_id ? "customer-message" : "staff-message")} key={message.id}>
                    <span className="message-author">{message.author_id === selectedCase.customer_id ? "Customer" : "Staff"} · {formatDate(message.created_at)}</span>
                    <div className="message-bubble">{message.body}</div>
                  </div>)}
                  {!selectedMessages.length ? <Empty title="No messages yet" detail="The customer has not added a message to this case." /> : null}
                </div>
                {!["resolved", "closed"].includes(selectedCase.status) ? <>
                  <form className="reply-form" onSubmit={sendReply}><textarea rows={3} placeholder="Write a helpful reply to the customer…" value={reply} onChange={(event) => setReply(event.target.value)} /><div><span>Keep replies respectful and specific.</span><Button type="submit" busy={supportBusy} disabled={!reply.trim()}>Send reply <span>→</span></Button></div></form>
                  {selectedCase.assigned_agent_id === session.user.id || capabilities.operations ? <button className="resolve-link" onClick={() => void closeCase(selectedCase)} disabled={supportBusy}>Mark complaint as resolved</button> : null}
                </> : <div className="resolved-banner">✓ This case has been closed.</div>}
              </> : <Empty title="Select a complaint" detail="Choose a case to read the conversation and take action." />}
            </div>
          </div>
        </section> : null}

        {tab === "payments" && capabilities.operations ? <section className="page-stack">
          <div className="section-intro"><div><span className="eyebrow">FINANCE OPERATIONS</span><h2>Payments and settlement</h2><p className="muted">Review checkout records, refunds and helper payout records.</p></div><Pill value="reconciliation view" /></div>
          <div className="metric-grid three">
            <Metric icon="₦" label="Captured payments" value={(payments?.payments ?? []).filter((item) => item.status === "captured").length} detail={money(paymentTotal)} tone="green" />
            <Metric icon="↩" label="Refund records" value={payments?.refunds.length ?? 0} detail="Provider status records" tone="amber" />
            <Metric icon="⇧" label="Payout records" value={payments?.payouts.length ?? 0} detail="Helper settlement ledger" tone="blue" />
          </div>
          <div className="panel table-panel"><div className="panel-heading"><div><h3>Customer payments</h3><p>Most recent provider transactions</p></div></div>
            <div className="table-scroll"><table><thead><tr><th>Reference</th><th>Request</th><th>Provider</th><th>Amount</th><th>Status</th><th>Paid</th></tr></thead><tbody>
              {(payments?.payments ?? []).map((item) => <tr key={item.id}><td><strong>{item.provider_reference || shortId(item.id)}</strong><small>{shortId(item.id)}</small></td><td>{shortId(item.request_id)}</td><td>{item.provider}</td><td>{money(item.amount_minor, item.currency)}</td><td><Pill value={item.status} /></td><td>{formatDate(item.paid_at)}</td></tr>)}
            </tbody></table></div>
            {!payments?.payments.length ? <Empty title="No payment records" detail="Customer checkout records will show here when created." /> : null}
          </div>
          <div className="two-panels">
            <div className="panel table-panel"><div className="panel-heading"><div><h3>Refund records</h3><p>Recorded refund requests</p></div></div><div className="table-scroll"><table><thead><tr><th>Payment</th><th>Amount</th><th>Reason</th><th>Status</th></tr></thead><tbody>{(payments?.refunds ?? []).map((item) => <tr key={item.id}><td>{shortId(item.payment_intent_id)}</td><td>{money(item.amount_minor)}</td><td>{item.reason_code}</td><td><Pill value={item.status} /></td></tr>)}</tbody></table></div>{!payments?.refunds.length ? <p className="table-empty">No refund records.</p> : null}</div>
            <div className="panel table-panel"><div className="panel-heading"><div><h3>Helper payouts</h3><p>Settlement ledger records</p></div></div><div className="table-scroll"><table><thead><tr><th>Helper</th><th>Request</th><th>Net amount</th><th>Status</th></tr></thead><tbody>{(payments?.payouts ?? []).map((item) => <tr key={item.id}><td>{shortId(item.helper_id)}</td><td>{shortId(item.request_id)}</td><td>{money(item.net_minor, item.currency)}</td><td><Pill value={item.status} /></td></tr>)}</tbody></table></div>{!payments?.payouts.length ? <p className="table-empty">No payout records.</p> : null}</div>
          </div>
          <div className="notice-strip"><span>i</span><div><strong>Provider integration status</strong><p>This page reads the payment ledger. Paystack requires its private key to be configured in Supabase. Automated refunds and bank transfers are separate provider workflows and are not activated by this monitoring page.</p></div></div>
        </section> : null}

        {tab === "services" && capabilities.operations ? <section className="page-stack">
          <div className="section-intro"><div><span className="eyebrow">MARKETPLACE SETUP</span><h2>Services and neighbourhoods</h2><p className="muted">Create and maintain the services and locations customers can select in the app.</p></div><div className="catalogue-actions"><Button onClick={() => setServiceDraft({ id: "", name: "", description: "", icon: "grid", active: true, priceNaira: "" })}>＋ Add service</Button><Button variant="secondary" onClick={() => setAreaDraft({ id: null, name: "", parentAreaId: "", active: true })}>＋ Add neighbourhood</Button></div></div>
          <div className="two-panels">
            <div className="panel"><div className="panel-heading"><div><h3>Service catalogue</h3><p>{overview?.services?.length ?? 0} services configured</p></div></div>
              {(overview?.services ?? []).map((item) => { const price = overview?.fixed_prices?.find((row) => row.service_id === item.id && row.active); return <div className="catalogue-row" key={item.id}><span className="catalogue-icon">▦</span><div><strong>{item.name}</strong><small>{item.description}</small><small>{price ? money(price.amount_minor, price.currency) : "Price quoted after matching"} · {item.id}</small></div><Pill value={item.active ? "active" : "inactive"} /><Button variant="secondary" onClick={() => setServiceDraft({ id: item.id, name: item.name, description: item.description, icon: item.icon || "grid", active: item.active, priceNaira: price ? String(price.amount_minor / 100) : "" })}>Edit</Button></div>; })}
              {!overview?.services?.length ? <Empty title="No services yet" detail="Add the first service to make it available in the app." /> : null}
            </div>
            <div className="panel"><div className="panel-heading"><div><h3>Neighbourhood coverage</h3><p>{overview?.areas?.length ?? 0} areas configured</p></div></div>
              <div className="area-management-list">{(overview?.areas ?? []).map((item) => <div className="area-management-row" key={item.id}><div><strong>{item.name}</strong><small>{item.active ? "Available to customers and helpers" : "Hidden from new selections"}</small></div><Pill value={item.active ? "active" : "inactive"} /><Button variant="secondary" onClick={() => setAreaDraft({ id: item.id, name: item.name, parentAreaId: item.parent_area_id ?? "", active: item.active })}>Edit</Button></div>)}</div>
              {!overview?.areas?.length ? <Empty title="No neighbourhoods yet" detail="Add an operating area to begin defining coverage." /> : null}
            </div>
          </div>
          <div className="notice-strip"><span>i</span><div><strong>Changes go live through Supabase</strong><p>Deactivating a service or neighbourhood hides it from new selections while preserving existing requests and records.</p></div></div>
          {serviceDraft ? <div className="modal-backdrop" role="presentation"><form className="management-modal" onSubmit={saveService}><div className="modal-heading"><div><span className="eyebrow">SERVICE CATALOGUE</span><h3>{serviceDraft.id ? "Edit service" : "Add a service"}</h3></div><button type="button" className="icon-button" onClick={() => setServiceDraft(null)} aria-label="Close">×</button></div><label className="field"><span>Service name</span><input required minLength={2} maxLength={80} value={serviceDraft.name} onChange={(e) => setServiceDraft({ ...serviceDraft, name: e.target.value })} placeholder="e.g. Laundry" /></label><label className="field"><span>Description</span><textarea required minLength={1} maxLength={500} value={serviceDraft.description} onChange={(e) => setServiceDraft({ ...serviceDraft, description: e.target.value })} placeholder="Explain what this service covers" /></label><label className="field"><span>Icon key</span><input required maxLength={80} value={serviceDraft.icon} onChange={(e) => setServiceDraft({ ...serviceDraft, icon: e.target.value })} /></label><label className="field"><span>Fixed price in naira (optional)</span><input type="number" min="1" step="0.01" value={serviceDraft.priceNaira} onChange={(e) => setServiceDraft({ ...serviceDraft, priceNaira: e.target.value })} placeholder="Leave blank for provider quote" /></label><label className="toggle-field"><input type="checkbox" checked={serviceDraft.active} onChange={(e) => setServiceDraft({ ...serviceDraft, active: e.target.checked })} /> Available for new bookings</label><div className="modal-actions"><Button type="button" variant="secondary" onClick={() => setServiceDraft(null)}>Cancel</Button><Button type="submit" busy={catalogueBusy}>Save service</Button></div></form></div> : null}
          {areaDraft ? <div className="modal-backdrop" role="presentation"><form className="management-modal" onSubmit={saveArea}><div className="modal-heading"><div><span className="eyebrow">SERVICE COVERAGE</span><h3>{areaDraft.id ? "Edit neighbourhood" : "Add a neighbourhood"}</h3></div><button type="button" className="icon-button" onClick={() => setAreaDraft(null)} aria-label="Close">×</button></div><label className="field"><span>Neighbourhood name</span><input required minLength={2} maxLength={80} value={areaDraft.name} onChange={(e) => setAreaDraft({ ...areaDraft, name: e.target.value })} placeholder="e.g. Ekosodin" /></label><label className="field"><span>Parent area (optional)</span><select value={areaDraft.parentAreaId} onChange={(e) => setAreaDraft({ ...areaDraft, parentAreaId: e.target.value })}><option value="">No parent area</option>{(overview?.areas ?? []).filter((item) => item.id !== areaDraft.id).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label className="toggle-field"><input type="checkbox" checked={areaDraft.active} onChange={(e) => setAreaDraft({ ...areaDraft, active: e.target.checked })} /> Available for new bookings</label><div className="modal-actions"><Button type="button" variant="secondary" onClick={() => setAreaDraft(null)}>Cancel</Button><Button type="submit" busy={catalogueBusy}>Save neighbourhood</Button></div></form></div> : null}
        </section> : null}

        {tab === "users" && capabilities.operations ? <section className="page-stack">
          <div className="section-intro"><div><span className="eyebrow">ACCOUNT MANAGEMENT</span><h2>People using Neighbourhood Help</h2><p className="muted">Search customer and helper accounts, check access status and see who has been approved.</p></div><span className="review-count">{(userDirectory?.total ?? 0).toLocaleString("en-NG")} accounts</span></div>
          <div className="user-directory-toolbar">
            <label className="user-search"><span>⌕</span><input value={userSearch} onChange={(event) => setUserSearch(event.target.value)} placeholder="Search this page by name, email, phone or user ID…" aria-label="Search current page of users" /></label>
            <span className="muted">Page {userDirectory?.page ?? userPage} · 50 accounts per page</span>
          </div>
          <div className="panel table-panel">
            <div className="panel-heading"><div><h3>User directory</h3><p>Account and helper profile details. Identity numbers and live location are not shown here.</p></div><button className="icon-button" onClick={() => void loadUsers()} title="Refresh users">↻</button></div>
            <div className="table-scroll"><table><thead><tr><th>Person</th><th>Phone</th><th>Roles</th><th>Account</th><th>Email</th><th>Helper status</th><th>Joined</th><th>Actions</th></tr></thead><tbody>
              {(userDirectory?.users ?? []).filter((user) => {
                const value = [user.display_name, user.email, user.phone_e164, user.id, ...(user.roles ?? [])].filter(Boolean).join(" ").toLowerCase();
                return value.includes(userSearch.trim().toLowerCase());
              }).map((user) => <tr key={user.id}>
                <td><strong>{user.display_name || user.email || "Unnamed account"}</strong><small>{shortId(user.id)} · {user.email || "No email"}</small></td>
                <td>{user.phone_e164 || "—"}</td>
                <td><div className="user-role-list">{(user.roles ?? []).length ? user.roles.map((role) => <span className="service-tag" key={role}>{role.replaceAll("_", " ")}</span>) : <span className="muted">Customer</span>}</div></td>
                <td><Pill value={user.deleted_at ? "deleted" : user.status} /></td>
                <td><Pill value={user.email_verified_at ? "verified" : "unverified"} /></td>
                <td>{user.helper_approval_state ? <><Pill value={user.helper_approval_state} /><small className="table-subline">{user.helper_availability_state ? user.helper_availability_state.replaceAll("_", " ") : "offline"}</small></> : "Not a helper"}</td>
                <td>{formatDate(user.created_at)}</td>
                <td><div className="user-actions"><Button variant="secondary" disabled={userActionBusyId === user.id || user.id === session.user.id || user.status === "deleted"} onClick={() => void changeUserStatus(user, user.status === "suspended" ? "active" : "suspended")}>{user.status === "suspended" ? "Reactivate" : "Suspend"}</Button><Button variant="danger" disabled={userActionBusyId === user.id || user.id === session.user.id || user.status === "deleted"} onClick={() => void changeUserStatus(user, "deleted")}>Delete</Button></div></td>
              </tr>)}
            </tbody></table></div>
            {!userDirectory?.users.length ? <Empty title="No accounts on this page" detail="User accounts will appear here when they register." /> : null}
            {userDirectory?.users.length && userDirectory.users.every((user) => {
              const value = [user.display_name, user.email, user.phone_e164, user.id, ...(user.roles ?? [])].filter(Boolean).join(" ").toLowerCase();
              return !value.includes(userSearch.trim().toLowerCase());
            }) ? <p className="table-empty">No accounts on this page match that search.</p> : null}
            <div className="directory-pagination">
              <span>Showing {userDirectory?.users.length ?? 0} of {(userDirectory?.total ?? 0).toLocaleString("en-NG")} accounts</span>
              <div><Button variant="secondary" disabled={userPage <= 1 || loading} onClick={() => setUserPage((page) => Math.max(1, page - 1))}>Previous</Button><strong>{userDirectory?.page ?? userPage}</strong><Button variant="secondary" disabled={Boolean(userDirectory && userDirectory.page * userDirectory.page_size >= userDirectory.total) || loading} onClick={() => setUserPage((page) => page + 1)}>Next</Button></div>
            </div>
          </div>
          <div className="notice-strip"><span>i</span><div><strong>Account safety</strong><p>Delete disables the account and marks it deleted while retaining transaction and audit records. Permanent personal-data erasure remains a separate privacy-request workflow. You cannot suspend or delete your own staff account here.</p></div></div>
        </section> : null}

      </div>
      <footer className="footer"><span>Neighbourhood Help Operations</span><span>Staff-only workspace · Request-scoped location access</span></footer>
    </main>
  </div>;
}

function Metric({ icon, label, value, detail, tone }: { icon: string; label: string; value: string | number; detail: string; tone: string }) {
  return <div className="metric-card"><span className={"metric-icon " + tone}>{icon}</span><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><small>{detail}</small></div>;
}

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  return <div className="detail-cell"><small>{label}</small><strong>{value || "—"}</strong></div>;
}

function addressLabel(address?: Record<string, unknown>) {
  if (!address) return "Address unavailable";
  const keys = ["address_line", "address", "street", "formatted_address", "label", "instructions"];
  const parts = keys.map((key) => address[key]).filter((value) => typeof value === "string" && value.trim()) as string[];
  return parts.join(", ") || Object.values(address).filter((value) => typeof value === "string").slice(0, 3).join(", ") || "Address unavailable";
}
