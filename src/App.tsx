import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import {
  ArrowLeft, ArrowRight, Bell, CalendarDays, Camera, Check, CheckCheck, BriefcaseBusiness,
  ChevronDown, ChevronRight, CircleAlert, CircleCheck, Headphones,
  HeartHandshake, KeyRound, MapPin, MoreHorizontal,
  Plus, RefreshCw, Search, Send, ShieldCheck, Sparkles,
  X, BadgeCheck, Phone, Settings2, RotateCcw, LogOut, LocateFixed, ExternalLink,
} from "lucide-react";
import { AuthScreen } from "./features/auth/AuthScreen";
import { hasDemoAccess, setDemoAccess as saveDemoAccess } from "./features/auth/authMode";
import { OnboardingScreen } from "./features/onboarding/OnboardingScreen";
import type { CustomerOnboardingInput } from "./features/onboarding/onboarding.types";
import { createInitials, getNeighbourhoodDetails, NEIGHBOURHOODS, stripNeighbourhoodSuffix } from "./features/onboarding/onboarding.utils";
import type {
  DemoState, Helper, NotificationItem, RequestStatus, Routine,
  RoutineFrequency, ScreenId, ServiceRequest,
} from "./app/types";
import { REQUEST_STATUS_LABELS } from "./app/types";
import { SERVICES, HELPERS } from "./data/demoData";
import { loadDemoState, makeId, resetDemoState, saveDemoState } from "./lib/demoStore";

import { ServiceIcon } from "./components/ServiceIcon";
import { BottomNavigation } from "./components/BottomNavigation";
import { HelperWorkspace } from "./features/helper/HelperWorkspace";

type Overlay = "composer" | "area" | "notifications" | null;
type RequestFilter = "Active" | "Completed" | "All";
type ComposerStep = 1 | 2 | 3;

interface RequestDraft {
  serviceId: string;
  description: string;
  address: string;
  preferredDate: string;
  preferredWindow: string;
  recurring: RoutineFrequency | "Once";
  attachmentName: string;
}

const emptyDraft = (address = ""): RequestDraft => ({
  serviceId: "",
  description: "",
  address,
  preferredDate: "Today",
  preferredWindow: "As soon as available",
  recurring: "Once",
  attachmentName: "",
});

const serviceFor = (id: string) => SERVICES.find((service) => service.id === id);
const helperFor = (id: string | null): Helper | undefined =>
  id ? HELPERS.find((helper) => helper.id === id) : undefined;

const statusTone: Record<RequestStatus, string> = {
  matching: "status-matching",
  no_helper: "status-warning",
  assigned: "status-assigned",
  on_the_way: "status-assigned",
  in_progress: "status-progress",
  awaiting_confirmation: "status-confirm",
  completed: "status-complete",
  cancelled: "status-muted",
};

