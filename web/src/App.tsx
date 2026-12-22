import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type HTMLInputTypeAttribute } from "react";
import {
  acceptPriceOffer, cancelRequest, confirmJobCompletion, createCustomerSupportCase, createRequest,
  createReview, createRoutine, createHelperSupportCase, deleteAddress, getCatalog, getChat,
  getChats, getCustomerWorkflows, getHelperApplication, getHelperEvidence, getHelperSchedule,
  getHelperSupport, getHelperWork, getLiveLocation, getNotifications, getPriceNegotiation,
  getProfile, getRequests, issueCompletionCode, markAllNotificationsRead, markNotificationRead,
  requestPasswordReset, respondToOffer, saveAddress, saveHelperSchedule, sendChatMessage,
  sendCounterOffer, sendCustomerSupportMessage, sendHelperSupportMessage, setDefaultAddress,
  setHelperAvailability, setRoutineStatus, signIn, signInGoogle, signOut, signUp,
  startLocationSharing, stopLocationSharing, subscribeToChat, supabase, updateCustomerProfile,
  updateHelperJobStatus, updateNotificationPreferences, updateSharedLocation, uploadHelperEvidence,
  verifyPaystackPayment, getPaystackQuote, createPaystackCheckout,
  type AccountType, type AuthProfile, type Catalog, type ChatMessage, type ChatSummary,
  type ChatThread, type CustomerWorkflows, type HelperApplication, type HelperEvidence,
  type HelperSchedule, type HelperWork, type Notice, type ServiceRequest, type SupportData,
} from "./api";

type Tab = "overview" | "new-request" | "requests" | "messages" | "routines" | "support" | "account" | "application" | "jobs" | "schedule" | "notifications";
type AuthMode = "signin" | "signup" | "forgot";
type Position = { latitude: number; longitude: number; accuracy: number | null };

function readUserProfile(user: { id: string; email?: string; user_metadata?: Record<string, unknown> }): AuthProfile {
  const meta = user.user_metadata || {};
  return {
    id: user.id,
    name: typeof meta.display_name === "string" ? meta.display_name : (user.email?.split("@")[0] || "Neighbour"),
    email: user.email || "",
    phone: typeof meta.phone_e164 === "string" ? meta.phone_e164 : "",
    area: typeof meta.default_area === "string" ? meta.default_area : "",
    address: typeof meta.address_line === "string" ? meta.address_line : "",
    accountType: meta.account_type === "helper" ? "helper" : "customer",
  };
}
function getPosition(): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("Location services are not available in this browser.")); return; }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy }),
      (error) => reject(new Error(error.code === 1 ? "Location permission is required to continue. Allow location access in your browser settings and try again." : "Your location could not be found. Check your device location and try again.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
    );
  });
}
function money(minor?: number | null, currency = "NGN"): string {
  if (minor == null || !Number.isFinite(minor)) return "Not available";
  try { return new Intl.NumberFormat("en-NG", { style: "currency", currency, maximumFractionDigits: 0 }).format(minor / 100); }
  catch { return "₦" + Math.round(minor / 100).toLocaleString("en-NG"); }
}
function dateLabel(value?: string | null): string {
  if (!value) return "Not scheduled";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
}
function statusLabel(status: string): string {
  return status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function ErrorText({ children }: { children: string }) { return <div className="notice notice-error" role="alert">{children}</div>; }
function SuccessText({ children }: { children: string }) { return <div className="notice notice-success" role="status">{children}</div>; }
function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return <div className="empty-state"><div className="empty-icon">⌂</div><h3>{title}</h3><p>{body}</p>{action}</div>;
}
function Button({ children, onClick, disabled, tone = "primary", type = "button" }: {
  children: ReactNode; onClick?: () => void; disabled?: boolean; tone?: "primary" | "secondary" | "ghost" | "danger"; type?: "button" | "submit";
}) {
  return <button className={"button button-" + tone} onClick={onClick} disabled={disabled} type={type}>{children}</button>;
}
function Input({ label, value, onChange, type = "text", placeholder, required, min, max, step }: {
  label: string; value: string; onChange: (value: string) => void; type?: HTMLInputTypeAttribute; placeholder?: string; required?: boolean; min?: string; max?: string; step?: string;
}) {
  return <label className="field"><span>{label}</span><input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} required={required} min={min} max={max} step={step} /></label>;
}
function Select({ label, value, onChange, children, required }: {
  label: string; value: string; onChange: (value: string) => void; children: ReactNode; required?: boolean;
}) {
  return <label className="field"><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)} required={required}>{children}</select></label>;
}
function TextArea({ label, value, onChange, placeholder, required, rows = 4 }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string; required?: boolean; rows?: number;
}) {
  return <label className="field"><span>{label}</span><textarea value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} required={required} rows={rows} /></label>;
}
function Panel({ title, subtitle, children, action }: { title: string; subtitle?: string; children: ReactNode; action?: ReactNode }) {
  return <section className="panel"><div className="panel-heading"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>{children}</section>;
}
function Badge({ value }: { value: string }) {
  const key = value.toLowerCase();
  const tone = ["completed", "approved", "accepted", "online", "resolved", "paid"].some((item) => key.includes(item))
    ? "good" : ["rejected", "cancelled", "failed", "offline"].some((item) => key.includes(item)) ? "muted" : "warm";
  return <span className={"status-badge " + tone}>{statusLabel(value)}</span>;
}

function AuthScreen({ initialAccountType, onAuthenticated, onBack }: { initialAccountType: AccountType; onAuthenticated: (profile: AuthProfile) => void; onBack: () => void }) {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [accountType, setAccountType] = useState<AccountType>(initialAccountType);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("+234");
  const [area, setArea] = useState("");
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setSuccess("");
    try {
      if (mode === "signin") {
        onAuthenticated(await signIn(email, password));
      } else if (mode === "signup") {
        const result = await signUp({ name, email, phone, area, address, password, accountType });
        if (result.profile) onAuthenticated(result.profile);
        else setSuccess("Your account has been created. Check your email to confirm it, then return here to sign in.");
      } else {
        await requestPasswordReset(email);
        setSuccess("Password reset instructions have been sent if the email belongs to an account.");
      }
    } catch (err) { setError(err instanceof Error ? err.message : "Something went wrong. Please try again."); }
    finally { setBusy(false); }
  }
  async function google() {
    setBusy(true); setError("");
    try { await signInGoogle(); }
    catch (err) { setError(err instanceof Error ? err.message : "Google sign-in could not start."); setBusy(false); }
  }
  return <div className="auth-page">
    <div className="auth-side">
      <button className="brand brand-light" onClick={onBack}><span className="brand-mark">N</span><span>Neighbourhood<span className="brand-soft"> Help</span></span></button>
      <div className="auth-side-copy"><span className="eyebrow eyebrow-light">GOOD HELP, CLOSE TO HOME</span><h1>Make everyday life a little easier.</h1><p>Find reliable local help for the things that need doing, right in your neighbourhood.</p><div className="auth-points"><span>✓ Local service requests</span><span>✓ Verified helpers</span><span>✓ Clear task updates</span></div></div>
      <span className="auth-footnote">Built for the way neighbourhoods work.</span>
    </div>
    <div className="auth-main">
      <button className="back-link" onClick={onBack}>← Back to home</button>
      <div className="auth-card">
        <div className="auth-title"><span className="eyebrow">{mode === "signup" ? "GET STARTED" : mode === "forgot" ? "ACCOUNT RECOVERY" : "WELCOME BACK"}</span>
          <h2>{mode === "signup" ? "Create your account" : mode === "forgot" ? "Reset your password" : "Sign in to continue"}</h2>
          <p>{mode === "signup" ? "Join your neighbourhood, as a customer or a helper." : mode === "forgot" ? "We'll send you a secure password reset link." : "Your neighbourhood is only a few steps away."}</p>
        </div>
        {error && <ErrorText>{error}</ErrorText>}{success && <SuccessText>{success}</SuccessText>}
        <form onSubmit={submit} className="form-stack">
          {mode === "signup" && <>
            <div className="account-choice">
              <button type="button" className={accountType === "customer" ? "choice active" : "choice"} onClick={() => setAccountType("customer")}><strong>Customer</strong><small>Request a service</small></button>
              <button type="button" className={accountType === "helper" ? "choice active" : "choice"} onClick={() => setAccountType("helper")}><strong>Helper</strong><small>Offer local services</small></button>
            </div>
            <Input label="Full name" value={name} onChange={setName} required placeholder="Your name" />
            <Input label="Phone number" value={phone} onChange={setPhone} required placeholder="+234 801 234 5678" />
            {accountType === "customer" && <>
              <Input label="Neighbourhood / area" value={area} onChange={setArea} required placeholder="e.g. Ikorodu" />
              <Input label="Address" value={address} onChange={setAddress} required placeholder="Street and house details" />
            </>}
          </>}
          <Input label="Email address" value={email} onChange={setEmail} type="email" required placeholder="you@example.com" />
          {mode !== "forgot" && <Input label="Password" value={password} onChange={setPassword} type="password" required placeholder={mode === "signup" ? "At least 8 characters" : "Your password"} />}
          {mode === "signup" && <p className="form-hint">We'll email you a confirmation link before you can use your account. Helper verification is a separate review process.</p>}
          <Button type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset link" : "Sign in"}</Button>
        </form>
        {mode === "signin" && <>
          <button className="text-button" onClick={() => { setMode("forgot"); setError(""); setSuccess(""); }}>Forgot password?</button>
          <div className="or-divider"><span>or</span></div>
          <Button tone="secondary" onClick={google} disabled={busy}>Continue with Google</Button>
          <p className="auth-switch">New to Neighbourhood Help? <button className="text-button" onClick={() => { setMode("signup"); setError(""); setSuccess(""); }}>Create an account</button></p>
        </>}
        {mode !== "signin" && <p className="auth-switch"><button className="text-button" onClick={() => { setMode("signin"); setError(""); setSuccess(""); }}>← Back to sign in</button></p>}
        <p className="privacy-note">By continuing, you agree to use location sharing only when needed for a service and with clear consent.</p>
      </div>
    </div>
  </div>;
}

