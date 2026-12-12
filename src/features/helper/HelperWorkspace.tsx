import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, BadgeCheck, Bell, BriefcaseBusiness, CalendarDays, Check, CheckCircle2, CircleAlert, Clock3, FileCheck2, Headphones, Home, LogOut, LocateFixed, MapPin, Navigation, Phone, Plus, ShieldCheck, Star, Wallet } from "lucide-react";
import type { ChangeEvent } from "react";
import type { GeoPoint, Helper, RequestStatus, ServiceRequest, TrackingSource } from "../../app/types";
import { SERVICES } from "../../data/demoData";
import { helperCanReceiveRequest } from "../../lib/helperMatching";
import { advanceTripPreview } from "../../lib/tripTracking";
import "./helper.css";

type HelperTab = "home" | "requests" | "jobs" | "earnings" | "profile";
type HelperView = "welcome" | "sign-in" | "apply" | "review" | "workspace";

interface HelperWorkspaceProps {
  requests: ServiceRequest[];
  helpers: Helper[];
  customerName: string;
  onExit: () => void;
  onAcceptRequest: (requestId: string, helperId: string) => void;
  onUpdateRequest: (requestId: string, status: RequestStatus) => void;
  onUpdateHelperLocation: (requestId: string, point: GeoPoint, source: TrackingSource, progress?: number) => void;
}

const nextAction: Partial<Record<RequestStatus, { label: string; status: RequestStatus }>> = {
  assigned: { label: "Start heading out", status: "on_the_way" },
  on_the_way: { label: "I've arrived — start task", status: "in_progress" },
  in_progress: { label: "Mark work complete", status: "awaiting_confirmation" },
};