function App() {
  const [demo, setDemo] = useState<DemoState>(() => loadDemoState());
  const [activeTab, setActiveTab] = useState<ScreenId>("home");
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [composerStep, setComposerStep] = useState<ComposerStep>(1);
  const [draft, setDraft] = useState<RequestDraft>(() => emptyDraft());
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [requestFilter, setRequestFilter] = useState<RequestFilter>("Active");
  const [search, setSearch] = useState("");
  const [supportDraft, setSupportDraft] = useState("");
  const [toast, setToast] = useState("");
  const [showAllServices, setShowAllServices] = useState(false);
  const [demoAccess, setDemoAccessState] = useState(() => hasDemoAccess());
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [helperMode, setHelperMode] = useState(false);
  const [mapCoordinates, setMapCoordinates] = useState<string | null>(null);
  const [mapLocationError, setMapLocationError] = useState("");

  const startDemoOnboarding = () => setShowOnboarding(true);

  const completeDemoOnboarding = (profile: CustomerOnboardingInput) => {
    setDemo((current) => ({
      ...current,
      customer: {
        ...current.customer,
        name: profile.fullName,
        initials: createInitials(profile.fullName),
        email: profile.email,
        phone: profile.phone,
      },
      area: profile.neighbourhood,
      savedAddresses: [
        profile.address,
        ...current.savedAddresses.filter((address) => address !== profile.address),
      ].slice(0, 5),
    }));
    setShowOnboarding(false);
    saveDemoAccess(true);
    setDemoAccessState(true);
  };

  const exitDemo = () => {
    saveDemoAccess(false);
    setDemoAccessState(false);
    setActiveTab("home");
    setSelectedRequestId(null);
    setOverlay(null);
  };

  useEffect(() => {
    saveDemoState(demo);
  }, [demo]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!overlay) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOverlay(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [overlay]);

  const unreadCount = demo.notifications.filter((item) => item.unread).length;
  const activeRequests = demo.requests.filter((item) =>
    !["completed", "cancelled"].includes(item.status),
  );
  const selectedRequest = demo.requests.find((item) => item.id === selectedRequestId) ?? null;

  const openComposer = (serviceId = "", recurring: RequestDraft["recurring"] = "Once") => {
    const addressForArea = demo.savedAddresses.find((address) => address.includes(demo.area)) ?? "";
    setDraft({ ...emptyDraft(addressForArea), serviceId, recurring });
    setComposerStep(1);
    setOverlay("composer");
    setShowAllServices(false);
  };

  const locateCurrentPosition = () => {
    setMapLocationError("");
    if (!navigator.geolocation) {
      setMapLocationError("Location is not available in this browser. You can still enter your address above.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const coordinates = position.coords.latitude.toFixed(6) + "," + position.coords.longitude.toFixed(6);
        setMapCoordinates(coordinates);
        updateDraft("address", coordinates);
      },
      () => setMapLocationError("We couldn't access your location. Allow location permission or enter the address manually."),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  };

  const updateDraft = <K extends keyof RequestDraft>(key: K, value: RequestDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const createRequest = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const service = serviceFor(draft.serviceId);
    if (!service) return;
    const id = makeId("NH");
    const requestBase: ServiceRequest = {
      id,
      serviceId: service.id,
      taskTitle: service.name,
      description: draft.description.trim(),
      area: demo.area,
      address: draft.address,
      preferredWindow: draft.preferredWindow,
      requestedOn: "Just now",
      requestedDate: draft.preferredDate,
      recurring: draft.recurring === "Once" ? null : draft.recurring,
      status: "matching",
      helperId: null,
      completionCode: String(Math.floor(100000 + Math.random() * 900000)).replace(/(\d{3})(\d{3})/, "$1 $2"),
      updates: [
        { id: makeId("UP"), title: "Request received", detail: "Your request has been added.", dateLabel: "Just now", done: true },
        { id: makeId("UP"), title: "Finding an available helper", detail: "Checking approved helpers who serve your neighbourhood.", dateLabel: "Now", done: false },
      ],
      attachmentName: draft.attachmentName || undefined,
    };
    const newRequest: ServiceRequest = requestBase;

    setDemo((current) => {
      const next: DemoState = {
        ...current,
        requests: [newRequest, ...current.requests],
        notifications: [
          {
            id: makeId("NT"),
            title: "Your request was sent to nearby helpers",
            body: `Approved helpers serving ${current.area} can respond to your ${service.shortName.toLowerCase()} request.`,
            time: "Just now",
            unread: true,
            kind: "request",
          },
          ...current.notifications,
        ],
      };
      if (draft.recurring !== "Once") {
        const routine: Routine = {
          id: makeId("RT"),
          serviceId: service.id,
          title: service.name + " routine",
          address: draft.address,
          area: current.area,
          frequency: draft.recurring,
          nextDate: draft.recurring === "Weekly" ? "Next week" : draft.recurring === "Every 2 weeks" ? "In 2 weeks" : "Next month",
          status: "active",
          icon: service.icon,
        };
        next.routines = [routine, ...current.routines];
      }
      return next;
    });
    setOverlay(null);
    setSelectedRequestId(id);
    setActiveTab("requests");
    setToast("Request sent to the local helper feed. Waiting for an eligible helper to accept.");
  };

  const updateRequest = (requestId: string, updater: (request: ServiceRequest) => ServiceRequest) => {
    setDemo((current) => ({
      ...current,
      requests: current.requests.map((request) =>
        request.id === requestId ? updater(request) : request,
      ),
    }));
  };

  const acceptHelperRequest = (requestId: string, helperId: string) => {
    const helper = helperFor(helperId);
    if (!helper) return;
    updateRequest(requestId, (current) => current.status !== "matching" ? current : ({
      ...current,
      status: "assigned",
      helperId,
      updates: [
        ...current.updates.map((item) => ({ ...item, done: true })),
        { id: makeId("UP"), title: "A helper accepted your request", detail: `${helper.name} has accepted and is now assigned to your request.`, dateLabel: "Just now", done: true },
        { id: makeId("UP"), title: "Helper update", detail: "You'll be notified when your helper starts heading to your address.", dateLabel: "Up next", done: false },
      ],
    }));
    setDemo((current) => ({ ...current, notifications: [{ id: makeId("NT"), title: "A helper accepted your request", body: `${helper.name} accepted a local demo request.`, time: "Just now", unread: true, kind: "request" }, ...current.notifications] }));
  };

  const updateHelperRequest = (requestId: string, status: RequestStatus) => {
    const stage: Partial<Record<RequestStatus, { title: string; detail: string }>> = {
      on_the_way: { title: "Helper is on the way", detail: "Your helper has started travelling to the service address." },
      in_progress: { title: "Helper has arrived", detail: "Your helper checked in and started the task." },
      awaiting_confirmation: { title: "Work marked complete", detail: "Your helper says the task is finished. Review the work and use your private completion code to confirm." },
    };
    const update = stage[status];
    if (!update) return;
    updateRequest(requestId, (current) => current.helperId ? ({ ...current, status, updates: [...current.updates.map((item) => ({ ...item, done: true })), { id: makeId("UP"), title: update.title, detail: update.detail, dateLabel: "Just now", done: true }] }) : current);
    setDemo((current) => ({ ...current, notifications: [{ id: makeId("NT"), title: update.title, body: update.detail, time: "Just now", unread: true, kind: "request" }, ...current.notifications] }));
  };

  const advanceDemoRequest = (request: ServiceRequest) => {
    const next: Record<RequestStatus, RequestStatus> = {
      matching: "matching",
      no_helper: "no_helper",
      assigned: "on_the_way",
      on_the_way: "in_progress",
      in_progress: "awaiting_confirmation",
      awaiting_confirmation: "completed",
      completed: "completed",
      cancelled: "cancelled",
    };
    const nextStatus = next[request.status];
    if (nextStatus === request.status) return;
    const titles: Record<RequestStatus, string> = {
      matching: "Finding a helper",
      no_helper: "No helper available",
      assigned: "Helper on the way",
      on_the_way: "Helper arrived",
      in_progress: "Ready for your confirmation",
      awaiting_confirmation: "Task completed",
      completed: "Task completed",
      cancelled: "Request cancelled",
    };
    const details: Record<RequestStatus, string> = {
      matching: "Searching the local demo helper network.",
      no_helper: "No available helper has been found yet.",
      assigned: "Your helper has started travelling to your address.",
      on_the_way: "Your helper has checked in at the address.",
      in_progress: "The helper has marked the work as ready for your review.",
      awaiting_confirmation: "You confirmed the task using your one-time code.",
      completed: "This request is complete.",
      cancelled: "This request was cancelled.",
    };
    updateRequest(request.id, (current) => ({
      ...current,
      status: nextStatus,
      updates: [
        ...current.updates.map((item) => ({ ...item, done: true })),
        {
          id: makeId("UP"),
          title: titles[nextStatus],
          detail: details[nextStatus],
          dateLabel: "Just now",
          done: true,
        },
      ],
    }));
    if (nextStatus === "completed") {
      setDemo((current) => ({
        ...current,
        notifications: [
          {
            id: makeId("NT"),
            title: "Request completed",
            body: `${request.taskTitle} has been marked complete in this demo.`,
            time: "Just now",
            unread: true,
            kind: "request",
          },
          ...current.notifications,
        ],
      }));
      setToast("Demo task completed. Payment release would be handled by the backend.");
    } else if (nextStatus === "awaiting_confirmation") {
      setToast("Your one-time completion code is ready to share with your helper.");
    } else {
      setToast("Demo job update saved.");
    }
  };

  const retryMatching = (request: ServiceRequest) => {
    updateRequest(request.id, (current) => ({
      ...current,
      status: "matching",
      helperId: null,
      updates: [
        ...current.updates.map((item) => ({ ...item, done: true })),
        { id: makeId("UP"), title: "Request shared again", detail: "Your request is visible to eligible helpers in your selected area.", dateLabel: "Just now", done: true },
      ],
    }));
    setToast("Request shared again in the local helper feed.");
  };

  const cancelRequest = (request: ServiceRequest) => {
    updateRequest(request.id, (current) => ({
      ...current,
      status: "cancelled",
      updates: [
        ...current.updates,
        { id: makeId("UP"), title: "Request cancelled", detail: "Cancelled locally in this demo.", dateLabel: "Just now", done: true },
      ],
    }));
    setToast("Request cancelled in the demo.");
  };

  const toggleRoutine = (routineId: string) => {
    setDemo((current) => ({
      ...current,
      routines: current.routines.map((routine) =>
        routine.id === routineId
          ? { ...routine, status: routine.status === "active" ? "paused" : "active" }
          : routine,
      ),
    }));
  };

  const skipRoutine = (routineId: string) => {
    setDemo((current) => ({
      ...current,
      routines: current.routines.map((routine) =>
        routine.id === routineId
          ? { ...routine, nextDate: "Following cycle" }
          : routine,
      ),
    }));
    setToast("Next occurrence skipped in the demo.");
  };

  const deleteRoutine = (routineId: string) => {
    setDemo((current) => ({
      ...current,
      routines: current.routines.filter((routine) => routine.id !== routineId),
    }));
    setToast("Routine removed.");
  };

  const sendSupportMessage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = supportDraft.trim();
    if (!text) return;
    setDemo((current) => ({
      ...current,
      supportMessages: [
        ...current.supportMessages,
        { id: makeId("MSG"), author: "customer", text, time: "Just now" },
      ],
    }));
    setSupportDraft("");
    setToast("Message added to the local support conversation.");
  };

  const updatePreference = (key: keyof DemoState["preferences"]) => {
    setDemo((current) => ({
      ...current,
      preferences: { ...current.preferences, [key]: !current.preferences[key] },
    }));
  };

  const markNotificationsRead = () => {
    setDemo((current) => ({
      ...current,
      notifications: current.notifications.map((item) => ({ ...item, unread: false })),
    }));
  };

  const resetDemo = () => {
    const fresh = resetDemoState();
    setDemo(fresh);
    setActiveTab("home");
    setSelectedRequestId(null);
    setOverlay(null);
    setToast("Demo data reset to the original sample.");
  };

  const startRequestFromRoutine = (routine: Routine) => {
    openComposer(routine.serviceId, routine.frequency);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) updateDraft("attachmentName", file.name);
  };

  const currentServiceResults = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return SERVICES;
    return SERVICES.filter((service) =>
      [service.name, service.description, service.category].join(" ").toLowerCase().includes(query),
    );
  }, [search]);

  const renderHome = () => (
    <div className="screen screen-home">
      <div className="welcome-row">
        <div>
          <p className="eyebrow">YOUR DAY, MADE EASIER</p>
          <h1>Good morning, {demo.customer.name}<span className="wave">✳</span></h1>
          <p className="muted-copy">Let's make today a little easier.</p>
        </div>
        <button className="avatar-button" type="button" onClick={() => setActiveTab("you")} aria-label="Open profile">
          <span>SA</span>
          <i />
        </button>
      </div>

      <section className="request-hero">
        <div className="request-hero-deco deco-one" />
        <div className="request-hero-deco deco-two" />
        <span className="hero-kicker"><Sparkles size={13} /> YOUR NEIGHBOURHOOD, SORTED</span>
        <h2>What do you need<br />a hand with?</h2>
        <p>One request. We'll find the right available helper.</p>
        <button className="hero-action" type="button" onClick={() => openComposer()}>
          Request help <span><ArrowRight size={18} /></span>
        </button>
        <div className="hero-illustration" aria-hidden="true">
          <div className="hero-orbit" />
          <div className="hero-orbit orbit-inner" />
          <div className="hero-hand"><HeartHandshake size={42} strokeWidth={1.5} /></div>
          <div className="hero-spark spark-a">✦</div>
          <div className="hero-spark spark-b">✳</div>
        </div>
      </section>

      <section className="section-block">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">QUICK ACCESS</p>
            <h2>Everyday services</h2>
          </div>
          <button className="text-link" type="button" onClick={() => { setShowAllServices(true); setSearch(""); }}>
            See all <ArrowRight size={14} />
          </button>
        </div>
        <div className="service-shortcuts">
          {SERVICES.slice(0, 8).map((service) => (
            <button
              className="service-shortcut"
              type="button"
              key={service.id}
              onClick={() => openComposer(service.id)}
            >
              <ServiceIcon service={service} size="large" />
              <span>{service.shortName}</span>
            </button>
          ))}
        </div>
      </section>

      {activeRequests.length > 0 && (
        <section className="section-block active-block">
          <div className="section-title-row">
            <div>
              <p className="eyebrow">IN MOTION</p>
              <h2>Your active request</h2>
            </div>
            <button className="text-link" type="button" onClick={() => setActiveTab("requests")}>
              View all <ArrowRight size={14} />
            </button>
          </div>
          <button
            className="active-request-card"
            type="button"
            onClick={() => { setSelectedRequestId(activeRequests[0].id); setActiveTab("requests"); }}
          >
            <div className="active-card-top">
              <span className="active-service-icon"><ServiceIcon service={serviceFor(activeRequests[0].serviceId) ?? SERVICES[0]} size="medium" /></span>
              <span className={`status-pill ${statusTone[activeRequests[0].status]}`}>
                <i /> {REQUEST_STATUS_LABELS[activeRequests[0].status]}
              </span>
              <MoreHorizontal size={18} className="more-icon" />
            </div>
            <div className="active-card-copy">
              <h3>{activeRequests[0].taskTitle}</h3>
              <p><MapPin size={13} /> {activeRequests[0].area} <span>·</span> {activeRequests[0].id}</p>
            </div>
            <div className="active-card-bottom">
              <div className="mini-helper">
                {helperFor(activeRequests[0].helperId) ? (
                  <>
                    <span className={`helper-avatar small ${helperFor(activeRequests[0].helperId)?.colour}`}>
                      {helperFor(activeRequests[0].helperId)?.initials}
                    </span>
                    <span><strong>{helperFor(activeRequests[0].helperId)?.name}</strong><small>Verified helper</small></span>
                  </>
                ) : (
                  <><span className="helper-avatar small neutral"><Search size={14} /></span><span><strong>Matching locally</strong><small>Checking available helpers</small></span></>
                )}
              </div>
              <span className="round-arrow"><ArrowRight size={16} /></span>
            </div>
          </button>
        </section>
      )}

      <section className="routine-teaser">
        <div className="routine-teaser-icon"><CalendarDays size={19} /></div>
        <div className="routine-teaser-copy">
          <span className="eyebrow">SET IT ONCE</span>
          <h3>Make the regular things automatic.</h3>
          <p>Schedule waste collection, water and more.</p>
        </div>
        <button type="button" onClick={() => setActiveTab("routines")} aria-label="Open routines"><ArrowRight size={17} /></button>
      </section>

      <section className="trust-note">
        <span className="trust-note-icon"><ShieldCheck size={18} /></span>
        <div><strong>Help you can feel good about.</strong><p>Only approved helpers can receive requests in the live platform.</p></div>
      </section>
    </div>
  );

  const renderRequests = () => {
    const visible = demo.requests.filter((request) => {
      if (requestFilter === "Active") return !["completed", "cancelled"].includes(request.status);
      if (requestFilter === "Completed") return request.status === "completed";
      return true;
    });
    return (
      <div className="screen">
        <ScreenHeading eyebrow="YOUR ACTIVITY" title="Requests" subtitle="Every task, all in one place." />
        <div className="filter-pills">
          {(["Active", "Completed", "All"] as RequestFilter[]).map((filter) => (
            <button key={filter} type="button" className={requestFilter === filter ? "filter-pill selected" : "filter-pill"} onClick={() => setRequestFilter(filter)}>
              {filter}{filter === "Active" && <b>{activeRequests.length}</b>}
            </button>
          ))}
        </div>
        {visible.length ? (
          <div className="request-list">
            {visible.map((request) => (
              <RequestCard key={request.id} request={request} onClick={() => setSelectedRequestId(request.id)} />
            ))}
          </div>
        ) : (
          <EmptyState icon={<ClipboardEmpty />} title="Nothing here yet" body="Your requests will show up here once you ask for a hand." action="Request a service" onAction={() => openComposer()} />
        )}
        <button className="outline-wide-button" type="button" onClick={() => openComposer()}><Plus size={17} /> Create a new request</button>
      </div>
    );
  };

  const renderRoutines = () => (
    <div className="screen">
      <ScreenHeading eyebrow="THE LITTLE THINGS, HANDLED" title="Routines" subtitle="Set a service to repeat. We'll check for an available helper each time." />
      <div className="routine-summary">
        <div><span className="summary-number">{demo.routines.filter((item) => item.status === "active").length}</span><span className="summary-label">Active routines</span></div>
        <div className="summary-divider" />
        <div><span className="summary-number">{demo.routines.filter((item) => item.status === "paused").length}</span><span className="summary-label">Paused</span></div>
        <CalendarDays size={27} className="summary-calendar" />
      </div>
      <div className="section-title-row routine-heading">
        <div><p className="eyebrow">YOUR HOUSEHOLD RHYTHM</p><h2>Scheduled services</h2></div>
        <button className="icon-button small-action" type="button" onClick={() => openComposer()} aria-label="Add routine"><Plus size={18} /></button>
      </div>
      <div className="routine-list">
        {demo.routines.map((routine) => (
          <RoutineCard
            key={routine.id}
            routine={routine}
            onToggle={() => toggleRoutine(routine.id)}
            onSkip={() => skipRoutine(routine.id)}
            onDelete={() => deleteRoutine(routine.id)}
            onRequest={() => startRequestFromRoutine(routine)}
          />
        ))}
      </div>
      <div className="routine-info">
        <span><RefreshCw size={17} /></span>
        <div><strong>A routine doesn't lock you in.</strong><p>Each occurrence is a fresh request. We check for a helper who is available at that time.</p></div>
      </div>
      <button className="outline-wide-button" type="button" onClick={() => openComposer()}><Plus size={17} /> Add a routine</button>
    </div>
  );

  const renderInbox = () => (
    <div className="screen inbox-screen">
      <ScreenHeading eyebrow="WE'RE HERE WHEN YOU NEED US" title="Inbox" subtitle="Updates and support, together." />
      <div className="inbox-tabs"><span className="inbox-tab-active">Support conversation</span><span className="inbox-count">{demo.notifications.length} updates</span></div>
      <div className="support-identity">
        <div className="support-avatar"><Headphones size={19} /></div>
        <div><strong>Neighbourhood Support</strong><span><i /> Demo support team</span></div>
        <BadgeCheck size={17} className="support-verified" />
      </div>
      <div className="chat-date">YOUR CONVERSATION</div>
      <div className="chat-messages">
        {demo.supportMessages.map((message) => (
          <div key={message.id} className={message.author === "customer" ? "chat-row customer-row" : "chat-row"}>
            {message.author === "support" && <span className="chat-mini-avatar"><Headphones size={12} /></span>}
            <div className={message.author === "customer" ? "chat-bubble customer-bubble" : "chat-bubble"}>
              <p>{message.text}</p><time>{message.time}</time>
            </div>
          </div>
        ))}
      </div>
      <form className="chat-compose" onSubmit={sendSupportMessage}>
        <input value={supportDraft} onChange={(event) => setSupportDraft(event.target.value)} placeholder="Write a message..." aria-label="Write a support message" />
        <button type="submit" disabled={!supportDraft.trim()} aria-label="Send message"><Send size={17} /></button>
      </form>
      <div className="support-context"><ShieldCheck size={15} /> This is a local sample conversation. Real support will be connected to each request.</div>
      <div className="notification-list-heading"><h3>Recent updates</h3><button type="button" onClick={markNotificationsRead}>Mark all read</button></div>
      <div className="notification-list">
        {demo.notifications.map((item) => <NotificationRow key={item.id} item={item} onClick={() => {
          setDemo((current) => ({ ...current, notifications: current.notifications.map((note) => note.id === item.id ? { ...note, unread: false } : note) }));
          if (item.kind === "request") setActiveTab("requests");
          if (item.kind === "routine") setActiveTab("routines");
        }} />)}
      </div>
    </div>
  );

  const renderProfile = () => (
    <div className="screen">
      <ScreenHeading eyebrow="YOUR SPACE" title="You" subtitle="Your details, preferences and peace of mind." />
      <div className="profile-card">
        <div className="profile-avatar">{demo.customer.initials}</div>
        <div className="profile-main"><h2>{demo.customer.name}</h2><p>{demo.customer.email}</p><span className="member-tag"><BadgeCheck size={13} /> Customer account · Demo</span></div>
        <button type="button" className="profile-edit" onClick={() => setToast("Profile editing will be connected to customer accounts later.")}><Settings2 size={17} /></button>
      </div>
      <div className="profile-section">
        <div className="profile-section-heading"><h3>Saved places</h3><button type="button" onClick={() => setToast("Address management will be connected in the backend stage.")}>Manage</button></div>
        {demo.savedAddresses.map((address, index) => (
          <div className="address-row" key={address}>
            <span className="address-icon"><MapPin size={17} /></span><span><strong>{index === 0 ? "Home" : "Other address"}</strong><small>{address}</small></span>
            {index === 0 && <span className="default-tag">Default</span>}
          </div>
        ))}
      </div>
      <div className="profile-section preference-section">
        <div className="profile-section-heading"><h3>Notifications</h3><span className="soft-label">Your preferences</span></div>
        <PreferenceRow title="Push notifications" detail="Important updates about your requests." checked={demo.preferences.push} onChange={() => updatePreference("push")} />
        <PreferenceRow title="Service updates" detail="Helper assignment and task progress." checked={demo.preferences.serviceUpdates} onChange={() => updatePreference("serviceUpdates")} />
        <PreferenceRow title="Routine reminders" detail="Know when a scheduled service is due." checked={demo.preferences.routineReminders} onChange={() => updatePreference("routineReminders")} />
      </div>
      <div className="profile-section menu-section">
        <MenuRow icon={<BriefcaseBusiness size={17} />} title="Helper workspace" detail="Receive requests and manage accepted jobs" onClick={() => setHelperMode(true)} />
        <MenuRow icon={<ShieldCheck size={17} />} title="Trust & safety" detail="How helper checks are designed" onClick={() => setToast("Identity, selfie and service-area checks are planned before launch.")} />
        <MenuRow icon={<CircleAlert size={17} />} title="About this demo" detail="Fictional data saved on this device" onClick={() => setToast("No real provider, payment or support service is connected yet.")} />
        <MenuRow icon={<Headphones size={17} />} title="Get support" detail="Open your support conversation" onClick={() => setActiveTab("inbox")} />
      </div>
      <button className="reset-button" type="button" onClick={resetDemo}><RotateCcw size={16} /> Reset local demo data</button>
      <button className="reset-button" type="button" onClick={exitDemo}><LogOut size={16} /> Exit demo preview</button>
      <p className="version-note">NEIGHBOURHOOD HELP · LOCAL PREVIEW 0.2.0</p>
    </div>
  );

  const renderDetail = (request: ServiceRequest) => {
    const service = serviceFor(request.serviceId) ?? SERVICES[0];
    const helper = helperFor(request.helperId);
    const isFinal = request.status === "completed" || request.status === "cancelled";
    return (
      <div className="screen detail-screen">
        <button className="back-link" type="button" onClick={() => setSelectedRequestId(null)}><ArrowLeft size={17} /> Back to requests</button>
        <div className="detail-topline"><span className="eyebrow">REQUEST {request.id}</span><span className={`status-pill ${statusTone[request.status]}`}><i /> {REQUEST_STATUS_LABELS[request.status]}</span></div>
        <div className="detail-title-row"><ServiceIcon service={service} size="large" /><div><h1>{request.taskTitle}</h1><p>Created {request.requestedOn}</p></div></div>
        <div className="detail-progress-card">
          <div className="detail-progress-header"><div><span className="eyebrow">REQUEST STATUS</span><h2>{request.status === "awaiting_confirmation" ? "Is everything done?" : request.status === "completed" ? "All taken care of." : request.status === "no_helper" ? "Still looking for help." : request.status === "matching" ? "Waiting for a local helper." : "We've got it moving."}</h2></div><span className="progress-orb"><Sparkles size={20} /></span></div>
          <p>{request.status === "awaiting_confirmation" ? "Your helper says the work is finished. Review the task, then share your code to confirm." : request.status === "completed" ? "Your request has been marked complete in this local demo." : request.status === "no_helper" ? "We couldn't find an eligible helper in this demo area. You can check again." : request.status === "matching" ? "Your request has been shared with eligible helpers in your neighbourhood. You'll see who accepts it here." : "Follow the updates below. We'll keep the request details together here."}</p>
          {request.status === "no_helper" && <button className="primary-button compact" type="button" onClick={() => retryMatching(request)}><RefreshCw size={16} /> Try matching again</button>}
          {request.status === "awaiting_confirmation" && (
            <div className="completion-code-card">
              <div><span className="eyebrow">YOUR ONE-TIME COMPLETION CODE</span><p>Only share this with your helper after the work is complete.</p></div>
              <strong>{request.completionCode ?? "— — — — — —"}</strong>
              <span className="code-warning"><KeyRound size={13} /> Keep this code private until you're ready.</span>
            </div>
          )}
          {["assigned", "on_the_way", "in_progress"].includes(request.status) && (
            <button className="demo-advance-button" type="button" onClick={() => advanceDemoRequest(request)}>
              <Sparkles size={15} /> Preview next job update <ArrowRight size={15} />
            </button>
          )}
          {request.status === "awaiting_confirmation" && (
            <button className="primary-button confirm-button" type="button" onClick={() => advanceDemoRequest(request)}>
              <CheckCheck size={17} /> Confirm task is complete
            </button>
          )}
          {request.status === "completed" && <div className="completed-note"><CircleCheck size={17} /> Completion confirmed in this demo.</div>}
        </div>

        {helper && (
          <section className="detail-section">
            <div className="section-title-row"><div><p className="eyebrow">YOUR ASSIGNED HELPER</p><h2>Meet {helper.name.split(" ")[0]}</h2></div><span className="verified-pill"><BadgeCheck size={13} /> Verified</span></div>
            <div className="assigned-helper-card">
              <div className={`helper-avatar large ${helper.colour}`}>{helper.initials}</div>
              <div className="assigned-helper-main"><h3>{helper.name}</h3><p>{helper.specialty}</p><span><StarRating rating={helper.rating} /> {helper.rating.toFixed(1)} · {helper.completedJobs} tasks</span></div>
              <button className="icon-button contact-helper" type="button" onClick={() => setToast("Calling is not connected in the local preview.")}><Phone size={17} /></button>
            </div>
            <p className="helper-bio">{helper.bio}</p>
            <div className="helper-proof"><span><Camera size={14} /> Photo checked</span><span><ShieldCheck size={14} /> Identity reviewed</span></div>
          </section>
        )}

        <section className="detail-section">
          <div className="section-title-row"><div><p className="eyebrow">THE JOURNEY</p><h2>Request timeline</h2></div><span className="timeline-count">{request.updates.length} updates</span></div>
          <div className="timeline">
            {request.updates.map((update) => (
              <div className={update.done ? "timeline-item done" : "timeline-item"} key={update.id}>
                <span className="timeline-marker">{update.done ? <Check size={12} /> : <span />}</span>
                <div className="timeline-content"><div><h3>{update.title}</h3><time>{update.dateLabel}</time></div><p>{update.detail}</p></div>
              </div>
            ))}
          </div>
        </section>

        <section className="detail-section request-info">
          <div className="section-title-row"><div><p className="eyebrow">REQUEST DETAILS</p><h2>What you asked for</h2></div></div>
          <div className="info-row"><span>Location</span><strong>{request.address}</strong></div>
          <div className="info-row"><span>Preferred time</span><strong>{request.requestedDate} · {request.preferredWindow}</strong></div>
          {request.recurring && <div className="info-row"><span>Repeat schedule</span><strong>{request.recurring}</strong></div>}
          <div className="request-description"><span>Task description</span><p>{request.description || "No additional details."}</p></div>
          {request.attachmentName && <div className="attachment-chip"><Camera size={14} /> {request.attachmentName}</div>}
        </section>

        {!isFinal && (
          <button className="cancel-request-link" type="button" onClick={() => cancelRequest(request)}>Cancel this request</button>
        )}
        <div className="detail-support-link"><Headphones size={17} /><span><strong>Need a hand with this request?</strong><small>Talk to the support team about this task.</small></span><button type="button" onClick={() => setActiveTab("inbox")}><ArrowRight size={17} /></button></div>
        <p className="demo-disclaimer">Local prototype: helper updates and completion are simulated. No worker is contacted and no payment is taken or released.</p>
      </div>
    );
  };

  if (helperMode) {
    return (
      <HelperWorkspace
        requests={demo.requests}
        helpers={HELPERS}
        customerName={demo.customer.name}
        onExit={() => setHelperMode(false)}
        onAcceptRequest={acceptHelperRequest}
        onUpdateRequest={updateHelperRequest}
      />
    );
  }

  if (showOnboarding) {
    return (
      <OnboardingScreen
        initialValues={{
          fullName: demo.customer.name,
          email: demo.customer.email,
          phone: demo.customer.phone,
          neighbourhood: demo.area,
          streetAddress: stripNeighbourhoodSuffix(demo.savedAddresses[0] ?? "", demo.area) || "14 Borno Way, Alagomeji",
        }}
        onComplete={completeDemoOnboarding}
        onBack={() => setShowOnboarding(false)}
      />
    );
  }

  if (!demoAccess) {
    return <AuthScreen onContinueDemo={startDemoOnboarding} onOpenHelper={() => setHelperMode(true)} />;
  }

  return (
    <div className="app-world">
      <div className="desktop-backdrop desktop-backdrop-left"><span>EVERYDAY HELP</span><b>Closer to home.</b></div>
      <div className="desktop-backdrop desktop-backdrop-right"><div className="backdrop-orbit" /><span>YOUR NEIGHBOURHOOD</span><b>One request.<br />The right help.</b></div>
      <div className="app-device">
        <header className="app-topbar">
          <div className="brand-lockup">
            <span className="brand-symbol"><HeartHandshake size={19} /></span>
            <span className="brand-name">neighbourhood<span>.</span></span>
          <span className="top-demo-tag">DEMO</span>
          </div>
          <button className="location-switcher" type="button" onClick={() => setOverlay("area")}>
            <MapPin size={14} /><span>{demo.area}, {getNeighbourhoodDetails(demo.area).state}</span><ChevronDown size={13} />
          </button>
          <button className="notification-button" type="button" aria-label="Notifications" onClick={() => setOverlay("notifications")}>
            <Bell size={19} />{unreadCount > 0 && <i />}
          </button>
        </header>

        <main className="app-main">
          {selectedRequest ? renderDetail(selectedRequest) : (
            <>
              {activeTab === "home" && renderHome()}
              {activeTab === "requests" && renderRequests()}
              {activeTab === "routines" && renderRoutines()}
              {activeTab === "inbox" && renderInbox()}
              {activeTab === "you" && renderProfile()}
            </>
          )}
        </main>

        {!selectedRequest && <BottomNavigation active={activeTab} onChange={(tab) => { setSelectedRequestId(null); setActiveTab(tab); }} unread={unreadCount} />}

        {showAllServices && (
          <div className="sheet-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowAllServices(false); }}>
            <section className="sheet-panel services-sheet">
              <SheetHandle onClose={() => setShowAllServices(false)} />
              <div className="sheet-heading"><div><p className="eyebrow">FIND YOUR SERVICE</p><h2>What do you need?</h2></div></div>
              <div className="search-field"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search services..." autoFocus /></div>
              <div className="all-services-list">
                {currentServiceResults.map((service) => (
                  <button key={service.id} type="button" className="all-service-row" onClick={() => { setShowAllServices(false); openComposer(service.id); }}>
                    <ServiceIcon service={service} size="medium" /><span><strong>{service.name}</strong><small>{service.description}</small></span><ChevronRight size={17} />
                  </button>
                ))}
                {currentServiceResults.length === 0 && <p className="no-results">No services match that search.</p>}
              </div>
            </section>
          </div>
        )}

        {overlay && (
          <div className="sheet-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setOverlay(null); }}>
            {overlay === "composer" && (
              <section className="sheet-panel composer-sheet">
                <SheetHandle onClose={() => setOverlay(null)} />
                <div className="composer-progress"><span className={composerStep >= 1 ? "current" : ""} /><span className={composerStep >= 2 ? "current" : ""} /><span className={composerStep >= 3 ? "current" : ""} /></div>
                <div className="sheet-heading composer-heading">
                  <div><p className="eyebrow">LET'S GET IT SORTED · STEP {composerStep} OF 3</p><h2>{composerStep === 1 ? "What do you need?" : composerStep === 2 ? "Where and when?" : "Review your request."}</h2><p>{composerStep === 1 ? "Choose a service and tell us what needs doing." : composerStep === 2 ? "Choose where the helper should go and your preferred time." : "Everything look right? We'll find an available helper."}</p></div>
                </div>
                <form onSubmit={composerStep === 3 ? createRequest : (event) => { event.preventDefault(); setComposerStep((step) => Math.min(3, step + 1) as ComposerStep); }}>
                  {composerStep === 1 && (
                    <div className="composer-fields">
                      <label className="field-label">Choose a service</label>
                      <div className="composer-service-grid">
                        {SERVICES.map((service) => (
                          <button type="button" key={service.id} className={draft.serviceId === service.id ? "composer-service selected" : "composer-service"} onClick={() => updateDraft("serviceId", service.id)}>
                            <ServiceIcon service={service} size="medium" /><span>{service.name}</span>{draft.serviceId === service.id && <i><Check size={11} /></i>}
                          </button>
                        ))}
                      </div>
                      <label className="field-label" htmlFor="task-description">Tell us a little more</label>
                      <textarea id="task-description" className="form-control task-textarea" value={draft.description} onChange={(event) => updateDraft("description", event.target.value)} placeholder="What needs to be done? Anything your helper should know?" required rows={3} />
                      <label className="attachment-button"><Camera size={16} /><span>{draft.attachmentName || "Add a photo (optional)"}</span><input type="file" accept="image/*" onChange={handleFileChange} /></label>
                    </div>
                  )}
                  {composerStep === 2 && (
                    <div className="composer-fields">
                      <label className="field-label" htmlFor="request-address">Service address</label>
                      <div className="map-address-picker">
                        <input id="request-address" className="form-control" value={draft.address} onChange={(event) => { updateDraft("address", event.target.value); setMapCoordinates(null); }} placeholder="Search street, house number or landmark" required />
                        <div className="map-address-actions">
                          <button className="map-address-action primary" type="button" onClick={locateCurrentPosition}><LocateFixed size={17} /> Use my current location</button>
                          <a className="map-address-action" href={"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(mapCoordinates ?? draft.address ?? demo.area)} target="_blank" rel="noreferrer"><MapPin size={16} /> Open in Google Maps <ExternalLink size={13} /></a>
                        </div>
                        <div className="map-preview">
                          <iframe title="Google Maps address preview" loading="lazy" referrerPolicy="no-referrer-when-downgrade" src={"https://www.google.com/maps?q=" + encodeURIComponent(mapCoordinates ?? draft.address ?? demo.area) + "&output=embed"} />
                        </div>
                        <p className="map-preview-caption"><MapPin size={14} /> {mapCoordinates ? "Showing the coordinates found for your current device location." : "Google Maps preview for the address you entered. Confirm the pin before submitting."}</p>
                        {mapLocationError && <p className="map-location-error" role="alert">{mapLocationError}</p>}
                      </div>
                      {demo.savedAddresses.some((address) => address.includes(demo.area)) && (
                        <div className="saved-address-choices">
                          <span>Saved in {demo.area}</span>
                          {demo.savedAddresses.filter((address) => address.includes(demo.area)).map((address) => (
                            <button type="button" key={address} className={draft.address === address ? "saved-address-chip selected" : "saved-address-chip"} onClick={() => updateDraft("address", address)}>
                              <MapPin size={12} /> {address}
                            </button>
                          ))}
                        </div>
                      )}
                      <label className="field-label" htmlFor="preferred-date">When do you need help?</label>
                      <select id="preferred-date" className="form-control" value={draft.preferredDate} onChange={(event) => updateDraft("preferredDate", event.target.value)}>
                        <option>Today</option><option>Tomorrow</option><option>This week</option><option>Choose a date later</option>
                      </select>
                      <div className="time-preference-grid">
                        {["As soon as available", "Morning", "Afternoon", "Evening"].map((window) => (
                          <button type="button" key={window} className={draft.preferredWindow === window ? "time-preference selected" : "time-preference"} onClick={() => updateDraft("preferredWindow", window)}>{window}</button>
                        ))}
                      </div>
                      {serviceFor(draft.serviceId)?.supportsRecurring && (
                        <>
                          <label className="field-label" htmlFor="repeat-schedule">Would you like this to repeat?</label>
                          <select id="repeat-schedule" className="form-control" value={draft.recurring} onChange={(event) => updateDraft("recurring", event.target.value as RequestDraft["recurring"])}>
                            <option value="Once">Just this once</option><option value="Weekly">Every week</option><option value="Every 2 weeks">Every 2 weeks</option><option value="Monthly">Every month</option>
                          </select>
                          <p className="field-hint"><RefreshCw size={13} /> Each scheduled visit is matched with a helper who is available at that time.</p>
                        </>
                      )}
                    </div>
                  )}
                  {composerStep === 3 && (
                    <div className="review-request">
                      <div className="review-service"><ServiceIcon service={serviceFor(draft.serviceId) ?? SERVICES[0]} size="large" /><div><span className="eyebrow">YOUR REQUEST</span><h3>{serviceFor(draft.serviceId)?.name}</h3><p>{draft.description}</p></div></div>
                      <div className="review-divider" />
                      <div className="review-line"><MapPin size={16} /><span><small>Service address</small><strong>{draft.address}</strong></span></div>
                      <div className="review-line"><CalendarDays size={16} /><span><small>Preferred time</small><strong>{draft.preferredDate} · {draft.preferredWindow}</strong></span></div>
                      {draft.recurring !== "Once" && <div className="review-line"><RefreshCw size={16} /><span><small>Repeat schedule</small><strong>{draft.recurring}</strong></span></div>}
                      <div className="matching-promise"><ShieldCheck size={18} /><span><strong>We'll find an available helper.</strong><small>Only approved helpers who cover {demo.area} and offer this service can be matched.</small></span></div>
                      <p className="demo-small-note">Local demo only. No real worker will be contacted and no payment will be taken.</p>
                    </div>
                  )}
                  <div className="composer-actions">
                    {composerStep > 1 && <button className="secondary-button" type="button" onClick={() => setComposerStep((step) => (step - 1) as ComposerStep)}><ArrowLeft size={16} /> Back</button>}
                    {composerStep < 3 ? (
                      <button className="primary-button" type="submit" disabled={composerStep === 1 && (!draft.serviceId || !draft.description.trim())}>{composerStep === 1 ? "Continue" : "Review request"} <ArrowRight size={16} /></button>
                    ) : (
                      <button className="primary-button" type="submit"><Sparkles size={16} /> Find my helper</button>
                    )}
                  </div>
                </form>
              </section>
            )}
            {overlay === "area" && (
              <section className="sheet-panel compact-sheet">
                <SheetHandle onClose={() => setOverlay(null)} />
                <div className="sheet-heading"><div><p className="eyebrow">YOUR NEIGHBOURHOOD</p><h2>Where do you need help?</h2><p>Choose an area to see services and helpers available in the local demo.</p></div></div>
                <div className="area-options">
                  {NEIGHBOURHOODS.map((area) => (
                    <button type="button" key={area.id} className={demo.area === area.name ? "area-option selected" : "area-option"} onClick={() => { setDemo((current) => ({ ...current, area: area.name })); setOverlay(null); }}>
                      <MapPin size={16} /><span>{area.name}, {area.state}</span>{demo.area === area.name && <Check size={16} />}
                    </button>
                  ))}
                </div>
                <p className="demo-small-note">Demo neighbourhoods only. Service coverage will be verified before launch.</p>
              </section>
            )}
            {overlay === "notifications" && (
              <section className="sheet-panel compact-sheet notifications-sheet">
                <SheetHandle onClose={() => setOverlay(null)} />
                <div className="sheet-heading"><div><p className="eyebrow">STAY IN THE LOOP</p><h2>Notifications</h2></div><button className="text-link" type="button" onClick={markNotificationsRead}>Mark all read</button></div>
                <div className="notification-list in-sheet">
                  {demo.notifications.map((item) => <NotificationRow key={item.id} item={item} onClick={() => { setDemo((current) => ({ ...current, notifications: current.notifications.map((note) => note.id === item.id ? { ...note, unread: false } : note) })); setOverlay(null); setActiveTab(item.kind === "routine" ? "routines" : item.kind === "support" ? "inbox" : "requests"); }} />)}
                </div>
              </section>
            )}
          </div>
        )}

        {toast && <div className="toast-message"><span><Check size={13} /></span>{toast}<button type="button" onClick={() => setToast("")}><X size={14} /></button></div>}
      </div>
    </div>
  );
}