function PublicHome({ catalog, onSignIn, onSignUp }: { catalog: Catalog | null; onSignIn: () => void; onSignUp: (type: AccountType) => void }) {
  return <div className="public-site">
    <header className="public-header">
      <button className="brand" onClick={onSignIn}><span className="brand-mark">N</span><span>Neighbourhood<span className="brand-soft"> Help</span></span></button>
      <nav><a href="#how">How it works</a><a href="#services">Services</a><a href="#helpers">Become a helper</a></nav>
      <div className="header-actions"><button className="button button-ghost" onClick={onSignIn}>Sign in</button><button className="button button-primary" onClick={() => onSignUp("customer")}>Get started</button></div>
    </header>
    <main>
      <section className="hero">
        <div className="hero-copy"><span className="eyebrow">YOUR COMMUNITY. A LITTLE MORE HELPFUL.</span>
          <h1>Good help,<br /><em>close to home.</em></h1>
          <p>From laundry and home care to everyday errands, find local help for the tasks that keep life moving.</p>
          <div className="hero-actions"><Button onClick={() => onSignUp("customer")}>Request a service <span>↗</span></Button><button className="button button-secondary" onClick={() => onSignUp("helper")}>Become a helper</button></div>
          <div className="hero-proof"><span className="proof-icon">✓</span><span>Requests are matched with eligible local helpers.</span></div>
        </div>
        <div className="hero-art" aria-hidden="true"><div className="hero-orbit orbit-one"></div><div className="hero-orbit orbit-two"></div><div className="hero-house"><div className="house-roof"></div><div className="house-body"><div className="house-door"></div><div className="house-window"></div></div></div><div className="float-card float-card-one"><span className="float-icon">✦</span><div><strong>Everyday help</strong><small>Right around you</small></div></div><div className="float-card float-card-two"><span className="float-check">✓</span><div><strong>Clear updates</strong><small>From request to done</small></div></div><div className="hero-leaf leaf-one"></div><div className="hero-leaf leaf-two"></div></div>
      </section>
      <section className="trust-strip"><span>Made for local neighbourhoods</span><span>Customer-first matching</span><span>Private, consent-led location sharing</span></section>
      <section id="how" className="section how-section"><div className="section-intro"><span className="eyebrow">SIMPLE FROM THE START</span><h2>Help that fits into<br />your everyday.</h2><p>Book the task, stay informed, and confirm when the work is complete.</p></div>
        <div className="steps-grid"><article><span className="step-number">01</span><div className="step-icon">⌕</div><h3>Tell us what you need</h3><p>Choose a service, describe the task and share your neighbourhood.</p></article><article><span className="step-number">02</span><div className="step-icon">↗</div><h3>Get matched locally</h3><p>Eligible helpers receive the request. You see the details when a helper accepts.</p></article><article><span className="step-number">03</span><div className="step-icon">✓</div><h3>Follow the progress</h3><p>Chat, track active work with consent and confirm the task when it's done.</p></article></div>
      </section>
      <section id="services" className="section services-section"><div className="section-heading"><div><span className="eyebrow">EVERYDAY SERVICES</span><h2>Small tasks. Big relief.</h2></div><span className="section-note">Service availability depends on your area and helper capacity.</span></div>
        <div className="service-grid">{catalog?.services?.length ? catalog.services.slice(0, 8).map((service) => <article className="service-tile" key={service.id}><span className="service-symbol">{service.icon || "✦"}</span><h3>{service.name}</h3><p>{service.description}</p><button className="service-link" onClick={() => onSignUp("customer")}>Request this service <span>↗</span></button></article>) : <div className="service-tile"><span className="service-symbol">✦</span><h3>Neighbourhood services</h3><p>Explore available help after signing in.</p></div>}</div>
      </section>
      <section id="helpers" className="helper-banner"><div><span className="eyebrow eyebrow-light">FOR LOCAL HELPERS</span><h2>Your skills can make<br />someone's day easier.</h2><p>Apply to offer services in your community. Every helper application is reviewed before job access is granted.</p><Button tone="secondary" onClick={() => onSignUp("helper")}>Apply to become a helper <span>↗</span></Button></div><div className="helper-banner-art"><div className="helper-circle">✦</div><span className="helper-banner-tag">Local work. Real impact.</span></div></section>
      <section className="section values-section"><div><span className="eyebrow">BUILT AROUND TRUST</span><h2>Clear steps.<br />No guesswork.</h2></div><div className="value-list"><article><b>01</b><div><h3>No made-up upfront prices</h3><p>Request submission does not show invented prices or arrival times. Final pricing is handled through the platform workflow.</p></div></article><article><b>02</b><div><h3>Private helper verification</h3><p>Identity evidence is uploaded privately and reviewed. Uploading a document does not mean a helper is approved.</p></div></article><article><b>03</b><div><h3>Location with permission</h3><p>Live sharing is limited to active tasks and can be stopped. It is not background tracking.</p></div></article></div></section>
    </main>
    <footer className="public-footer"><div className="brand"><span className="brand-mark">N</span><span>Neighbourhood<span className="brand-soft"> Help</span></span></div><span>Good help, close to home.</span><button onClick={onSignIn}>Sign in</button></footer>
  </div>;
}

function CustomerOverview({ profile, requests, routinesCount, onTab }: { profile: AuthProfile; requests: ServiceRequest[]; routinesCount: number; onTab: (tab: Tab) => void }) {
  const active = requests.filter((request) => !["completed", "cancelled"].includes(request.status));
  const completed = requests.filter((request) => request.status === "completed");
  return <>
    <div className="welcome-row"><div><span className="eyebrow">CUSTOMER SPACE</span><h1>Good to see you, {profile.name.split(" ")[0]}.</h1><p>What can we help you take care of today?</p></div><Button onClick={() => onTab("new-request")}>＋ New request</Button></div>
    <div className="metric-grid"><div className="metric-card"><span>Active requests</span><strong>{active.length}</strong><small>Tasks in progress or matching</small></div><div className="metric-card"><span>Completed</span><strong>{completed.length}</strong><small>Tasks you've confirmed</small></div><div className="metric-card"><span>Saved routines</span><strong>{routinesCount}</strong><small>View your recurring visits</small><button onClick={() => onTab("routines")}>Manage routines →</button></div></div>
    <div className="content-grid"><Panel title="Your active requests" subtitle="Live updates from your neighbourhood."><RequestList requests={active.slice(0, 3)} compact onRefresh={() => onTab("requests")} onAction={() => onTab("requests")} /></Panel><Panel title="Quick actions"><div className="quick-actions"><button onClick={() => onTab("new-request")}><span>＋</span><div><b>Request help</b><small>Tell us what you need</small></div><i>→</i></button><button onClick={() => onTab("messages")}><span>✉</span><div><b>Open messages</b><small>Talk about an active task</small></div><i>→</i></button><button onClick={() => onTab("support")}><span>♡</span><div><b>Get support</b><small>We're here to help</small></div><i>→</i></button></div></Panel></div>
  </>;
}

function RequestList({ requests, compact = false, onRefresh, onAction }: {
  requests: ServiceRequest[]; compact?: boolean; onRefresh: () => void; onAction: (request: ServiceRequest) => void;
}) {
  if (!requests.length) return <Empty title="Nothing here yet" body="When you submit a service request, its progress will appear here." action={!compact && <Button onClick={onRefresh}>Refresh list</Button>} />;
  return <div className="request-list">{requests.map((request) => <article className="request-card" key={request.id}>
    <div className="request-card-main"><div className="request-icon">⌂</div><div className="request-info"><div className="request-topline"><h3>{request.task_title || request.service_name}</h3><Badge value={request.status} /></div><p>{request.service_name} · {request.area}</p><small>{request.address_snapshot?.address || "Address saved with request"} · {dateLabel(request.scheduled_at || request.created_at)}</small></div></div>
    {!compact && <div className="request-card-actions"><Button tone="secondary" onClick={() => onAction(request)}>View details</Button></div>}
    {compact && <button className="arrow-only" onClick={() => onAction(request)}>→</button>}
  </article>)}</div>;
}