export function HelperWorkspace({ requests, helpers, customerName, onExit, onAcceptRequest, onUpdateRequest, onUpdateHelperLocation }: HelperWorkspaceProps) {
  const approvedHelpers = helpers.filter((item) => item.verification === "approved" && item.photoChecked);
  const [view, setView] = useState<HelperView>("welcome");
  const [tab, setTab] = useState<HelperTab>("home");
  const [helperId, setHelperId] = useState(approvedHelpers[0]?.id ?? helpers[0]?.id ?? "");
  const [online, setOnline] = useState(true);
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [declinedIds, setDeclinedIds] = useState<string[]>([]);
  const [toast, setToast] = useState("");
  const [applyStep, setApplyStep] = useState(1);
  const [applyName, setApplyName] = useState("");
  const [applyPhone, setApplyPhone] = useState("");
  const [applyEmail, setApplyEmail] = useState("");
  const [applyArea, setApplyArea] = useState("Yaba");
  const [applyServices, setApplyServices] = useState<string[]>([]);
  const [documentNames, setDocumentNames] = useState<string[]>([]);

  const helper = helpers.find((item) => item.id === helperId) ?? approvedHelpers[0] ?? helpers[0];
  const offers = useMemo(() => requests.filter((request) =>
    request.status === "matching" && !declinedIds.includes(request.id) && online && helper && helperCanReceiveRequest(helper, request),
  ), [requests, declinedIds, online, helper]);
  const jobs = requests.filter((request) => request.helperId === helper?.id && !["completed", "cancelled"].includes(request.status));
  const completed = requests.filter((request) => request.helperId === helper?.id && request.status === "completed");
  const selected = requests.find((request) => request.id === selectedRequestId) ?? null;
  const verified = Boolean(helper && helper.verification === "approved" && helper.photoChecked);

  // When the helper starts travelling, share device GPS while this helper job is open.
  useEffect(() => {
    if (!selected || !["on_the_way", "in_progress"].includes(selected.status)) return;
    if (selected.trackingSource === "simulation") return;
    if (!navigator.geolocation) {
      setToast("This browser cannot share GPS here. Use the demo movement button to preview the trip.");
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (position) => onUpdateHelperLocation(selected.id, {
        latitude: Number(position.coords.latitude.toFixed(6)),
        longitude: Number(position.coords.longitude.toFixed(6)),
        accuracy: position.coords.accuracy,
        heading: position.coords.heading,
        updatedAt: new Date().toISOString(),
      }, "device"),
      (error) => setToast(error.code === error.PERMISSION_DENIED
        ? "Location sharing is off. Enable location access or use the demo movement control."
        : "GPS is temporarily unavailable. You can still preview the route."),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [selected?.id, selected?.status, selected?.trackingSource, onUpdateHelperLocation]);

  const flash = (message: string) => { setToast(message); window.setTimeout(() => setToast(""), 3200); };
  const enterWorkspace = () => { setView("workspace"); setTab("home"); setSelectedRequestId(null); };
  const decline = (requestId: string) => { setDeclinedIds((current) => [...current, requestId]); setSelectedRequestId(null); flash("Request declined. It stays available to other eligible helpers."); };
  const accept = (requestId: string) => {
    if (!helper || !verified || !online) return;
    onAcceptRequest(requestId, helper.id);
    setSelectedRequestId(null);
    setTab("jobs");
    flash("You accepted the request in this local demo. The customer side has been updated.");
  };
  const updateJob = (request: ServiceRequest) => {
    const action = nextAction[request.status];
    if (!action) return;
    onUpdateRequest(request.id, action.status);
    flash(action.status === "awaiting_confirmation" ? "Marked as finished. Waiting for the customer to confirm." : "Job progress updated for the customer.");
  };

  const shareCurrentLocation = (request: ServiceRequest) => {
    if (!navigator.geolocation) {
      flash("Location is not available in this browser. Use the demo movement preview instead.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        onUpdateHelperLocation(request.id, {
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
          accuracy: position.coords.accuracy,
          heading: position.coords.heading,
          updatedAt: new Date().toISOString(),
        }, "device");
        flash("Your current device position has been shared with the customer in this demo.");
      },
      () => flash("Location permission is off. Enable it in your browser or use the demo movement preview."),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
    );
  };

  const simulateTripStep = (request: ServiceRequest) => {
    const destination = request.locationCoordinates;
    if (!destination) {
      flash("This request has no saved map pin. Use a request created with device location to preview movement.");
      return;
    }
    const next = advanceTripPreview(destination, request.helperLocation, request.trackingProgress ?? 0);
    onUpdateHelperLocation(request.id, next.point, "simulation", next.progress);
    flash(next.progress >= 100 ? "Demo route reached the customer location." : `Demo trip moved to ${next.progress}% of the preview route.`);
  };
  const handleDocuments = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    setDocumentNames((current) => [...current, ...files.map((file) => file.name)]);
  };
  if (view === "welcome" || view === "sign-in") {
    return (
      <div className="helper-auth-world">
        <div className="helper-auth-device">
          <div className="helper-auth-top"><span className="helper-logo"><span><BriefcaseBusiness size={19} /></span> neighbourhood<span>.</span></span><span className="helper-local-label">LOCAL PREVIEW</span></div>
          <div className="helper-auth-content">
            <button className="helper-back-link" onClick={view === "sign-in" ? () => setView("welcome") : onExit}><ArrowLeft size={17} /> {view === "sign-in" ? "Back" : "Customer app"}</button>
            <div className="helper-auth-art"><span className="helper-art-orbit"/><span className="helper-art-icon"><BriefcaseBusiness size={31}/></span><span className="helper-art-spark">✦</span></div>
            {view === "welcome" ? <>
              <p className="helper-eyebrow">THE HELPER APP</p><h1>Good work starts <em>close to home.</em></h1>
              <p className="helper-lead">Receive service requests in the neighbourhoods you cover. Choose the work you can take on and keep every job organised.</p>
              <div className="helper-auth-actions">
                <button className="helper-primary" onClick={() => setView("sign-in")}>Sign in as a helper <ArrowRight size={18}/></button>
                <button className="helper-secondary" onClick={() => { setApplyStep(1); setView("apply"); }}>Apply to become a helper</button>
              </div>
              <div className="helper-demo-choice"><label htmlFor="helper-demo-profile">Explore with an approved sample profile</label><select id="helper-demo-profile" value={helperId} onChange={(event) => setHelperId(event.target.value)}>{approvedHelpers.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.specialty}</option>)}</select><button onClick={enterWorkspace}>Open helper demo <ArrowRight size={16}/></button></div>
            </> : <>
              <p className="helper-eyebrow">HELPER SIGN IN</p><h1>Welcome <em>back.</em></h1><p className="helper-lead">This sign-in screen is a local preview. Select a sample helper profile to explore the workspace.</p>
              <label className="helper-field-label" htmlFor="helper-signin-profile">Helper profile</label><select className="helper-select" id="helper-signin-profile" value={helperId} onChange={(event) => setHelperId(event.target.value)}>{approvedHelpers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
              <label className="helper-field-label" htmlFor="helper-signin-email">Email address</label><input className="helper-input" id="helper-signin-email" type="email" placeholder="you@example.com" />
              <label className="helper-field-label" htmlFor="helper-signin-password">Password</label><input className="helper-input" id="helper-signin-password" type="password" placeholder="Enter password" />
              <button className="helper-primary helper-full" onClick={enterWorkspace}>Continue to helper app <ArrowRight size={18}/></button>
              <p className="helper-form-note">No account or password is checked or stored in this preview.</p>
            </>}
          </div>
          <div className="helper-auth-footer"><ShieldCheck size={16}/> Requests are only shown to eligible, approved helpers in the demo.</div>
        </div>
      </div>
    );
  }

  if (view === "apply") {
    return (
      <div className="helper-auth-world"><div className="helper-auth-device">
        <div className="helper-auth-top"><span className="helper-logo"><span><BriefcaseBusiness size={19}/></span> neighbourhood<span>.</span></span><span className="helper-local-label">HELPER APPLICATION</span></div>
        <div className="helper-apply-content"><button className="helper-back-link" onClick={() => setView("welcome")}><ArrowLeft size={17}/> Back</button>
          <div className="helper-step-line"><span style={{ width: `${applyStep / 3 * 100}%` }}/></div><p className="helper-eyebrow">STEP {applyStep} OF 3</p>
          {applyStep === 1 ? <><h1>Tell us <em>about you.</em></h1><p className="helper-lead">Start with the details we need to prepare your helper profile.</p>
            <form onSubmit={(event) => { event.preventDefault(); setApplyStep(2); }}><label className="helper-field-label">Full name</label><input className="helper-input" value={applyName} onChange={(event) => setApplyName(event.target.value)} required placeholder="Your full name"/><label className="helper-field-label">Phone number</label><input className="helper-input" value={applyPhone} onChange={(event) => setApplyPhone(event.target.value)} required type="tel" placeholder="+234 800 000 0000"/><label className="helper-field-label">Email address</label><input className="helper-input" value={applyEmail} onChange={(event) => setApplyEmail(event.target.value)} required type="email" placeholder="you@example.com"/><button className="helper-primary helper-full" type="submit">Continue <ArrowRight size={18}/></button></form>
          </> : applyStep === 2 ? <><h1>Where do you <em>work?</em></h1><p className="helper-lead">Choose the services you can reliably provide and the neighbourhoods you cover.</p><form onSubmit={(event) => { event.preventDefault(); setApplyStep(3); }}><label className="helper-field-label">Main neighbourhood</label><select className="helper-select" value={applyArea} onChange={(event) => setApplyArea(event.target.value)}><option>Yaba</option><option>Surulere</option><option>Gbagada</option><option>Ikeja</option><option>Maryland</option><option>Lekki</option><option>Benin City</option></select><label className="helper-field-label">Services you provide</label><div className="helper-service-picks">{SERVICES.map((service) => <button type="button" key={service.id} className={applyServices.includes(service.id) ? "chosen" : ""} onClick={() => setApplyServices((current) => current.includes(service.id) ? current.filter((id) => id !== service.id) : [...current, service.id])}>{applyServices.includes(service.id) ? <Check size={15}/> : <Plus size={15}/>} {service.shortName}</button>)}</div><button className="helper-primary helper-full" type="submit" disabled={applyServices.length === 0}>Continue <ArrowRight size={18}/></button></form>
          </> : <><h1>Identity & <em>review.</em></h1><p className="helper-lead">In the live product, these items would be securely submitted for a manual review. Do not upload real identity documents into this demo.</p><div className="helper-upload-list"><label><FileCheck2 size={19}/> Profile photo / selfie<input type="file" accept="image/*" onChange={handleDocuments}/></label><label><ShieldCheck size={19}/> Identity document<input type="file" accept="image/*,.pdf" onChange={handleDocuments}/></label><label><BriefcaseBusiness size={19}/> Qualification (where required)<input type="file" accept="image/*,.pdf" onChange={handleDocuments}/></label></div>{documentNames.length > 0 && <p className="helper-form-note">Selected locally: {documentNames.join(", ")}</p>}<button className="helper-primary helper-full" onClick={() => setView("review")}>Submit demo application <ArrowRight size={18}/></button></>}
          <div className="helper-step-actions">{applyStep > 1 && <button className="helper-secondary" onClick={() => setApplyStep((step) => Math.max(1, step - 1))}>Previous step</button>}</div>
          <p className="helper-form-note">Demo only: this does not transmit details, files or an application to a server.</p>
        </div>
      </div></div>
    );
  }

  if (view === "review") {
    return <div className="helper-auth-world"><div className="helper-auth-device helper-review-device"><div className="helper-review-icon"><Clock3 size={30}/></div><p className="helper-eyebrow">APPLICATION PREVIEW</p><h1>Your profile is <em>under review.</em></h1><p className="helper-lead">The live platform will check your identity, profile photo, service capability and coverage before you can receive customer requests.</p><div className="helper-review-checks"><span><CheckCircle2 size={18}/> Contact details captured locally</span><span><Clock3 size={18}/> Identity review pending</span><span><Clock3 size={18}/> Service approval pending</span></div><p className="helper-form-note">No real application was submitted. This screen demonstrates the approval journey.</p><button className="helper-primary helper-full" onClick={() => { setView("welcome"); setApplyStep(1); }}>Back to helper welcome <ArrowRight size={18}/></button><button className="helper-secondary helper-full" onClick={onExit}>Return to customer app</button></div></div>;
  }

  const content = selected ? (
    <div className="helper-page helper-request-detail"><button className="helper-back-link" onClick={() => setSelectedRequestId(null)}><ArrowLeft size={17}/> Back to {tab === "requests" ? "requests" : "jobs"}</button>
      <p className="helper-eyebrow">{selected.id} · {selected.area}</p><h1>{selected.taskTitle}</h1><span className="helper-status-tag">{selected.status.replace(/_/g, " ")}</span>
      <section className="helper-info-card"><h3>Task details</h3><p>{selected.description || "No extra instructions were added."}</p><div><BadgeCheck size={16}/><span>Customer: {selected.helperId ? customerName : "Details shared after acceptance"}</span></div><div><MapPin size={16}/><span>{selected.status === "matching" ? `${selected.area} · exact address shown after acceptance` : selected.address}</span></div><div><CalendarDays size={16}/><span>{selected.requestedDate} · {selected.preferredWindow}</span></div><div><Phone size={16}/><span>Customer contact is protected until assignment in the live app.</span></div></section>
      {["assigned", "on_the_way", "in_progress"].includes(selected.status) && (
        <section className="helper-info-card helper-trip-card">
          <div className="helper-trip-heading"><span><Navigation size={17}/></span><div><h3>Trip to customer</h3><small>{selected.status === "assigned" ? "Start heading out when you're ready." : selected.status === "in_progress" ? "Arrival recorded. You can now focus on the task." : "Sharing your route progress with the customer."}</small></div></div>
          {(selected.helperLocation || selected.locationCoordinates) ? <div className="helper-trip-map"><iframe title="Trip map preview" loading="lazy" src={`https://www.google.com/maps?q=${selected.helperLocation ? `${selected.helperLocation.latitude},${selected.helperLocation.longitude}` : `${selected.locationCoordinates?.latitude},${selected.locationCoordinates?.longitude}`}&z=15&output=embed`} /><span className="helper-map-live-tag">{selected.trackingSource === "device" ? "DEVICE GPS" : selected.trackingSource === "simulation" ? "DEMO MOVEMENT" : "CUSTOMER PIN"}</span></div> : <div className="helper-trip-map-empty"><MapPin size={22}/><span>Waiting for a saved location pin.</span></div>}
          {selected.trackingProgress !== undefined && <div className="helper-trip-progress"><div><span>Trip preview progress</span><strong>{selected.trackingProgress}%</strong></div><i><b style={{ width: `${selected.trackingProgress}%` }}/></i></div>}
          {selected.status === "on_the_way" && <div className="helper-trip-actions"><button className="helper-secondary" onClick={() => shareCurrentLocation(selected)}><LocateFixed size={15}/> Share my current GPS</button><button className="helper-primary" onClick={() => simulateTripStep(selected)} disabled={!selected.locationCoordinates}><Navigation size={15}/> Move along demo route</button></div>}
          <a className="helper-directions-link" href={selected.helperLocation && selected.locationCoordinates ? `https://www.google.com/maps/dir/?api=1&origin=${selected.helperLocation.latitude},${selected.helperLocation.longitude}&destination=${selected.locationCoordinates.latitude},${selected.locationCoordinates.longitude}&travelmode=driving` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selected.address)}`} target="_blank" rel="noreferrer">Open directions in Google Maps <ArrowRight size={14}/></a>
          {selected.trackingSource === "simulation" && <p className="helper-form-note">Demo movement changes the marker locally. It is not the helper's real GPS position.</p>}
        </section>
      )}
      {selected.status === "matching" ? <><p className="helper-small-note">This request is being shared with eligible helpers in this neighbourhood. Accept only if you can complete it.</p><button className="helper-primary helper-full" onClick={() => accept(selected.id)}>Accept this request <CheckCircle2 size={18}/></button><button className="helper-secondary helper-full" onClick={() => decline(selected.id)}>Decline request</button></> : <><section className="helper-info-card"><h3>Job progress</h3><p>Update the customer as the task moves forward. The customer will see each update on their request timeline.</p></section>{nextAction[selected.status] ? <button className="helper-primary helper-full" onClick={() => updateJob(selected)}>{nextAction[selected.status]?.label} <ArrowRight size={18}/></button> : <div className="helper-waiting-card"><Clock3 size={19}/><span>{selected.status === "awaiting_confirmation" ? "You've marked the work complete. Waiting for the customer to confirm with their one-time code." : "This request is closed."}</span></div>}</>}
    </div>
  ) : (
    <div className="helper-page">
      {tab === "home" && <>
        <div className="helper-greeting"><div><p className="helper-eyebrow">HELPER WORKSPACE</p><h1>Hello, {helper?.name.split(" ")[0] ?? "there"}.</h1><p>Here’s what’s happening around your area.</p></div><span className={`helper-profile-avatar ${helper?.colour ?? ""}`}>{helper?.initials ?? "NH"}</span></div>
        <button className={online ? "helper-online-card is-online" : "helper-online-card"} onClick={() => setOnline((value) => !value)}><span className="helper-online-dot"/><span><strong>{online ? "You’re online" : "You’re offline"}</strong><small>{online ? "You can receive new requests in your service areas." : "You won't receive new requests until you go online."}</small></span><span className="helper-toggle"><i/></span></button>
        <div className="helper-stats"><div><span>New requests</span><strong>{offers.length}</strong><small>Available for you</small></div><div><span>Active jobs</span><strong>{jobs.length}</strong><small>Currently assigned</small></div></div>
        {!verified && <div className="helper-warning"><CircleAlert size={19}/><span><strong>Profile not approved</strong><small>Only approved helpers with completed checks can accept customer requests.</small></span></div>}
        <div className="helper-section-heading"><div><p className="helper-eyebrow">REQUESTS NEAR YOU</p><h2>New opportunities</h2></div><button onClick={() => setTab("requests")}>See all <ArrowRight size={15}/></button></div>
        {offers.slice(0, 3).map((request) => <OfferCard key={request.id} request={request} onOpen={() => { setSelectedRequestId(request.id); setTab("requests"); }}/ >)}
        {!offers.length && <div className="helper-empty"><Navigation size={25}/><strong>{online ? "No new requests yet" : "You're offline"}</strong><p>{online ? `We'll show eligible ${helper?.specialty.toLowerCase() ?? "service"} requests for ${helper?.areas.join(", ") ?? "your area"} here.` : "Go online when you're ready to receive requests."}</p></div>}
        <div className="helper-tip"><ShieldCheck size={18}/><p><strong>Keep every job on the app.</strong><span>Only accept work you can complete, and keep customers updated through each stage.</span></p></div>
      </>}
      {tab === "requests" && <><p className="helper-eyebrow">LOCAL REQUEST FEED</p><h1>Requests</h1><p className="helper-lead">New customer requests that match your approved services and areas.</p>{offers.length ? offers.map((request) => <OfferCard key={request.id} request={request} onOpen={() => setSelectedRequestId(request.id)}/> ) : <div className="helper-empty"><Navigation size={25}/><strong>No requests to show</strong><p>New requests appear here when you are online and the service and neighbourhood match your profile.</p></div>}</>}
      {tab === "jobs" && <><p className="helper-eyebrow">YOUR WORK</p><h1>My jobs</h1><p className="helper-lead">Accepted requests and their current progress.</p>{jobs.length ? jobs.map((request) => <JobCard key={request.id} request={request} onOpen={() => setSelectedRequestId(request.id)}/>) : <div className="helper-empty"><BriefcaseBusiness size={25}/><strong>No active jobs</strong><p>When you accept a request, it will appear here.</p><button onClick={() => setTab("requests")}>View new requests <ArrowRight size={15}/></button></div>}{completed.length > 0 && <div className="helper-completed-note"><CheckCircle2 size={17}/> {completed.length} completed {completed.length === 1 ? "job" : "jobs"} in this demo profile.</div>}</>}
      {tab === "earnings" && <><p className="helper-eyebrow">YOUR PERFORMANCE</p><h1>Earnings</h1><p className="helper-lead">A clear record of completed work and payouts.</p><div className="helper-earnings-hero"><span><Wallet size={22}/></span><p>Available balance</p><strong>Not connected</strong><small>Real earnings and payouts will appear after secure payments are enabled.</small></div><div className="helper-stats"><div><span>Completed jobs</span><strong>{completed.length + (helper?.completedJobs ?? 0)}</strong><small>Includes sample history</small></div><div><span>Customer rating</span><strong>{helper?.rating.toFixed(1) ?? "—"}</strong><small>Fictional demo profile</small></div></div><div className="helper-info-card"><h3>Payment activity</h3><div className="helper-payment-row"><span><CheckCircle2 size={16}/> Completed service</span><small>Sample history only</small></div><div className="helper-payment-row"><span><Clock3 size={16}/> Payout tracking</span><small>Not connected</small></div></div></>}
      {tab === "profile" && <><p className="helper-eyebrow">YOUR HELPER ACCOUNT</p><h1>Profile</h1><div className="helper-profile-card"><span className={`helper-profile-avatar ${helper?.colour ?? ""}`}>{helper?.initials ?? "NH"}</span><div><h2>{helper?.name ?? "Helper profile"}</h2><p>{helper?.specialty ?? "Service provider"}</p><span className="helper-verified-tag">{verified ? <><BadgeCheck size={14}/> Approved demo profile</> : <><Clock3 size={14}/> Review required</>}</span></div></div><div className="helper-info-card"><h3>Account status</h3><div className="helper-profile-line"><span>Identity review</span><strong>{verified ? "Passed in sample data" : "Pending"}</strong></div><div className="helper-profile-line"><span>Profile photo</span><strong>{helper?.photoChecked ? "Checked in sample data" : "Not checked"}</strong></div><div className="helper-profile-line"><span>Availability</span><strong>{online ? "Online" : "Offline"}</strong></div></div><div className="helper-info-card"><h3>Services you provide</h3><div className="helper-chip-list">{helper?.services.map((id) => <span key={id}>{SERVICES.find((service) => service.id === id)?.shortName ?? id}</span>)}</div><h3 className="helper-sub-heading">Service areas</h3><div className="helper-chip-list">{helper?.areas.map((area) => <span key={area}><MapPin size={12}/>{area}</span>)}</div></div><div className="helper-info-card"><h3>Performance</h3><div className="helper-profile-line"><span><Star size={15}/> Rating</span><strong>{helper?.rating.toFixed(1) ?? "—"}</strong></div><div className="helper-profile-line"><span>Completed jobs</span><strong>{helper?.completedJobs ?? 0}</strong></div></div><label className="helper-field-label" htmlFor="helper-switch-profile">Explore another approved helper</label><select className="helper-select" id="helper-switch-profile" value={helperId} onChange={(event) => setHelperId(event.target.value)}>{approvedHelpers.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select><button className="helper-secondary helper-full helper-exit" onClick={onExit}><LogOut size={17}/> Return to customer app</button></>}
    </div>
  );

  return (
    <div className="helper-app-world"><div className="helper-device">
      <header className="helper-topbar"><div className="helper-logo"><span><BriefcaseBusiness size={18}/></span> neighbourhood<span>.</span></div><div className="helper-top-actions"><span className="helper-area-label"><MapPin size={13}/>{helper?.areas[0] ?? "Your area"}</span><button onClick={() => setTab("profile")} aria-label="Helper profile"><span className={`helper-mini-avatar ${helper?.colour ?? ""}`}>{helper?.initials ?? "NH"}</span></button></div></header>
      <main className="helper-main" key={selected ? selected.id : tab}>{content}</main>
      {!selected && <nav className="helper-tabbar" aria-label="Helper navigation">{([{id:"home",label:"Home",icon:Home},{id:"requests",label:"Requests",icon:Bell},{id:"jobs",label:"My jobs",icon:BriefcaseBusiness},{id:"earnings",label:"Earnings",icon:Wallet},{id:"profile",label:"Profile",icon:Headphones}] as const).map((item) => <button key={item.id} className={tab === item.id ? "active" : ""} onClick={() => { setSelectedRequestId(null); setTab(item.id); }}><item.icon size={20}/><span>{item.label}</span>{item.id === "requests" && offers.length > 0 && <i>{offers.length}</i>}</button>)}</nav>}
      {toast && <div className="helper-toast" role="status">{toast}</div>}
      <div className="helper-customer-switch"><button onClick={onExit}><ArrowLeft size={14}/> Switch to customer app</button></div>
    </div></div>
  );
}