function ScreenHeading({ eyebrow, title, subtitle }: { eyebrow: string; title: string; subtitle: string }) {
  return <div className="screen-heading"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p>{subtitle}</p></div>;
}

function RequestCard({ request, onClick }: { request: ServiceRequest; onClick: () => void }) {
  const service = serviceFor(request.serviceId) ?? SERVICES[0];
  const helper = helperFor(request.helperId);
  return (
    <button className="request-card" type="button" onClick={onClick}>
      <div className="request-card-top"><ServiceIcon service={service} size="medium" /><span className={`status-pill ${statusTone[request.status]}`}><i />{REQUEST_STATUS_LABELS[request.status]}</span></div>
      <h3>{request.taskTitle}</h3>
      <p className="request-card-location"><MapPin size={13} /> {request.area} <span>·</span> {request.id}</p>
      <div className="request-card-bottom"><div className="mini-helper">{helper ? <span className={`helper-avatar small ${helper.colour}`}>{helper.initials}</span> : <span className="helper-avatar small neutral"><Search size={13} /></span>}<span><strong>{helper?.name ?? (request.status === "no_helper" ? "No helper assigned" : "Matching helpers")}</strong><small>{helper ? "Assigned helper" : "We'll keep checking"}</small></span></div><ChevronRight size={18} className="card-chevron" /></div>
    </button>
  );
}