function CustomerRequestForm({ catalog, onCreated, notify }: { catalog: Catalog | null; onCreated: () => void; notify: (message: string, isError?: boolean) => void }) {
  const [serviceId, setServiceId] = useState("");
  const [area, setArea] = useState("");
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [when, setWhen] = useState("ASAP");
  const [scheduledAt, setScheduledAt] = useState("");
  const [position, setPosition] = useState<Position | null>(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function locate() {
    setLocating(true); setError("");
    try { const current = await getPosition(); setPosition(current); }
    catch (err) { setError(err instanceof Error ? err.message : "Location is required."); }
    finally { setLocating(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (!position) { setError("Allow location access before submitting your request."); return; }
    if (!catalog?.services.find((service) => service.id === serviceId)) { setError("Choose a service from the current catalogue."); return; }
    if (when === "Scheduled" && (!scheduledAt || new Date(scheduledAt).getTime() <= Date.now())) { setError("Choose a date and time in the future."); return; }
    setBusy(true);
    try {
      await createRequest({ serviceId, description: description.trim(), area, address: address.trim(), preferredWindow: when, scheduledAt: when === "Scheduled" ? new Date(scheduledAt).toISOString() : undefined, latitude: position.latitude, longitude: position.longitude });
      notify("Your request has been submitted. We'll update you when a helper responds.");
      onCreated();
    } catch (err) { setError(err instanceof Error ? err.message : "The request could not be submitted."); }
    finally { setBusy(false); }
  }
  return <Panel title="Request a service" subtitle="Tell us what needs doing. You won't see an estimated price or arrival time at this stage.">
    {error && <ErrorText>{error}</ErrorText>}
    <form className="form-grid" onSubmit={submit}>
      <Select label="Service" value={serviceId} onChange={setServiceId} required><option value="">Choose a service</option>{catalog?.services.map((service) => <option value={service.id} key={service.id}>{service.name}</option>)}</Select>
      <Select label="Neighbourhood" value={area} onChange={setArea} required><option value="">Choose your area</option>{catalog?.areas.map((item) => <option value={item.name} key={item.id}>{item.name}</option>)}</Select>
      <div className="field full-field"><TextArea label="Describe the task" value={description} onChange={setDescription} placeholder="What do you need help with? Add useful details." required rows={4} /></div>
      <div className="field full-field"><Input label="Service address" value={address} onChange={setAddress} required placeholder="House number, street and any directions" /></div>
      <div className="field full-field">
        <span className="field-label">Location permission</span>
        <div className="location-gate"><div><b>{position ? "Location captured" : "Your location is needed to match nearby helpers"}</b><small>{position ? "Coordinates are attached securely to this service request." : "Your browser will ask for permission. We only use this for your request."}</small></div><Button tone="secondary" disabled={locating} onClick={locate}>{locating ? "Finding location…" : position ? "Update location" : "Allow location"}</Button></div>
        {position && <small className="success-inline">✓ Location ready · accuracy around {Math.round(position.accuracy || 0)} metres</small>}
      </div>
      <Select label="When do you need help?" value={when} onChange={setWhen}><option>ASAP</option><option>Scheduled</option></Select>
      {when === "Scheduled" && <Input label="Preferred date and time" type="datetime-local" value={scheduledAt} onChange={setScheduledAt} required min={new Date(Date.now() + 60000).toISOString().slice(0, 16)} />}
      <div className="form-note full-field"><span>ⓘ</span><p>We do not show a made-up price or ETA. A suitable helper will respond through the platform if one is available.</p></div>
      <div className="full-field form-footer"><Button type="submit" disabled={busy || !position}>{busy ? "Submitting…" : "Review and submit request"}</Button></div>
    </form>
  </Panel>;
}

function RequestsPage({ requests, workflows, refresh, notify, onOpenMessages }: {
  requests: ServiceRequest[]; workflows: CustomerWorkflows | null; refresh: () => void; notify: (message: string, isError?: boolean) => void; onOpenMessages: () => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [completionCode, setCompletionCode] = useState<{ id: string; code: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [live, setLive] = useState<{ latitude: number; longitude: number; recorded_at: string; expires_at: string } | null>(null);
  const [quote, setQuote] = useState<{ status: string; message?: string; pricing_id?: string | null; amount_minor?: number | null; currency?: string | null; authorization_url?: string | null; quote?: { scope_description: string; total_minor: number; currency: string; expires_at: string } } | null>(null);
  const current = requests.find((request) => request.id === selected) || null;
  async function issueCode(id: string) {
    setBusy(id);
    try { const result = await issueCompletionCode(id); setCompletionCode({ id, code: result.code, expiresAt: result.expiresAt }); }
    catch (err) { notify(err instanceof Error ? err.message : "Could not issue the completion code.", true); }
    finally { setBusy(""); }
  }
  async function cancel(id: string) {
    if (!window.confirm("Cancel this service request?")) return;
    setBusy(id);
    try { await cancelRequest(id); notify("Request cancelled."); refresh(); setSelected(null); }
    catch (err) { notify(err instanceof Error ? err.message : "This request could not be cancelled.", true); }
    finally { setBusy(""); }
  }
  async function getTracking(id: string) {
    setBusy(id);
    try { setLive(await getLiveLocation(id)); if (!live) notify("No current location update is available. The helper may not be sharing at this moment."); }
    catch (err) { notify(err instanceof Error ? err.message : "Location could not be loaded.", true); }
    finally { setBusy(""); }
  }
  async function getQuote(id: string) {
    setBusy(id); setQuote(null);
    try { setQuote(await getPaystackQuote(id)); }
    catch (err) { notify(err instanceof Error ? err.message : "Payment quote is not available.", true); }
    finally { setBusy(""); }
  }
  async function payNow() {
    if (!current || !quote?.pricing_id) return;
    setBusy(current.id);
    try {
      const checkout = await createPaystackCheckout(current.id, quote.pricing_id);
      if (checkout.authorization_url) window.location.assign(checkout.authorization_url);
      else notify("The payment provider did not return a checkout link.", true);
    } catch (err) { notify(err instanceof Error ? err.message : "Checkout could not be started.", true); }
    finally { setBusy(""); }
  }
  async function submitReview(event: FormEvent) {
    event.preventDefault(); if (!current) return;
    setBusy(current.id);
    try { await createReview({ requestId: current.id, rating: reviewRating, comment: reviewComment }); notify("Thank you. Your review has been saved."); refresh(); }
    catch (err) { notify(err instanceof Error ? err.message : "Review could not be saved.", true); }
    finally { setBusy(""); }
  }
  const alreadyReviewed = current && workflows?.reviews.some((review) => review.request_id === current.id);
  return <div className="split-layout">
    <Panel title="Your requests" subtitle="Track matching, active tasks and completed work.">
      <RequestList requests={requests} onRefresh={refresh} onAction={(request) => { setSelected(request.id); setQuote(null); setLive(null); }} />
    </Panel>
    <Panel title={current ? "Request details" : "Select a request"} subtitle={current ? "All status changes are confirmed by the service backend." : "Choose a request to see progress and available actions."}>
      {!current ? <Empty title="No request selected" body="Select a task from your list to view the latest details." /> : <>
        <div className="detail-head"><Badge value={current.status} /><h3>{current.task_title || current.service_name}</h3><p>{current.service_name} · {current.area}</p></div>
        <div className="detail-pairs"><div><small>Address</small><b>{current.address_snapshot?.address || "Not provided"}</b></div><div><small>Preferred time</small><b>{dateLabel(current.scheduled_at)}</b></div><div><small>Helper</small><b>{current.helper_name || "Waiting for a response"}</b></div><div><small>Created</small><b>{dateLabel(current.created_at)}</b></div></div>
        <p className="detail-description">{current.description}</p>
        {completionCode?.id === current.id && <div className="completion-code"><small>YOUR CUSTOMER COMPLETION CODE</small><strong>{completionCode.code}</strong><p>Give this code to your helper only when the work is finished. It expires {dateLabel(completionCode.expiresAt)}.</p></div>}
        <div className="detail-actions">
          {current.status === "awaiting_confirmation" && <Button onClick={() => void issueCode(current.id)} disabled={busy === current.id}>{busy === current.id ? "Loading…" : completionCode?.id === current.id ? "Refresh completion code" : "Get completion code"}</Button>}
          {["matching", "assigned"].includes(current.status) && <Button tone="danger" onClick={() => void cancel(current.id)} disabled={busy === current.id}>Cancel request</Button>}
          {["assigned", "on_the_way", "in_progress"].includes(current.status) && <Button tone="secondary" onClick={() => void getTracking(current.id)} disabled={busy === current.id}>Check live location</Button>}
          {current.agreed_price_minor != null && !["cancelled"].includes(current.status) && <Button tone="secondary" onClick={() => void getQuote(current.id)} disabled={busy === current.id}>View final payment quote</Button>}
        </div>
        {live && <div className="location-card"><b>Latest location</b><p>{live.latitude.toFixed(5)}, {live.longitude.toFixed(5)} · updated {dateLabel(live.recorded_at)}</p><a href={"https://www.openstreetmap.org/?mlat=" + live.latitude + "&mlon=" + live.longitude + "#map=17/" + live.latitude + "/" + live.longitude} target="_blank" rel="noreferrer">Open map ↗</a></div>}
        {quote && <div className="quote-card"><div className="quote-head"><b>Payment status</b><Badge value={quote.status} /></div>{quote.quote && <><p>{quote.quote.scope_description}</p><strong>{money(quote.quote.total_minor, quote.quote.currency)}</strong></>}{quote.message && <p>{quote.message}</p>}{quote.status === "not_configured" && <p>Online checkout is not enabled for this request yet. Contact support for guidance.</p>}{quote.pricing_id && <Button onClick={() => void payNow()} disabled={busy === current.id}>Continue to secure checkout</Button>}</div>}
        {current.status === "completed" && !alreadyReviewed && <form onSubmit={submitReview} className="review-form"><h4>How was the service?</h4><div className="rating-row">{[1,2,3,4,5].map((rating) => <button type="button" key={rating} className={reviewRating >= rating ? "star active" : "star"} onClick={() => setReviewRating(rating)}>★</button>)}</div><TextArea label="Comment (optional)" value={reviewComment} onChange={setReviewComment} rows={2} placeholder="Share a little feedback" /><Button type="submit" disabled={busy === current.id}>Submit review</Button></form>}
        {alreadyReviewed && <SuccessText>Your review has been recorded. Thank you.</SuccessText>}
      </>}
    </Panel>
  </div>;
}

function RoutinesPage({ catalog, workflows, refresh, notify }: { catalog: Catalog | null; workflows: CustomerWorkflows | null; refresh: () => void; notify: (message: string, error?: boolean) => void }) {
  const [serviceId, setServiceId] = useState("");
  const [area, setArea] = useState("");
  const [title, setTitle] = useState("");
  const [address, setAddress] = useState("");
  const [frequency, setFrequency] = useState("Weekly");
  const [scheduledAt, setScheduledAt] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!scheduledAt || new Date(scheduledAt).getTime() <= Date.now()) { notify("Choose a first visit in the future.", true); return; }
    setBusy(true);
    try {
      await createRoutine({ serviceId, area, title, address, frequency, scheduledAt: new Date(scheduledAt).toISOString(), timezone: "Africa/Lagos" });
      notify("Your recurring schedule has been saved."); setTitle(""); setAddress(""); setScheduledAt(""); refresh();
    } catch (err) { notify(err instanceof Error ? err.message : "The routine could not be saved.", true); }
    finally { setBusy(false); }
  }
  async function changeStatus(id: string, status: "active" | "paused" | "cancelled") {
    try { await setRoutineStatus(id, status); notify("Routine updated."); refresh(); }
    catch (err) { notify(err instanceof Error ? err.message : "Routine could not be updated.", true); }
  }
  return <div className="content-grid">
    <Panel title="Recurring routines" subtitle="A schedule creates normal service requests when each visit is due.">
      {!workflows?.routines.length ? <Empty title="No routines yet" body="Create a repeating schedule for a service you request regularly." /> : <div className="simple-list">{workflows.routines.map((routine) => <article className="simple-row" key={routine.id}><div><b>{routine.title || routine.service_name || "Regular service"}</b><p>{routine.service_name} · {routine.area} · {routine.frequency}</p><small>Next visit: {dateLabel(routine.next_run_at)}</small></div><div className="row-actions"><Badge value={routine.status} />{routine.status === "active" ? <Button tone="secondary" onClick={() => void changeStatus(routine.id, "paused")}>Pause</Button> : routine.status === "paused" ? <Button tone="secondary" onClick={() => void changeStatus(routine.id, "active")}>Resume</Button> : null}{routine.status !== "cancelled" && <Button tone="danger" onClick={() => void changeStatus(routine.id, "cancelled")}>Cancel</Button>}</div></article>)}</div>}
    </Panel>
    <Panel title="Create a routine" subtitle="Choose your first visit date and local time.">
      <form className="form-stack" onSubmit={save}>
        <Input label="Routine name" value={title} onChange={setTitle} required placeholder="e.g. Weekly laundry" />
        <Select label="Service" value={serviceId} onChange={setServiceId} required><option value="">Choose service</option>{catalog?.services.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</Select>
        <Select label="Neighbourhood" value={area} onChange={setArea} required><option value="">Choose area</option>{catalog?.areas.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}</Select>
        <Input label="Service address" value={address} onChange={setAddress} required placeholder="Address for each visit" />
        <Select label="Repeat" value={frequency} onChange={setFrequency}><option>Weekly</option><option>Every 2 weeks</option><option>Monthly</option></Select>
        <Input label="First visit" type="datetime-local" value={scheduledAt} onChange={setScheduledAt} required min={new Date(Date.now() + 60000).toISOString().slice(0,16)} />
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save routine"}</Button>
      </form>
    </Panel>
  </div>;
}

function MessagesPage({ chats, profileId, refresh, notify }: { chats: ChatSummary[]; profileId: string; refresh: () => void; notify: (message: string, error?: boolean) => void }) {
  const [selected, setSelected] = useState<ChatSummary | null>(null);
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    setThread(null);
    if (selected) {
      getChat(selected.request_offer_id).then((data) => {
        if (!disposed) {
          setThread(data);
          unsubscribe = subscribeToChat(data.chat.chat_id, (incoming: ChatMessage) => {
            setThread((current) => {
              if (!current || current.messages.some((item) => item.id === incoming.id)) return current;
              return { ...current, messages: [...current.messages, incoming].sort((a,b) => a.created_at.localeCompare(b.created_at)) };
            });
          });
        }
      }).catch((err) => { if (!disposed) notify(err instanceof Error ? err.message : "Conversation could not be opened.", true); });
    }
    return () => { disposed = true; unsubscribe?.(); };
  }, [selected?.request_offer_id]);
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!thread || !message.trim()) return;
    setBusy(true);
    try {
      const sent = await sendChatMessage(thread.chat.chat_id, message.trim());
      setThread((current) => current ? { ...current, messages: [...current.messages.filter((item) => item.id !== sent.id), sent] } : current);
      setMessage(""); refresh();
    } catch (err) { notify(err instanceof Error ? err.message : "Message could not be sent.", true); }
    finally { setBusy(false); }
  }
  return <div className="messages-layout">
    <Panel title="Conversations" subtitle="Private chats linked to service requests.">
      {!chats.length ? <Empty title="No conversations" body="A conversation will appear when a helper has responded to a request." /> : <div className="chat-list">{chats.map((chat) => <button key={chat.chat_id} className={selected?.chat_id === chat.chat_id ? "chat-list-item active" : "chat-list-item"} onClick={() => setSelected(chat)}><span className="avatar">{(chat.counterpart_name || "N").slice(0,1).toUpperCase()}</span><span><b>{chat.counterpart_name}</b><small>{chat.task_title}</small><small className="chat-preview">{chat.last_message}</small></span><i>→</i></button>)}</div>}
    </Panel>
    <Panel title={selected ? selected.counterpart_name : "Your messages"} subtitle={selected ? selected.task_title + " · " + statusLabel(selected.request_status) : "Choose a conversation to read and reply."}>
      {!selected || !thread ? <Empty title="No conversation selected" body="Your request messages will stay private to you and the assigned helper." /> : <>
        <div className="message-thread">{thread.messages.map((item) => <div className={item.sender_id === profileId ? "message-bubble message-own" : "message-bubble"} key={item.id}><p>{item.body}</p><small>{dateLabel(item.created_at)}</small></div>)}</div>
        {thread.chat.can_send === false ? <div className="form-hint">This conversation is read-only because the request is no longer active.</div> : <form className="chat-compose" onSubmit={send}><input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Write a message…" maxLength={3000} /><Button type="submit" disabled={busy || !message.trim()}>{busy ? "Sending…" : "Send"}</Button></form>}
      </>}
    </Panel>
  </div>;
}

function SupportPage({ accountType, workflows, helperSupport, requests, refresh, notify }: {
  accountType: AccountType; workflows: CustomerWorkflows | null; helperSupport: SupportData | null; requests: ServiceRequest[];
  refresh: () => void; notify: (message: string, error?: boolean) => void;
}) {
  const [category, setCategory] = useState("General question");
  const [requestId, setRequestId] = useState("");
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");
  const [activeCase, setActiveCase] = useState("");
  const [busy, setBusy] = useState(false);
  const cases = accountType === "customer" ? (workflows?.support_cases || []) : (helperSupport?.cases || []);
  const messages = accountType === "customer" ? (workflows?.support_messages || []) : (helperSupport?.messages || []);
  async function createCase(event: FormEvent) {
    event.preventDefault(); setBusy(true);
    try {
      const input = { requestId: requestId || null, category, message: message.trim(), priority: "normal" };
      if (accountType === "customer") await createCustomerSupportCase(input);
      else await createHelperSupportCase(input);
      setMessage(""); notify("Your support case has been created."); refresh();
    } catch (err) { notify(err instanceof Error ? err.message : "Support case could not be created.", true); }
    finally { setBusy(false); }
  }
  async function sendReply(event: FormEvent) {
    event.preventDefault(); if (!activeCase || !reply.trim()) return;
    setBusy(true);
    try {
      if (accountType === "customer") await sendCustomerSupportMessage(activeCase, reply.trim());
      else await sendHelperSupportMessage(activeCase, reply.trim());
      setReply(""); notify("Your reply has been sent."); refresh();
    } catch (err) { notify(err instanceof Error ? err.message : "Reply could not be sent.", true); }
    finally { setBusy(false); }
  }
  return <div className="content-grid">
    <Panel title="Contact support" subtitle="Open a case about a service, account or safety concern.">
      <form className="form-stack" onSubmit={createCase}>
        <Select label="Topic" value={category} onChange={setCategory}><option>General question</option><option>Service issue</option><option>Payment question</option><option>Helper verification</option><option>Safety concern</option><option>Account and privacy</option></Select>
        <Select label="Related request (optional)" value={requestId} onChange={setRequestId}><option value="">No specific request</option>{requests.map((request) => <option value={request.id} key={request.id}>{request.task_title || request.service_name} · {request.id.slice(0,8)}</option>)}</Select>
        <TextArea label="How can we help?" value={message} onChange={setMessage} required placeholder="Describe the issue and the help you need." />
        <Button type="submit" disabled={busy || !message.trim()}>{busy ? "Sending…" : "Create support case"}</Button>
      </form>
    </Panel>
    <Panel title="Your support cases" subtitle="Replies stay connected to your account and request.">
      {!cases.length ? <Empty title="No open cases" body="When you contact support, your case and replies will appear here." /> : <div className="simple-list">{cases.map((item) => <article className="support-item" key={item.id}><div className="support-item-head"><b>{item.category}</b><Badge value={item.status} /></div><small>{item.priority} priority · opened {dateLabel(item.created_at)}</small><div className="support-messages">{messages.filter((entry) => entry.case_id === item.id).map((entry) => <p key={entry.id}>{entry.body}<small>{dateLabel(entry.created_at)}</small></p>)}</div><button className="text-button" onClick={() => setActiveCase(activeCase === item.id ? "" : item.id)}>{activeCase === item.id ? "Close reply" : "Reply to this case"} →</button>{activeCase === item.id && <form className="chat-compose" onSubmit={sendReply}><input value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Write your reply…" required /><Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send"}</Button></form>}</article>)}</div>}
    </Panel>
  </div>;
}

