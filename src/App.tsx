import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  Check,
  ChevronDown,
  Clock3,
  Droplets,
  Flame,
  HandHelping,
  MapPin,
  Menu,
  Search,
  ShieldCheck,
  Shirt,
  ShoppingBasket,
  Sparkles,
  Trash2,
  Truck,
  Wrench,
  X,
  MessageCircle,
  CalendarDays,
  BadgeCheck,
  LockKeyhole,
  UserRoundCheck,
} from "lucide-react";

type Category = "Errands" | "Household" | "Repairs";
type Filter = "All services" | Category;
type ModalKind = "request" | "account" | "helper" | "support" | null;
type Schedule = "Once" | "Weekly" | "Every 2 weeks" | "Monthly";

type Service = {
  id: string;
  title: string;
  description: string;
  category: Category;
  icon: typeof ShoppingBasket;
  tone: string;
};

const services: Service[] = [
  { id: "errands", title: "Errands & pickups", description: "Market runs, parcel collection and everyday pickups.", category: "Errands", icon: ShoppingBasket, tone: "peach" },
  { id: "waste", title: "Waste collection", description: "Arrange regular or one-off household waste collection.", category: "Household", icon: Trash2, tone: "green" },
  { id: "water", title: "Water delivery", description: "Request drinking or household water from a local supplier.", category: "Household", icon: Droplets, tone: "blue" },
  { id: "gas", title: "Cooking gas", description: "Request a cylinder refill or a new gas supply.", category: "Household", icon: Flame, tone: "orange" },
  { id: "laundry", title: "Laundry", description: "Arrange laundry pickup and delivery around your routine.", category: "Household", icon: Shirt, tone: "purple" },
  { id: "repairs", title: "Home repairs", description: "Get help with plumbing, electrical and appliance issues.", category: "Repairs", icon: Wrench, tone: "yellow" },
  { id: "cleaning", title: "Home cleaning", description: "Book routine or one-off help with cleaning.", category: "Household", icon: Sparkles, tone: "mint" },
  { id: "moving", title: "Lifting & moving", description: "Find an extra pair of hands for bulky items and small moves.", category: "Errands", icon: Truck, tone: "lilac" },
];

const areas = [
  "Choose your neighbourhood",
  "Yaba, Lagos",
  "Surulere, Lagos",
  "Ikeja, Lagos",
  "Lekki, Lagos",
  "Maryland, Lagos",
  "Gbagada, Lagos",
  "Other area",
];

const filters: Filter[] = ["All services", "Errands", "Household", "Repairs"];