function OfferCard({ request, onOpen }: { request: ServiceRequest; onOpen: () => void }) {
  return <button className="helper-offer-card" onClick={onOpen}><div className="helper-offer-top"><span className="helper-offer-icon"><BriefcaseBusiness size={18}/></span><span className="helper-new-tag">NEW REQUEST</span><ArrowRight size={17}/></div><h3>{request.taskTitle}</h3><p>{request.description || "The customer has not added extra instructions."}</p><div className="helper-offer-meta"><span><MapPin size={14}/>{request.area}</span><span><CalendarDays size={14}/>{request.requestedDate} · {request.preferredWindow}</span></div><span className="helper-offer-cta">View request <ArrowRight size={15}/></span></button>;
}

function JobCard({ request, onOpen }: { request: ServiceRequest; onOpen: () => void }) {
  const label: Record<string, string> = { assigned: "Accepted", on_the_way: "On the way", in_progress: "In progress", awaiting_confirmation: "Awaiting customer" };
  return <button className="helper-job-card" onClick={onOpen}><span className="helper-job-icon"><BriefcaseBusiness size={18}/></span><span className="helper-job-copy"><strong>{request.taskTitle}</strong><small>{request.id} · {request.area}</small></span><span className="helper-job-status">{label[request.status] ?? request.status}</span><ArrowRight size={16}/></button>;
}