function AccountPage({ profile, workflows, refresh, notify }: { profile: AuthProfile; workflows: CustomerWorkflows | null; refresh: () => void; notify: (message: string, error?: boolean) => void }) {
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [email, setEmail] = useState(profile.email);
  const [label, setLabel] = useState("Home");
  const [addressLine, setAddressLine] = useState(profile.address);
  const [addressArea, setAddressArea] = useState(profile.area);
  const [busy, setBusy] = useState(false);
  const prefs = workflows?.notification_preferences;
  async function saveProfile(event: FormEvent) {
    event.preventDefault(); setBusy(true);
    try {
      const result = await updateCustomerProfile(name, phone, email);
      notify(result.emailChangeRequested ? "Profile saved. Confirm the email change using the message sent to your new address." : "Profile updated.");
      refresh();
    } catch (err) { notify(err instanceof Error ? err.message : "Profile could not be updated.", true); }
    finally { setBusy(false); }
  }
  async function addAddress(event: FormEvent) {
    event.preventDefault(); setBusy(true);
    try { await saveAddress({ label, addressLine, area: addressArea, isDefault: !workflows?.saved_addresses.length }); notify("Address saved."); setAddressLine(""); refresh(); }
    catch (err) { notify(err instanceof Error ? err.message : "Address could not be saved.", true); }
    finally { setBusy(false); }
  }
  async function setPreference(key: keyof NonNullable<CustomerWorkflows["notification_preferences"]>, value: boolean) {
    if (!prefs) return;
    const next = { ...prefs, [key]: value };
    try {
      await updateNotificationPreferences({
        requestUpdates: next.request_updates, routineReminders: next.routine_reminders,
        communityNews: next.community_news, smsRequestUpdates: next.sms_request_updates,
        smsRoutineReminders: next.sms_routine_reminders,
      });
      refresh();
    } catch (err) { notify(err instanceof Error ? err.message : "Preference could not be saved.", true); }
  }
  return <div className="content-grid">
    <Panel title="Your profile" subtitle="Keep your contact details up to date.">
      <form className="form-stack" onSubmit={saveProfile}>
        <Input label="Full name" value={name} onChange={setName} required />
        <Input label="Phone number" value={phone} onChange={setPhone} required placeholder="+234…" />
        <Input label="Email address" value={email} onChange={setEmail} type="email" required />
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save profile"}</Button>
      </form>
    </Panel>
    <Panel title="Saved addresses" subtitle="Choose a saved address for future requests.">
      <div className="simple-list">{(workflows?.saved_addresses || []).map((item) => <article className="simple-row" key={item.id}><div><b>{item.label || "Address"}</b><p>{item.address_line}</p><small>{item.area}{item.instructions ? " · " + item.instructions : ""}</small></div><div className="row-actions">{item.is_default ? <Badge value="Default" /> : <Button tone="secondary" onClick={() => void setDefaultAddress(item.id).then(() => { notify("Default address updated."); refresh(); }).catch((err) => notify(err.message, true))}>Make default</Button>}<Button tone="danger" onClick={() => void deleteAddress(item.id).then(() => { notify("Address removed."); refresh(); }).catch((err) => notify(err.message, true))}>Remove</Button></div></article>)}</div>
      <form className="form-stack address-form" onSubmit={addAddress}>
        <h3>Add an address</h3><Input label="Label" value={label} onChange={setLabel} required /><Input label="Address" value={addressLine} onChange={setAddressLine} required /><Input label="Area" value={addressArea} onChange={setAddressArea} required /><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save address"}</Button>
      </form>
    </Panel>
    <Panel title="Notification preferences" subtitle="Choose which in-app and SMS updates you want to receive.">
      {prefs ? <div className="preference-list">
        <Preference label="Request updates" checked={prefs.request_updates} onChange={(value) => void setPreference("request_updates", value)} />
        <Preference label="Routine reminders" checked={prefs.routine_reminders} onChange={(value) => void setPreference("routine_reminders", value)} />
        <Preference label="Community news" checked={prefs.community_news} onChange={(value) => void setPreference("community_news", value)} />
        <Preference label="SMS request updates" checked={prefs.sms_request_updates} onChange={(value) => void setPreference("sms_request_updates", value)} />
        <Preference label="SMS routine reminders" checked={prefs.sms_routine_reminders} onChange={(value) => void setPreference("sms_routine_reminders", value)} />
      </div> : <p className="muted">Notification preferences are loading.</p>}
    </Panel>
    <Panel title="Privacy and security" subtitle="Your account data and documents are handled by the platform.">
      <div className="privacy-card"><b>Your location stays purpose-limited.</b><p>Request location is used for nearby matching. Helper live location is shared only during an active task with consent and can be stopped.</p></div>
      <div className="privacy-card"><b>Helper documents are private.</b><p>Identity evidence is kept in a private bucket and is not displayed publicly or treated as approval.</p></div>
      <p className="form-hint">For a data access or account deletion request, open a support case and select “Account and privacy”.</p>
    </Panel>
  </div>;
}
function Preference({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="preference"><span>{label}</span><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /></label>;
}

function ApplicationPage({ profile, catalog, application, evidence, refresh, notify }: {
  profile: AuthProfile; catalog: Catalog | null; application: HelperApplication | null; evidence: HelperEvidence[];
  refresh: () => void; notify: (message: string, error?: boolean) => void;
}) {
  const [fullName, setFullName] = useState(application?.full_name || profile.name);
  const [phone, setPhone] = useState(application?.phone_e164 || profile.phone || "+234");
  const [whatsapp, setWhatsapp] = useState(application?.phone_e164 || profile.phone || "+234");
  const [services, setServices] = useState<string[]>(application?.services || []);
  const [areas, setAreas] = useState<string[]>(application?.areas || []);
  const [available, setAvailable] = useState(application?.availability_preference ?? true);
  const [consent, setConsent] = useState(false);
  const [frontFile, setFrontFile] = useState<File | null>(null);
  const [backFile, setBackFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadMessage, setUploadMessage] = useState("");
  const [error, setError] = useState("");
  const frontReady = evidence.some((item) => item.kind === "identity_front" && item.review_state !== "rejected");
  const backReady = evidence.some((item) => item.kind === "identity_back" && item.review_state !== "rejected");
  function toggle(value: string, list: string[], setList: (items: string[]) => void) {
    setList(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setBusy(true);
    try {
      const saved = await import("./api").then((api) => api.submitHelperApplication({
        fullName: fullName.trim(), phone: phone.trim(), whatsapp: whatsapp.trim(), services, areas,
        available, verificationConsent: true, consentVersion: "nh-helper-verification-v1",
      }));
      let uploaded = 0;
      if (frontFile) { await uploadHelperEvidence(saved.id, "identity_front", frontFile); uploaded++; setFrontFile(null); }
      if (backFile) { await uploadHelperEvidence(saved.id, "identity_back", backFile); uploaded++; setBackFile(null); }
      setUploadMessage(uploaded ? "Application saved and " + uploaded + " private document upload(s) completed." : "Application saved. Add the required identity images below.");
      notify("Your helper application has been saved.");
      refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Your application could not be saved."); }
    finally { setBusy(false); }
  }
  async function uploadOnly(kind: "identity_front" | "identity_back", file: File | null) {
    if (!application || !file) return;
    setBusy(true); setError("");
    try { await uploadHelperEvidence(application.id, kind, file); setUploadMessage("Document uploaded privately and sent for security checks."); if (kind === "identity_front") setFrontFile(null); else setBackFile(null); refresh(); }
    catch (err) { setError(err instanceof Error ? err.message : "The document could not be uploaded."); }
    finally { setBusy(false); }
  }
  return <div className="content-grid application-layout">
    <Panel title="Helper application" subtitle="Complete your details and select the services you can provide.">
      {application && <div className="application-status"><span>Application status</span><Badge value={application.status} /><p>{application.status === "approved" ? "Your application has been approved. Job access still depends on identity and phone checks." : application.status === "rejected" ? "Your application needs attention. Contact support for the next step." : "Your application is waiting for the review process. Uploads do not mean automatic approval."}</p></div>}
      {error && <ErrorText>{error}</ErrorText>}{uploadMessage && <SuccessText>{uploadMessage}</SuccessText>}
      <form className="form-stack" onSubmit={submit}>
        <Input label="Full name" value={fullName} onChange={setFullName} required />
        <Input label="Phone number (+234)" value={phone} onChange={setPhone} required placeholder="+234…" />
        <Input label="WhatsApp number (+234)" value={whatsapp} onChange={setWhatsapp} required placeholder="+234…" />
        <div className="field"><span>Services you can provide</span><div className="check-grid">{catalog?.services.map((item) => <label className="check-option" key={item.id}><input type="checkbox" checked={services.includes(item.id)} onChange={() => toggle(item.id, services, setServices)} />{item.name}</label>)}</div></div>
        <div className="field"><span>Neighbourhoods you cover</span><div className="check-grid">{catalog?.areas.map((item) => <label className="check-option" key={item.id}><input type="checkbox" checked={areas.includes(item.id)} onChange={() => toggle(item.name, areas, setAreas)} />{item.name}</label>)}</div></div>
        <label className="preference"><span>Available for local work when approved</span><input type="checkbox" checked={available} onChange={(event) => setAvailable(event.target.checked)} /></label>
        <label className="consent-check"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} required /><span>I consent to the private collection and human review of the required identity documents for helper verification.</span></label>
        <p className="form-hint">Do not type your NIN into this form. Upload the front of your NIN card/slip and the back when requested. An extra supporting document is optional. No selfie is required.</p>
        <Button type="submit" disabled={busy || !consent || !services.length || !areas.length}>{busy ? "Saving application…" : application ? "Update application details" : "Submit helper application"}</Button>
      </form>
    </Panel>
    <Panel title="Private identity documents" subtitle="JPG, PNG or WebP only. Maximum 8 MB per image.">
      {!application ? <Empty title="Submit your details first" body="Once your application is saved, you can upload the identity images through a private, time-limited upload." /> : <>
        <div className="evidence-row"><div><b>Identity card — front</b><small>{frontReady ? "A document has been uploaded." : "Required for reviewer checks."}</small></div>{evidence.filter((item) => item.kind === "identity_front").map((item) => <Badge key={item.id} value={item.review_state} />)}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setFrontFile(event.target.files?.[0] || null)} />{frontFile && <Button disabled={busy} onClick={() => void uploadOnly("identity_front", frontFile)}>Upload front</Button>}</div>
        <div className="evidence-row"><div><b>Identity card — back</b><small>{backReady ? "A document has been uploaded." : "Required for review."}</small></div>{evidence.filter((item) => item.kind === "identity_back").map((item) => <Badge key={item.id} value={item.review_state} />)}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setBackFile(event.target.files?.[0] || null)} />{backFile && <Button disabled={busy} onClick={() => void uploadOnly("identity_back", backFile)}>Upload back</Button>}</div>
        <div className="security-note"><span>⌑</span><p>Files are uploaded using a signed private URL. They are not publicly accessible and can only be reviewed by authorised staff after the required security checks.</p></div>
      </>}
    </Panel>
  </div>;
}