function App() {
  const [location, setLocation] = useState(areas[0]);
  const [searchTerm, setSearchTerm] = useState("");
  const [activeFilter, setActiveFilter] = useState<Filter>("All services");
  const [modal, setModal] = useState<ModalKind>(null);
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [schedule, setSchedule] = useState<Schedule>("Once");
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState("");

  const filteredServices = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return services.filter((service) => {
      const categoryMatch = activeFilter === "All services" || service.category === activeFilter;
      const queryMatch =
        !query ||
        service.title.toLowerCase().includes(query) ||
        service.description.toLowerCase().includes(query) ||
        service.category.toLowerCase().includes(query);
      return categoryMatch && queryMatch;
    });
  }, [activeFilter, searchTerm]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!modal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setModal(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modal]);

  const selectedService = services.find((service) => service.id === selectedServiceId);

  const scrollTo = (id: string) => {
    setMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const openRequest = (service?: Service) => {
    setSelectedServiceId(service?.id ?? "");
    setSchedule("Once");
    setModal("request");
    setMenuOpen(false);
  };

  const submitRequest = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setModal(null);
    setNotice(
      "Preview only: your request was not sent. In the live platform, matching will look for an available, approved helper in your area.",
    );
  };

  const notifyPreview = (message: string) => {
    setNotice(message);
    setMenuOpen(false);
  };

  return (
    <div className="site-shell">
      <div className="announcement">
        <span className="announcement-dot" />
        Everyday help from people around your neighbourhood.
        <span className="announcement-label">Product preview</span>
      </div>

      <header className="site-header">
        <a className="brand" href="#top" aria-label="Neighbourhood home">
          <span className="brand-mark"><HandHelping size={21} strokeWidth={2.2} /></span>
          <span>neighbourhood<span className="brand-period">.</span></span>
        </a>

        <nav className="desktop-nav" aria-label="Main navigation">
          <button type="button" onClick={() => scrollTo("services")}>Services</button>
          <button type="button" onClick={() => scrollTo("how-it-works")}>How it works</button>
          <button type="button" onClick={() => scrollTo("trust")}>Trust & safety</button>
        </nav>

        <div className="header-actions">
          <button className="login-button" type="button" onClick={() => setModal("account")}>Log in</button>
          <button className="button button-dark button-small" type="button" onClick={() => openRequest()}>
            Find me a helper <ArrowRight size={15} />
          </button>
        </div>

        <button
          className="mobile-menu-button"
          type="button"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </header>

      {menuOpen && (
        <div className="mobile-nav">
          <button type="button" onClick={() => scrollTo("services")}>Services</button>
          <button type="button" onClick={() => scrollTo("how-it-works")}>How it works</button>
          <button type="button" onClick={() => scrollTo("trust")}>Trust & safety</button>
          <button type="button" onClick={() => { setMenuOpen(false); setModal("account"); }}>Log in</button>
          <button className="button button-dark" type="button" onClick={() => openRequest()}>Find me a helper <ArrowRight size={16} /></button>
        </div>
      )}

      <main id="top">
        <section className="hero section-wrap">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-icon"><MapPin size={13} /></span> Help, without the runaround</div>
            <h1>Everyday help.<br /><span>Closer to home.</span></h1>
            <p className="hero-description">
              Need an errand handled, something delivered or a problem fixed? Tell us what you need. We'll find an available, verified helper around you.
            </p>

            <div className="search-panel">
              <label className="search-location">
                <span className="field-caption">Your neighbourhood</span>
                <span className="select-wrap">
                  <MapPin size={17} />
                  <select value={location} onChange={(event) => setLocation(event.target.value)} aria-label="Choose your neighbourhood">
                    {areas.map((area) => <option key={area} value={area}>{area}</option>)}
                  </select>
                  <ChevronDown size={15} className="select-chevron" />
                </span>
              </label>
              <span className="search-divider" />
              <label className="search-service">
                <span className="field-caption">What do you need help with?</span>
                <span className="search-input-wrap">
                  <Search size={17} />
                  <input
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter") scrollTo("services"); }}
                    placeholder="Try errands, water, repairs..."
                    aria-label="Search for a service"
                  />
                </span>
              </label>
              <button className="button button-green search-button" type="button" onClick={() => scrollTo("services")}>
                Explore <ArrowRight size={16} />
              </button>
            </div>
            <div className="hero-footnote">
              <ShieldCheck size={15} />
              <span>We find the helper. You don't have to search through listings.</span>
            </div>
          </div>

          <div className="hero-art" aria-label="Illustration of neighbourhood help requests">
            <div className="art-orbit orbit-one" />
            <div className="art-orbit orbit-two" />
            <div className="art-sun" />
            <div className="art-heading">
              <span className="art-kicker">THE SMALL THINGS, SORTED</span>
              <span className="art-heading-title">More time for<br />your day.</span>
            </div>
            <div className="task-card task-card-main">
              <div className="task-card-top">
                <span className="task-icon task-icon-green"><HandHelping size={19} /></span>
                <span className="task-status"><span /> Example request</span>
              </div>
              <div className="task-title">Find a nearby helper</div>
              <div className="task-subtitle">One request. We handle the matching.</div>
              <div className="task-separator" />
              <div className="task-progress">
                <span className="progress-avatar"><Check size={14} /></span>
                <span className="progress-copy"><strong>Automatic matching</strong><small>Approved helpers only</small></span>
                <span className="progress-check"><Check size={14} /></span>
              </div>
            </div>
            <div className="task-card task-card-small">
              <span className="small-card-icon"><Droplets size={18} /></span>
              <span><strong>Water delivery</strong><small>Can be scheduled to repeat</small></span>
            </div>
            <div className="floating-note"><ShieldCheck size={15} /> Verified helper network</div>
            <span className="art-caption">Concept illustration · Preview only</span>
          </div>
        </section>

        <section className="trust-strip section-wrap" aria-label="Platform principles">
          <div><UserRoundCheck size={18} /><span>Approved helpers</span></div>
          <div><HandHelping size={18} /><span>Automatic matching</span></div>
          <div><LockKeyhole size={18} /><span>Completion-code protection</span></div>
        </section>

        <section className="services-section section-wrap" id="services">
          <div className="section-heading">
            <div>
              <div className="eyebrow eyebrow-muted">EVERYDAY SERVICES</div>
              <h2>What do you need<br className="mobile-break" /> taken care of?</h2>
              <p>Choose a service. We'll take care of finding the right available helper.</p>
            </div>
            <div className="heading-aside">
              <span className="area-pill"><MapPin size={14} /> {location === areas[0] ? "Choose your area" : location}</span>
              <span className="area-note">Your selected neighbourhood</span>
            </div>
          </div>

          <div className="filter-row" role="group" aria-label="Filter services">
            {filters.map((filter) => (
              <button
                type="button"
                key={filter}
                className={activeFilter === filter ? "filter-chip active" : "filter-chip"}
                onClick={() => setActiveFilter(filter)}
                aria-pressed={activeFilter === filter}
              >
                {filter}
              </button>
            ))}
          </div>

          {filteredServices.length ? (
            <div className="service-grid">
              {filteredServices.map((service) => {
                const Icon = service.icon;
                return (
                  <article className="service-card" key={service.id}>
                    <div className={"service-icon " + service.tone}><Icon size={21} strokeWidth={1.9} /></div>
                    <div className="service-card-content">
                      <div className="service-category">{service.category}</div>
                      <h3>{service.title}</h3>
                      <p>{service.description}</p>
                    </div>
                    <button className="service-link" type="button" onClick={() => openRequest(service)}>
                      Request this service <ArrowRight size={15} />
                    </button>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="empty-state">
              <Search size={23} />
              <h3>No matching services yet</h3>
              <p>Try another search or choose a different category.</p>
              <button type="button" className="text-button" onClick={() => { setSearchTerm(""); setActiveFilter("All services"); }}>Clear filters</button>
            </div>
          )}
          <p className="preview-caption">This is a product preview. Live helper matching will be connected after the provider and backend systems are ready.</p>
        </section>

        <section className="how-section" id="how-it-works">
          <div className="section-wrap how-inner">
            <div className="how-intro">
              <div className="eyebrow eyebrow-light">A SIMPLE REQUEST FLOW</div>
              <h2>You ask.<br />We find the help.</h2>
              <p>No browsing endless profiles or contacting several people. The platform handles the matching process for you.</p>
              <button className="button button-light" type="button" onClick={() => openRequest()}>
                Make a sample request <ArrowRight size={16} />
              </button>
            </div>
            <div className="steps">
              <div className="step">
                <span className="step-number">01</span>
                <div className="step-icon"><Search size={20} /></div>
                <h3>Send your request</h3>
                <p>Choose a service, describe the task and select your neighbourhood.</p>
              </div>
              <div className="step">
                <span className="step-number">02</span>
                <div className="step-icon"><UserRoundCheck size={20} /></div>
                <h3>We match a helper</h3>
                <p>The platform checks approved helpers who are available and serve your area.</p>
              </div>
              <div className="step">
                <span className="step-number">03</span>
                <div className="step-icon"><LockKeyhole size={20} /></div>
                <h3>Confirm completion</h3>
                <p>After the work is done, you share your one-time code to confirm completion.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="feature-band section-wrap">
          <div className="feature-band-heading">
            <div className="eyebrow eyebrow-muted">DESIGNED FOR REAL LIFE</div>
            <h2>Not just a list of service providers.</h2>
            <p>Neighbourhood Help is designed to coordinate the whole task, from finding help to confirming the work is complete.</p>
          </div>
          <div className="feature-grid">
            <article className="feature-item">
              <span className="feature-icon"><UserRoundCheck size={20} /></span>
              <h3>Automatic helper matching</h3>
              <p>Match by service, neighbourhood, approval status, availability and capacity. The customer makes one request.</p>
            </article>
            <article className="feature-item">
              <span className="feature-icon"><BadgeCheck size={20} /></span>
              <h3>Neighbourhood verification</h3>
              <p>Helper profiles go through photo and identity checks, phone verification and service-area review before approval.</p>
            </article>
            <article className="feature-item">
              <span className="feature-icon"><LockKeyhole size={20} /></span>
              <h3>Completion-code protection</h3>
              <p>A one-time code confirms the job is complete. The helper cannot complete the task in the system without it.</p>
            </article>
            <article className="feature-item">
              <span className="feature-icon"><CalendarDays size={20} /></span>
              <h3>Repeat a service</h3>
              <p>Set waste collection, water, laundry or cleaning to repeat. Pause or change the schedule when life changes.</p>
            </article>
            <article className="feature-item">
              <span className="feature-icon"><MessageCircle size={20} /></span>
              <h3>One support channel</h3>
              <p>Questions, complaints and disputes stay connected to the request instead of being scattered across contacts.</p>
            </article>
            <article className="feature-item">
              <span className="feature-icon"><ShieldCheck size={20} /></span>
              <h3>Clear accountability</h3>
              <p>Keep the request history, helper assignment, task updates and completion confirmation together.</p>
            </article>
          </div>
          <p className="preview-caption">These are the product requirements being designed. Verification, assignment, payment protection and support are not active in this frontend preview.</p>
        </section>

        <section className="trust-section section-wrap" id="trust">
          <div className="trust-illustration">
            <div className="trust-blob" />
            <div className="trust-shield"><ShieldCheck size={55} strokeWidth={1.5} /></div>
            <div className="trust-sticker sticker-top">Photo checked</div>
            <div className="trust-sticker sticker-bottom">Identity reviewed</div>
          </div>
          <div className="trust-copy">
            <div className="eyebrow eyebrow-muted">TRUST BEFORE ACCESS</div>
            <h2>Every helper earns<br />their place here.</h2>
            <p>People should not become bookable simply by creating an account. A helper must pass the platform's checks and be approved before receiving customer requests.</p>
            <div className="trust-points">
              <span><Check size={16} /> Profile photo and live selfie verification</span>
              <span><Check size={16} /> Identity and phone-number checks</span>
              <span><Check size={16} /> Neighbourhood and service-area review</span>
              <span><Check size={16} /> Extra skill checks for specialist work</span>
            </div>
            <span className="coming-note">Verification steps are planned controls; they must be implemented and audited before helpers go live.</span>
          </div>
        </section>

        <section className="repeat-section section-wrap">
          <div className="repeat-copy">
            <div className="eyebrow eyebrow-muted">YOUR ROUTINE, ON AUTOPILOT</div>
            <h2>Need it again next week?</h2>
            <p>Set up a recurring service once. The platform creates the next request on your schedule and checks for an available approved helper each time.</p>
            <div className="repeat-tags">
              <span><CalendarDays size={14} /> Weekly</span>
              <span><CalendarDays size={14} /> Every 2 weeks</span>
              <span><CalendarDays size={14} /> Monthly</span>
            </div>
          </div>
          <div className="repeat-card">
            <div className="repeat-card-top"><span className="repeat-mini-icon"><Trash2 size={18} /></span><span className="repeat-active">Recurring request concept</span></div>
            <h3>Household waste collection</h3>
            <p>Repeat this service on your chosen schedule.</p>
            <div className="repeat-calendar">
              <span>MON</span><span>TUE</span><span>WED</span><span>THU</span><span>FRI</span><span>SAT</span><span>SUN</span>
              <b>1</b><b>2</b><b>3</b><b>4</b><b>5</b><b className="repeat-day">6</b><b>7</b>
            </div>
            <span className="repeat-footnote">Example schedule · Not a live booking</span>
          </div>
        </section>

        <section className="support-section section-wrap">
          <div className="support-card">
            <div className="support-icon"><MessageCircle size={24} /></div>
            <div className="support-copy">
              <div className="eyebrow eyebrow-muted">ONE PLACE TO GET HELP</div>
              <h2>Need us? Talk to one support team.</h2>
              <p>Every task should have a clear support route for questions, missed visits, safety concerns and disputes. Your request history stays attached to the conversation.</p>
            </div>
            <button className="button button-dark" type="button" onClick={() => setModal("support")}>How support will work <ArrowRight size={16} /></button>
          </div>
        </section>

        <section className="final-cta section-wrap">
          <div className="cta-content">
            <span className="cta-spark"><Sparkles size={18} /></span>
            <h2>Leave the small tasks<br />to us.</h2>
            <p>Tell us what you need. The platform is being built to find the right available helper for you.</p>
            <button className="button button-dark" type="button" onClick={() => openRequest()}>
              Find me a helper <ArrowRight size={16} />
            </button>
          </div>
          <div className="cta-decoration" aria-hidden="true">
            <div className="cta-ring ring-a" />
            <div className="cta-ring ring-b" />
            <div className="cta-arrow"><ArrowDownRight size={52} strokeWidth={1.2} /></div>
            <span className="cta-decoration-dot dot-a" />
            <span className="cta-decoration-dot dot-b" />
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="footer-main section-wrap">
          <div className="footer-brand">
            <a className="brand brand-footer" href="#top">
              <span className="brand-mark"><HandHelping size={20} /></span>
              <span>neighbourhood<span className="brand-period">.</span></span>
            </a>
            <p>Everyday help, closer to home.</p>
          </div>
          <div className="footer-links">
            <div><span className="footer-title">Explore</span><button type="button" onClick={() => scrollTo("services")}>Services</button><button type="button" onClick={() => scrollTo("how-it-works")}>How it works</button></div>
            <div><span className="footer-title">Get involved</span><button type="button" onClick={() => setModal("helper")}>Become a helper</button><button type="button" onClick={() => setModal("account")}>Your account</button></div>
            <div><span className="footer-title">Support</span><button type="button" onClick={() => setModal("support")}>Help centre</button><span className="footer-static">Product preview</span></div>
          </div>
        </div>
        <div className="footer-bottom section-wrap">
          <span>© 2026 Neighbourhood Help. Product preview.</span>
          <span>Designed around everyday life in Nigeria.</span>
        </div>
      </footer>

      {modal && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null); }}>
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
            <button className="modal-close" type="button" aria-label="Close dialog" onClick={() => setModal(null)}><X size={20} /></button>
            {modal === "request" && (
              <>
                <div className="modal-icon"><HandHelping size={22} /></div>
                <div className="eyebrow eyebrow-muted">REQUEST HELP</div>
                <h2 id="modal-title">Tell us what you need.</h2>
                <p className="modal-intro">You'll make one request. In the live platform, we'll search for an approved helper who is available in your neighbourhood.</p>
                <form className="request-form" onSubmit={submitRequest}>
                  <label>
                    What do you need?
                    <select value={selectedServiceId} onChange={(event) => setSelectedServiceId(event.target.value)} required>
                      <option value="" disabled>Choose a service</option>
                      {services.map((service) => <option key={service.id} value={service.id}>{service.title}</option>)}
                    </select>
                  </label>
                  <label>
                    Your neighbourhood
                    <select value={location} onChange={(event) => setLocation(event.target.value)} required>
                      {areas.map((area) => <option key={area} value={area}>{area}</option>)}
                    </select>
                  </label>
                  <label>
                    Describe the task
                    <textarea required rows={3} placeholder="Tell us what needs to be done..." />
                  </label>
                  <label>
                    When should this service repeat?
                    <select value={schedule} onChange={(event) => setSchedule(event.target.value as Schedule)}>
                      <option value="Once">Just once</option>
                      <option value="Weekly">Every week</option>
                      <option value="Every 2 weeks">Every 2 weeks</option>
                      <option value="Monthly">Every month</option>
                    </select>
                  </label>
                  <div className="form-two-col">
                    <label>Your name<input required placeholder="Your name" /></label>
                    <label>Phone number<input required type="tel" inputMode="tel" placeholder="080..." /></label>
                  </div>
                  <div className="form-notice"><ShieldCheck size={15} /> Preview only. No helper is contacted and no booking or payment is created.</div>
                  <button className="button button-green modal-submit" type="submit">Preview my request <ArrowRight size={16} /></button>
                </form>
              </>
            )}

            {modal === "account" && (
              <>
                <div className="modal-icon"><HandHelping size={22} /></div>
                <div className="eyebrow eyebrow-muted">CUSTOMER ACCOUNT</div>
                <h2 id="modal-title">Accounts are coming later.</h2>
                <p className="modal-intro">Secure sign-in, saved addresses, request history and recurring-service controls will be connected when the backend is ready.</p>
                <div className="account-checklist">
                  <span><Check size={16} /> Saved neighbourhoods</span>
                  <span><Check size={16} /> Active and previous requests</span>
                  <span><Check size={16} /> Recurring service schedules</span>
                </div>
                <button className="button button-dark modal-submit" type="button" onClick={() => setModal(null)}>Back to website</button>
              </>
            )}

            {modal === "helper" && (
              <>
                <div className="modal-icon"><UserRoundCheck size={22} /></div>
                <div className="eyebrow eyebrow-muted">HELPER ONBOARDING</div>
                <h2 id="modal-title">Become a neighbourhood helper.</h2>
                <p className="modal-intro">Helpers will only receive requests after the platform has reviewed their identity, profile photo, phone number, service skills and operating area.</p>
                <div className="account-checklist">
                  <span><Check size={16} /> Create a profile and add a clear photo</span>
                  <span><Check size={16} /> Complete identity and selfie checks</span>
                  <span><Check size={16} /> Select services and neighbourhoods</span>
                  <span><Check size={16} /> Pass platform review before activation</span>
                </div>
                <div className="form-notice"><ShieldCheck size={15} /> Helper registration and verification are not live in this preview.</div>
                <button className="button button-dark modal-submit" type="button" onClick={() => setModal(null)}>Close</button>
              </>
            )}

            {modal === "support" && (
              <>
                <div className="modal-icon"><MessageCircle size={22} /></div>
                <div className="eyebrow eyebrow-muted">ONE SUPPORT CHANNEL</div>
                <h2 id="modal-title">Help stays connected to your request.</h2>
                <p className="modal-intro">In the live platform, customers will be able to open one support conversation from a booking. The support team can see the task history and help with issues without asking customers to start over elsewhere.</p>
                <div className="account-checklist">
                  <span><Check size={16} /> Ask a question about an active request</span>
                  <span><Check size={16} /> Report a safety or service issue</span>
                  <span><Check size={16} /> Submit evidence for a dispute</span>
                  <span><Check size={16} /> Track the support outcome</span>
                </div>
                <div className="form-notice"><MessageCircle size={15} /> This support centre is a design preview; messages are not transmitted yet.</div>
                <button className="button button-dark modal-submit" type="button" onClick={() => setModal(null)}>Close</button>
              </>
            )}
          </section>
        </div>
      )}

      {notice && (
        <div className="toast" role="status">
          <span className="toast-check"><Check size={15} /></span>
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setNotice("")}><X size={16} /></button>
        </div>
      )}
    </div>
  );
}

export default App;