function RoutineCard({ routine, onToggle, onSkip, onDelete, onRequest }: { routine: Routine; onToggle: () => void; onSkip: () => void; onDelete: () => void; onRequest: () => void }) {
  const service = serviceFor(routine.serviceId) ?? SERVICES[0];
  return (
    <article className={routine.status === "paused" ? "routine-card paused" : "routine-card"}>
      <div className="routine-card-head"><ServiceIcon service={service} size="medium" /><span className={routine.status === "active" ? "routine-state active" : "routine-state paused-state"}><i />{routine.status === "active" ? "Active" : "Paused"}</span><button type="button" className="routine-menu" onClick={onDelete} aria-label="Remove routine"><MoreHorizontal size={19} /></button></div>
      <h3>{routine.title}</h3>
      <p className="routine-frequency"><RefreshCw size={13} /> {routine.frequency}</p>
      <div className="routine-next"><span>Next scheduled</span><strong>{routine.nextDate}</strong></div>
      <p className="routine-address"><MapPin size={13} /> {routine.address}</p>
      <div className="routine-card-actions">
        <button type="button" className="routine-primary-action" onClick={onRequest}>Request now</button>
        <button type="button" className="routine-secondary-action" onClick={onToggle}>{routine.status === "active" ? "Pause" : "Resume"}</button>
        <button type="button" className="routine-icon-action" onClick={onSkip} aria-label="Skip next occurrence"><ChevronRight size={16} /></button>
      </div>
    </article>
  );
}