function HelperOverview({ profile, application, work, onTab, onToggleAvailability }: {
  profile: AuthProfile; application: HelperApplication | null; work: HelperWork | null; onTab: (tab: Tab) => void; onToggleAvailability: () => void;
}) {
  const approved = application?.status === "approved";
  return <>
    <div className="welcome-row"><div><span className="eyebrow">HELPER WORKSPACE</span><h1>Hello, {profile.name.split(" ")[0]}.</h1><p>Manage your application, working hours and local jobs.</p></div>{approved && <Button tone={work?.availability_state === "online" ? "secondary" : "primary"} onClick={onToggleAvailability}>{work?.availability_state === "online" ? "Go offline" : "Go online"}</Button>}</div>
    {!approved && <div className="application-banner"><div><span className="eyebrow">VERIFICATION</span><h3>{application ? "Your application is " + statusLabel(application.status).toLowerCase() : "Complete your helper application"}</h3><p>{application ? "Job access becomes available only after the required identity and phone checks are accepted." : "Submit your service areas and private identity evidence to begin the review."}</p></div><Button onClick={() => onTab("application")}>{application ? "View application" : "Start application"} →</Button></div>}
    <div className="metric-grid"><div className="metric-card"><span>Available offers</span><strong>{approved ? work?.offers.length ?? "—" : "—"}</strong><small>Requests matched to your services</small></div><div className="metric-card"><span>Active jobs</span><strong>{approved ? work?.jobs.length ?? "—" : "—"}</strong><small>Assigned work that is not complete</small></div><div className="metric-card"><span>Availability</span><strong className="metric-word">{approved ? statusLabel(work?.availability_state || "offline") : "Pending"}</strong><small>Based on your approved helper status</small></div></div>
    <div className="content-grid"><Panel title="Your next steps"><div className="quick-actions"><button onClick={() => onTab("application")}><span>✓</span><div><b>Helper application</b><small>Details, documents and review status</small></div><i>→</i></button><button onClick={() => onTab("schedule")}><span>◷</span><div><b>Working hours</b><small>Set your weekly availability</small></div><i>→</i></button><button onClick={() => onTab("jobs")}><span>⌂</span><div><b>Job offers</b><small>See eligible local requests</small></div><i>→</i></button></div></Panel><Panel title="Recent jobs" subtitle="Only your assigned work is shown here.">{!approved ? <Empty title="Job access is not active" body="The server will unlock job actions after verification is complete." /> : !work?.jobs.length ? <Empty title="No active jobs" body="Stay available during your selected working hours to receive suitable offers." /> : <div className="simple-list">{work.jobs.slice(0,3).map((job) => <article className="simple-row" key={job.request_id}><div><b>{job.task_title}</b><p>{job.service_name} · {job.area}</p></div><Badge value={job.status} /></article>)}</div>}</Panel></div>
  </>;
}

function JobsPage({ work, refresh, notify, activeTrack, onStartTrack, onStopTrack }: {
  work: HelperWork | null; refresh: () => void; notify: (message: string, error?: boolean) => void;
  activeTrack: string; onStartTrack: (requestId: string) => void; onStopTrack: () => void;
}) {
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  async function respond(offerId: string, accept: boolean) {
    setBusy(offerId);
    try { await respondToOffer(offerId, accept); notify(accept ? "Your response has been sent." : "Offer declined."); refresh(); }
    catch (err) { notify(err instanceof Error ? err.message : "Offer response failed.", true); }
    finally { setBusy(""); }
  }
  async function counter(offerId: string) {
    const naira = Number(amounts[offerId]);
    if (!Number.isFinite(naira) || naira <= 0) { notify("Enter a valid amount in naira.", true); return; }
    setBusy(offerId);
    try { await sendCounterOffer(offerId, Math.round(naira * 100), messages[offerId] || ""); notify("Your price proposal has been sent."); refresh(); }
    catch (err) { notify(err instanceof Error ? err.message : "Price proposal failed.", true); }
    finally { setBusy(""); }
  }
  async function progress(requestId: string, next: "on_the_way" | "in_progress" | "awaiting_confirmation") {
    setBusy(requestId);
    try { await updateHelperJobStatus(requestId, next); notify("Job status updated."); refresh(); }
    catch (err) { notify(err instanceof Error ? err.message : "Job status could not be updated.", true); }
    finally { setBusy(""); }
  }
  async function finish(requestId: string) {
    setBusy(requestId);
    try { await confirmJobCompletion(requestId, codes[requestId] || ""); notify("Completion confirmation was sent to the server."); setCodes((current) => ({ ...current, [requestId]: "" })); refresh(); }
    catch (err) { notify(err instanceof Error ? err.message : "Completion code could not be verified.", true); }
    finally { setBusy(""); }
  }
  return <div className="jobs-stack">
    <Panel title="New offers" subtitle="Only requests that match your verified profile and current availability are shown.">
      {!work?.offers.length ? <Empty title="No new offers" body="When a suitable request is matched to you, it will appear here with an expiry time." /> : <div className="offer-grid">{work.offers.map((offer) => <article className="offer-card" key={offer.offer_id}><div className="offer-top"><Badge value="New offer" /><small>Expires {dateLabel(offer.expires_at)}</small></div><h3>{offer.task_title}</h3><p>{offer.service_name} · {offer.area}</p><p className="offer-description">{offer.description}</p>{offer.current_offer_minor != null && <div className="offer-price">Current proposal <strong>{money(offer.current_offer_minor)}</strong><small>From {offer.current_offer_by || "the other party"}</small></div>}<div className="offer-actions"><Button onClick={() => void respond(offer.offer_id, true)} disabled={busy === offer.offer_id}>Accept offer</Button><Button tone="secondary" onClick={() => void respond(offer.offer_id, false)} disabled={busy === offer.offer_id}>Decline</Button></div><div className="counter-form"><Input label="Counter price (₦)" value={amounts[offer.offer_id] || ""} onChange={(value) => setAmounts((current) => ({ ...current, [offer.offer_id]: value }))} type="number" min="1" step="1" /><Input label="Message (optional)" value={messages[offer.offer_id] || ""} onChange={(value) => setMessages((current) => ({ ...current, [offer.offer_id]: value }))} /><Button tone="secondary" onClick={() => void counter(offer.offer_id)} disabled={busy === offer.offer_id}>Send counter-offer</Button></div></article>)}</div>}
    </Panel>
    <Panel title="Assigned jobs" subtitle="Update progress as the task moves forward.">
      {!work?.jobs.length ? <Empty title="No active jobs" body="Accepted jobs and active assignments will appear here." /> : <div className="simple-list">{work.jobs.map((job) => <article className="job-card" key={job.request_id}><div className="job-heading"><div><span className="eyebrow">{job.service_name}</span><h3>{job.task_title}</h3><p>{job.area} · {job.address_snapshot?.address || "Address available in job details"}</p></div><Badge value={job.status} /></div><div className="job-meta"><span>Customer: {job.customer_name || "Assigned customer"}</span>{job.customer_phone && <a href={"tel:" + job.customer_phone}>Call customer ↗</a>}</div><div className="job-actions">{job.status === "assigned" && <Button onClick={() => void progress(job.request_id, "on_the_way")} disabled={busy === job.request_id}>Mark on the way</Button>}{job.status === "on_the_way" && <Button onClick={() => void progress(job.request_id, "in_progress")} disabled={busy === job.request_id}>Start work</Button>}{job.status === "in_progress" && <Button onClick={() => void progress(job.request_id, "awaiting_confirmation")} disabled={busy === job.request_id}>Mark ready for confirmation</Button>}{job.status === "awaiting_confirmation" && <div className="code-entry"><Input label="Customer's 6-digit completion code" value={codes[job.request_id] || ""} onChange={(value) => setCodes((current) => ({ ...current, [job.request_id]: value.replace(/\D/g,"").slice(0,6) }))} placeholder="Enter code provided by customer" /><Button onClick={() => void finish(job.request_id)} disabled={busy === job.request_id || (codes[job.request_id] || "").length !== 6}>Confirm completion</Button></div>}{activeTrack === job.request_id ? <Button tone="danger" onClick={onStopTrack}>Stop live location sharing</Button> : ["assigned","on_the_way","in_progress"].includes(job.status) ? <Button tone="secondary" onClick={() => onStartTrack(job.request_id)}>Share live location</Button> : null}<a className="map-link" href={"https://www.openstreetmap.org/search?query=" + encodeURIComponent((job.address_snapshot?.address || job.area) + ", Nigeria")} target="_blank" rel="noreferrer">Open directions ↗</a></div></article>)}</div>}
    </Panel>
  </div>;
}