function NotificationRow({ item, onClick }: { item: NotificationItem; onClick: () => void }) {
  const icon = item.kind === "routine" ? <CalendarDays size={17} /> : item.kind === "support" ? <Headphones size={17} /> : <HeartHandshake size={17} />;
  return (
    <button type="button" className={item.unread ? "notification-row unread" : "notification-row"} onClick={onClick}>
      <span className={`notification-icon ${item.kind}`}>{icon}</span>
      <span className="notification-copy"><strong>{item.title}</strong><small>{item.body}</small><time>{item.time}</time></span>
      {item.unread && <i className="unread-dot" />}
    </button>
  );
}

function PreferenceRow({ title, detail, checked, onChange }: { title: string; detail: string; checked: boolean; onChange: () => void }) {
  return <div className="preference-row"><span><strong>{title}</strong><small>{detail}</small></span><button type="button" role="switch" aria-checked={checked} className={checked ? "toggle-switch on" : "toggle-switch"} onClick={onChange}><i /></button></div>;
}

function MenuRow({ icon, title, detail, onClick }: { icon: React.ReactNode; title: string; detail: string; onClick: () => void }) {
  return <button type="button" className="menu-row" onClick={onClick}><span className="menu-row-icon">{icon}</span><span><strong>{title}</strong><small>{detail}</small></span><ChevronRight size={17} /></button>;
}

function StarRating({ rating }: { rating: number }) {
  return <span className="star-rating" role="img" aria-label={`Rated ${rating} out of 5`}>★</span>;
}

function EmptyState({ icon, title, body, action, onAction }: { icon: React.ReactNode; title: string; body: string; action: string; onAction: () => void }) {
  return <div className="empty-state"><span>{icon}</span><h3>{title}</h3><p>{body}</p><button className="primary-button compact" type="button" onClick={onAction}>{action} <ArrowRight size={15} /></button></div>;
}

function ClipboardEmpty() {
  return <span className="empty-icon"><CalendarDays size={23} /></span>;
}

function SheetHandle({ onClose }: { onClose: () => void }) {
  return <div className="sheet-handle-row"><span /><button type="button" aria-label="Close" onClick={onClose}><X size={18} /></button></div>;
}

export default App;