function SchedulePage({ schedule, refresh, notify }: { schedule: HelperSchedule | null; refresh: () => void; notify: (message: string, error?: boolean) => void }) {
  const [days, setDays] = useState<number[]>(schedule?.days || [1,2,3,4,5]);
  const [start, setStart] = useState(schedule?.startTime || "08:00");
  const [end, setEnd] = useState(schedule?.endTime || "17:00");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (schedule) { setDays(schedule.days); setStart(schedule.startTime); setEnd(schedule.endTime); } }, [schedule]);
  const dayNames = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!days.length || start >= end) { notify("Choose at least one day and make sure the end time is after the start time.", true); return; }
    setBusy(true);
    try { await saveHelperSchedule({ days, startTime: start, endTime: end, timezone: "Africa/Lagos" }); notify("Your working hours have been saved."); refresh(); }
    catch (err) { notify(err instanceof Error ? err.message : "Schedule could not be saved.", true); }
    finally { setBusy(false); }
  }
  return <Panel title="Working hours" subtitle="Matching uses your selected days and time range in Africa/Lagos.">
    <form className="form-stack" onSubmit={save}><div className="field"><span>Working days</span><div className="day-grid">{dayNames.map((day,index) => <button className={days.includes(index) ? "day-pill active" : "day-pill"} key={day} type="button" onClick={() => setDays((current) => current.includes(index) ? current.filter((value) => value !== index) : [...current,index].sort())}>{day.slice(0,3)}</button>)}</div></div><div className="form-grid"><Input label="Start time" type="time" value={start} onChange={setStart} required /><Input label="End time" type="time" value={end} onChange={setEnd} required /></div><div className="form-note"><span>◷</span><p>Keep your working hours accurate. The server checks your saved schedule when deciding whether to send a new offer.</p></div><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save working hours"}</Button></form>
  </Panel>;
}

function NotificationsPage({ notices, refresh, notify }: { notices: Notice[]; refresh: () => void; notify: (message: string, error?: boolean) => void }) {
  async function markOne(id: string) {
    try { await markNotificationRead(id); refresh(); }
    catch (err) { notify(err instanceof Error ? err.message : "Could not update notification.", true); }
  }
  async function markAll() {
    try { await markAllNotificationsRead(); notify("Notifications marked as read."); refresh(); }
    catch (err) { notify(err instanceof Error ? err.message : "Could not update notifications.", true); }
  }
  return <Panel title="Notifications" subtitle="Updates linked to your requests, routines and helper activity." action={<Button tone="secondary" onClick={() => void markAll()}>Mark all as read</Button>}>
    {!notices.length ? <Empty title="You're all caught up" body="New request and account updates will appear here." /> : <div className="simple-list">{notices.map((item) => <article className={item.read_at ? "notification-item read" : "notification-item"} key={item.id}><span className="notification-dot"></span><div><b>{statusLabel(item.kind)}</b><p>{String(item.payload_reference?.message || item.payload_reference?.title || item.payload_reference?.eventType || "There is an update on your account.")}</p><small>{dateLabel(item.created_at)}</small></div>{!item.read_at && <Button tone="secondary" onClick={() => void markOne(item.id)}>Mark read</Button>}</article>)}</div>}
  </Panel>;
}

export default function App() {
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [signupType, setSignupType] = useState<AccountType>("customer");
  const [tab, setTab] = useState<Tab>("overview");
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [workflows, setWorkflows] = useState<CustomerWorkflows | null>(null);
  const [application, setApplication] = useState<HelperApplication | null>(null);
  const [evidence, setEvidence] = useState<HelperEvidence[]>([]);
  const [helperWork, setHelperWork] = useState<HelperWork | null>(null);
  const [helperSchedule, setHelperSchedule] = useState<HelperSchedule | null>(null);
  const [helperSupport, setHelperSupport] = useState<SupportData | null>(null);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [notifications, setNotifications] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(false);
  const [helperError, setHelperError] = useState("");
  const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null);
  const [refreshIndex, setRefreshIndex] = useState(0);
  const [activeTrack, setActiveTrack] = useState("");
  const [trackingConsent, setTrackingConsent] = useState(false);
  const watchRef = useRef<number | null>(null);
  const lastUpdateRef = useRef(0);
  const accountType = profile?.accountType || "customer";

  const notify = useCallback((message: string, error = false) => {
    setToast({ message, error });
    window.setTimeout(() => setToast((current) => current?.message === message ? null : current), 5500);
  }, []);

  useEffect(() => {
    void getCatalog().then(setCatalog).catch((err) => notify(err instanceof Error ? err.message : "The service catalogue could not load.", true));
    void getProfile().then(setProfile).catch(() => setProfile(null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        setProfile(readUserProfile(session.user));
        if (window.location.pathname === "/auth/callback") window.history.replaceState({}, document.title, "/");
        setAuthOpen(false);
      } else {
        setProfile(null); setRequests([]); setWorkflows(null); setApplication(null); setEvidence([]);
        setHelperWork(null); setHelperSchedule(null); setChats([]); setNotifications([]);
      }
    });
    return () => { data.subscription.unsubscribe(); };
  }, [notify]);

  const refreshData = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    if (profile.accountType === "customer") {
      const results = await Promise.allSettled([getRequests(), getCustomerWorkflows(), getChats(), getNotifications()]);
      if (results[0].status === "fulfilled") setRequests(results[0].value); else notify(results[0].reason?.message || "Requests could not be loaded.", true);
      if (results[1].status === "fulfilled") setWorkflows(results[1].value); else notify(results[1].reason?.message || "Your account details could not be loaded.", true);
      if (results[2].status === "fulfilled") setChats(results[2].value); else setChats([]);
      if (results[3].status === "fulfilled") setNotifications(results[3].value); else setNotifications([]);
    } else {
      const results = await Promise.allSettled([getHelperApplication(), getHelperEvidence(), getHelperWork(), getHelperSchedule(), getHelperSupport(), getChats(), getNotifications()]);
      if (results[0].status === "fulfilled") setApplication(results[0].value); else setApplication(null);
      if (results[1].status === "fulfilled") setEvidence(results[1].value); else setEvidence([]);
      if (results[2].status === "fulfilled") { setHelperWork(results[2].value); setHelperError(""); }
      else { setHelperWork(null); setHelperError(results[2].reason?.message || "Helper job access is not active yet."); }
      if (results[3].status === "fulfilled") setHelperSchedule(results[3].value); else setHelperSchedule(null);
      if (results[4].status === "fulfilled") setHelperSupport(results[4].value); else setHelperSupport(null);
      if (results[5].status === "fulfilled") setChats(results[5].value); else setChats([]);
      if (results[6].status === "fulfilled") setNotifications(results[6].value); else setNotifications([]);
    }
    setLoading(false);
  }, [profile, notify]);

  useEffect(() => { if (profile) void refreshData(); }, [profile?.id, refreshIndex, refreshData]);

  useEffect(() => {
    return () => {
      if (watchRef.current != null && navigator.geolocation) navigator.geolocation.clearWatch(watchRef.current);
    };
  }, []);

  function onAuthenticated(next: AuthProfile) {
    setProfile(next); setAuthOpen(false); setTab("overview"); notify("You're signed in.");
  }
  function openSignup(type: AccountType) { setSignupType(type); setAuthOpen(true); }
  function goTo(next: Tab) { setTab(next); }
  function refresh() { setRefreshIndex((index) => index + 1); }
  async function toggleAvailability() {
    if (!helperWork) return;
    try {
      if (helperWork.availability_state === "online") {
        await setHelperAvailability(false); notify("You are now offline."); refresh();
      } else {
        const point = await getPosition();
        await setHelperAvailability(true, { latitude: point.latitude, longitude: point.longitude });
        notify("You are online and eligible for matching during your saved work hours."); refresh();
      }
    } catch (err) { notify(err instanceof Error ? err.message : "Availability could not be changed.", true); }
  }
  async function startTrack(requestId: string) {
    if (!trackingConsent) { notify("Please confirm that you consent to sharing your live location for this active job.", true); return; }
    try {
      const initial = await getPosition();
      await startLocationSharing(requestId, initial.latitude, initial.longitude, initial.accuracy);
      setActiveTrack(requestId); lastUpdateRef.current = Date.now();
      if (navigator.geolocation) {
        watchRef.current = navigator.geolocation.watchPosition((position) => {
          const now = Date.now();
          if (now - lastUpdateRef.current < 12000) return;
          lastUpdateRef.current = now;
          void updateSharedLocation(requestId, position.coords.latitude, position.coords.longitude, position.coords.accuracy || null)
            .catch((err) => notify(err instanceof Error ? err.message : "Location update failed.", true));
        }, (err) => notify(err.code === 1 ? "Location permission was removed. Stop sharing and allow access again if needed." : "Live location update failed.", true), { enableHighAccuracy: true, maximumAge: 8000 });
      }
      notify("Live location sharing has started for this job.");
    } catch (err) { notify(err instanceof Error ? err.message : "Location sharing could not start.", true); }
  }
  async function stopTrack() {
    const requestId = activeTrack;
    if (watchRef.current != null && navigator.geolocation) navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = null; setActiveTrack("");
    if (requestId) {
      try { await stopLocationSharing(requestId); notify("Live location sharing has stopped."); }
      catch (err) { notify(err instanceof Error ? err.message : "The stop request could not be sent.", true); }
    }
  }

  if (!profile && authOpen) return <AuthScreen initialAccountType={signupType} onAuthenticated={onAuthenticated} onBack={() => setAuthOpen(false)} />;
  if (!profile) return <PublicHome catalog={catalog} onSignIn={() => setAuthOpen(true)} onSignUp={openSignup} />;

  const customerTabs: Array<{ id: Tab; label: string; icon: string }> = [
    { id: "overview", label: "Overview", icon: "⌂" }, { id: "new-request", label: "New request", icon: "＋" },
    { id: "requests", label: "My requests", icon: "▤" }, { id: "messages", label: "Messages", icon: "✉" },
    { id: "routines", label: "Routines", icon: "◷" }, { id: "support", label: "Support", icon: "♡" },
    { id: "notifications", label: "Notifications", icon: "♢" }, { id: "account", label: "Account", icon: "◉" },
  ];
  const helperTabs: Array<{ id: Tab; label: string; icon: string }> = [
    { id: "overview", label: "Overview", icon: "⌂" }, { id: "application", label: "Application", icon: "▣" },
    { id: "jobs", label: "Offers & jobs", icon: "▤" }, { id: "schedule", label: "Working hours", icon: "◷" },
    { id: "messages", label: "Messages", icon: "✉" }, { id: "support", label: "Support", icon: "♡" },
    { id: "notifications", label: "Notifications", icon: "♢" },
  ];
  const tabs = accountType === "customer" ? customerTabs : helperTabs;
  const activeTab = tabs.some((item) => item.id === tab) ? tab : "overview";
  const pageTitle = tabs.find((item) => item.id === activeTab)?.label || "Overview";

  return <div className="app-shell">
    <aside className="app-sidebar">
      <button className="brand sidebar-brand" onClick={() => setTab("overview")}><span className="brand-mark">N</span><span>Neighbourhood<span className="brand-soft"> Help</span></span></button>
      <div className="sidebar-profile"><span className="avatar avatar-large">{profile.name.slice(0,1).toUpperCase()}</span><div><b>{profile.name}</b><small>{accountType === "customer" ? "Customer account" : "Helper account"}</small></div></div>
      <div className="sidebar-label">WORKSPACE</div>
      <nav className="side-nav">{tabs.map((item) => <button key={item.id} className={activeTab === item.id ? "side-nav-item active" : "side-nav-item"} onClick={() => goTo(item.id)}><span>{item.icon}</span>{item.label}{item.id === "messages" && chats.length > 0 && <i>{chats.length}</i>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="sidebar-help"><b>Need a hand?</b><small>Our support team can help.</small><button onClick={() => goTo("support")}>Contact support →</button></div><button className="signout-button" onClick={() => void signOut().catch((err) => notify(err.message, true))}>↗ Sign out</button></div>
    </aside>
    <main className="app-main">
      <header className="app-topbar"><div><span className="mobile-brand">Neighbourhood Help</span><span className="breadcrumb">Workspace / {pageTitle}</span></div><div className="topbar-actions"><button className="icon-button" aria-label="Refresh data" onClick={refresh}>↻</button><button className="notification-button" onClick={() => goTo("notifications")}>♢<span>{notifications.filter((item) => !item.read_at).length || ""}</span></button><span className="topbar-user">{profile.name}</span></div></header>
      <div className="page-content">
        {loading && <div className="loading-line"><span></span> Syncing your workspace with Supabase…</div>}
        {activeTab === "overview" && accountType === "customer" && <CustomerOverview profile={profile} requests={requests} routinesCount={workflows?.routines.length || 0} onTab={goTo} />}
        {activeTab === "overview" && accountType === "helper" && <HelperOverview profile={profile} application={application} work={helperWork} onTab={goTo} onToggleAvailability={() => void toggleAvailability()} />}
        {activeTab === "new-request" && accountType === "customer" && <CustomerRequestForm catalog={catalog} onCreated={() => { refresh(); setTab("requests"); }} notify={notify} />}
        {activeTab === "requests" && accountType === "customer" && <RequestsPage requests={requests} workflows={workflows} refresh={refresh} notify={notify} onOpenMessages={() => goTo("messages")} />}
        {activeTab === "messages" && <MessagesPage chats={chats} profileId={profile.id} refresh={refresh} notify={notify} />}
        {activeTab === "routines" && accountType === "customer" && <RoutinesPage catalog={catalog} workflows={workflows} refresh={refresh} notify={notify} />}
        {activeTab === "support" && <SupportPage accountType={accountType} workflows={workflows} helperSupport={helperSupport} requests={requests} refresh={refresh} notify={notify} />}
        {activeTab === "account" && accountType === "customer" && <AccountPage profile={profile} workflows={workflows} refresh={refresh} notify={notify} />}
        {activeTab === "application" && accountType === "helper" && <ApplicationPage profile={profile} catalog={catalog} application={application} evidence={evidence} refresh={refresh} notify={notify} />}
        {activeTab === "jobs" && accountType === "helper" && <><div className="job-page-top"><div><span className="eyebrow">HELPER WORKSPACE</span><h1>Offers and jobs</h1><p>Only verified helpers can access matched customer work.</p></div><div className="availability-control"><Badge value={helperWork?.availability_state || "offline"} /><Button onClick={() => void toggleAvailability()}>{helperWork?.availability_state === "online" ? "Go offline" : "Go online"}</Button></div></div>{helperError && !application?.status.includes("approved") && <div className="notice notice-warm">{helperError} Complete the application and verification steps first.</div>}<label className="tracking-consent"><input type="checkbox" checked={trackingConsent} onChange={(event) => setTrackingConsent(event.target.checked)} /><span>I consent to foreground live location sharing for an active assigned job. I can stop sharing at any time.</span></label><JobsPage work={helperWork} refresh={refresh} notify={notify} activeTrack={activeTrack} onStartTrack={(id) => void startTrack(id)} onStopTrack={() => void stopTrack()} /></>}
        {activeTab === "schedule" && accountType === "helper" && <>{helperError && <div className="notice notice-warm">{helperError}</div>}<SchedulePage schedule={helperSchedule} refresh={refresh} notify={notify} /></>}
        {activeTab === "notifications" && <NotificationsPage notices={notifications} refresh={refresh} notify={notify} />}
      </div>
      <footer className="app-footer"><span>Neighbourhood Help</span><span>Local service. Clear progress. Your community.</span></footer>
    </main>
    {toast && <div className={toast.error ? "toast toast-error" : "toast"} role="status">{toast.message}<button onClick={() => setToast(null)}>×</button></div>}
    {activeTrack && <div className="tracking-pill"><span></span> Sharing live location for an active job <button onClick={() => void stopTrack()}>Stop</button></div>}
    <nav className="mobile-nav">{tabs.slice(0,5).map((item) => <button key={item.id} className={activeTab === item.id ? "mobile-nav-item active" : "mobile-nav-item"} onClick={() => goTo(item.id)}><span>{item.icon}</span><small>{item.label}</small></button>)}</nav>
  </div>;
}
