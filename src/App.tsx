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
} from "lucide-react";

type ServiceCategory = "Errands" | "Household" | "Repairs";
type CategoryFilter = "All services" | ServiceCategory;

type Service = {
  id: string;
  title: string;
  description: string;
  category: ServiceCategory;
  icon: typeof ShoppingBasket;
  tone: string;
  detail: string;
};

const services: Service[] = [
  {
    id: "errands",
    title: "Errands & pickups",
    description: "Market runs, parcel collection and small everyday errands.",
    category: "Errands",
    icon: ShoppingBasket,
    tone: "peach",
    detail: "Tell us what needs buying or collecting. In a later release, you will be able to review the items and costs before confirming.",
  },
  {
    id: "waste",
    title: "Waste collection",
    description: "Arrange a convenient pickup for household waste.",
    category: "Household",
    icon: Trash2,
    tone: "green",
    detail: "Request a scheduled household waste pickup from an approved local collection partner. Service coverage will depend on your area.",
  },
  {
    id: "water",
    title: "Water delivery",
    description: "Get drinking or household water brought to your door.",
    category: "Household",
    icon: Droplets,
    tone: "blue",
    detail: "Choose the type and quantity of water you need. A local supplier can confirm availability and the final price.",
  },
  {
    id: "gas",
    title: "Cooking gas",
    description: "Request a refill or a new cylinder from a local supplier.",
    category: "Household",
    icon: Flame,
    tone: "orange",
    detail: "Find a participating gas supplier and confirm the refill size, delivery fee and total price before proceeding.",
  },
  {
    id: "laundry",
    title: "Laundry",
    description: "Arrange laundry pickup and delivery around your schedule.",
    category: "Household",
    icon: Shirt,
    tone: "purple",
    detail: "Share your pickup location and preferred time. The provider will confirm timing and pricing before a real booking is made.",
  },
  {
    id: "repairs",
    title: "Home repairs",
    description: "Find help for plumbing, electrical and appliance issues.",
    category: "Repairs",
    icon: Wrench,
    tone: "yellow",
    detail: "Describe the issue and the kind of technician you need. Any real service should include identity checks, an agreed call-out fee and clear repair terms.",
  },
  {
    id: "cleaning",
    title: "Home cleaning",
    description: "Get help with routine or one-off home cleaning.",
    category: "Household",
    icon: Sparkles,
    tone: "mint",
    detail: "Choose the type of cleaning and tell us about your space. Availability and the final quote will be confirmed before booking.",
  },
  {
    id: "moving",
    title: "Lifting & moving",
    description: "Get an extra pair of hands for bulky items and small moves.",
    category: "Errands",
    icon: Truck,
    tone: "lilac",
    detail: "Explain what needs moving, where it is going and whether stairs or special handling are involved.",
  },
];

const areas = [
  "Yaba, Lagos",
  "Surulere, Lagos",
  "Ikeja, Lagos",
  "Lekki, Lagos",
  "Maryland, Lagos",
  "Gbagada, Lagos",
  "Other area",
];

const filters: CategoryFilter[] = ["All services", "Errands", "Household", "Repairs"];

function App() {
  const [location, setLocation] = useState("Yaba, Lagos");
  const [searchTerm, setSearchTerm] = useState("");
  const [activeFilter, setActiveFilter] = useState<CategoryFilter>("All services");
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [requestOpen, setRequestOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState("");

  const filteredServices = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return services.filter((service) => {
      const matchesCategory = activeFilter === "All services" || service.category === activeFilter;
      const matchesSearch =
        !query ||
        service.title.toLowerCase().includes(query) ||
        service.description.toLowerCase().includes(query) ||
        service.category.toLowerCase().includes(query);
      return matchesCategory && matchesSearch;
    });
  }, [activeFilter, searchTerm]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const hasOpenDialog = requestOpen || accountOpen;
    if (!hasOpenDialog) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setRequestOpen(false);
        setAccountOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [requestOpen, accountOpen]);

  const scrollTo = (id: string) => {
    setMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const openRequest = (service?: Service) => {
    setSelectedService(service ?? null);
    setRequestOpen(true);
    setMenuOpen(false);
  };

  const submitRequest = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRequestOpen(false);
    setNotice("Preview only: your details were not sent and no provider has been contacted.");
  };

  const showProviderNotice = () => {
    setNotice("Helper registration will be built in a later stage of the project.");
    setMenuOpen(false);
  };

  return (
    <div className="site-shell">
      <div className="announcement">
        <span className="announcement-dot" />
        Building a more dependable way to get everyday help in your neighbourhood.
        <span className="announcement-label">Early preview</span>
      </div>

      <header className="site-header">
        <a className="brand" href="#top" aria-label="Neighbourhood Help home">
          <span className="brand-mark"><HandHelping size={21} strokeWidth={2.2} /></span>
          <span>neighbourhood<span className="brand-period">.</span></span>
        </a>

        <nav className="desktop-nav" aria-label="Main navigation">
          <button type="button" onClick={() => scrollTo("services")}>Explore services</button>
          <button type="button" onClick={() => scrollTo("how-it-works")}>How it works</button>
          <button type="button" onClick={showProviderNotice}>Become a helper</button>
        </nav>

        <div className="header-actions">
          <button className="login-button" type="button" onClick={() => setAccountOpen(true)}>Log in</button>
          <button className="button button-dark button-small" type="button" onClick={() => openRequest()}>
            Get help <ArrowRight size={15} />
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
          <button type="button" onClick={() => scrollTo("services")}>Explore services</button>
          <button type="button" onClick={() => scrollTo("how-it-works")}>How it works</button>
          <button type="button" onClick={showProviderNotice}>Become a helper</button>
          <button type="button" onClick={() => { setMenuOpen(false); setAccountOpen(true); }}>Log in</button>
          <button className="button button-dark" type="button" onClick={() => openRequest()}>Get help <ArrowRight size={16} /></button>
        </div>
      )}

      <main id="top">
        <section className="hero section-wrap">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-icon"><MapPin size={13} /></span> A little help goes a long way</div>
            <h1>Everyday help.<br /><span>Closer to home.</span></h1>
            <p className="hero-description">
              From quick errands to household essentials, find the help you need from people and businesses around your neighbourhood.
            </p>

            <div className="search-panel">
              <label className="search-location">
                <span className="field-caption">Your area</span>
                <span className="select-wrap">
                  <MapPin size={17} />
                  <select value={location} onChange={(event) => setLocation(event.target.value)} aria-label="Choose your area">
                    {areas.map((area) => <option key={area} value={area}>{area}</option>)}
                  </select>
                  <ChevronDown size={15} className="select-chevron" />
                </span>
              </label>
              <span className="search-divider" />
              <label className="search-service">
                <span className="field-caption">What do you need?</span>
                <span className="search-input-wrap">
                  <Search size={17} />
                  <input
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter") scrollTo("services"); }}
                    placeholder="Try water, errands, repairs..."
                    aria-label="Search for a service"
                  />
                </span>
              </label>
              <button className="button button-green search-button" type="button" onClick={() => scrollTo("services")}>
                Find help <ArrowRight size={16} />
              </button>
            </div>
            <div className="hero-footnote">
              <ShieldCheck size={15} />
              <span>Clear details. Confirmed prices. People you can trust.</span>
            </div>
          </div>

          <div className="hero-art" aria-label="Illustration of household tasks being organised">
            <div className="art-orbit orbit-one" />
            <div className="art-orbit orbit-two" />
            <div className="art-sun" />
            <div className="art-heading">
              <span className="art-kicker">THE SMALL THINGS, SORTED</span>
              <span className="art-heading-title">A little help<br />makes a big day.</span>
            </div>
            <div className="task-card task-card-main">
              <div className="task-card-top">
                <span className="task-icon task-icon-green"><ShoppingBasket size={19} /></span>
                <span className="task-status"><span /> Example request</span>
              </div>
              <div className="task-title">Market pickup</div>
              <div className="task-subtitle">A few things for the house</div>
              <div className="task-separator" />
              <div className="task-progress">
                <span className="progress-avatar">A</span>
                <span className="progress-copy"><strong>Request details</strong><small>Ready for a provider later</small></span>
                <span className="progress-check"><Check size={14} /></span>
              </div>
            </div>
            <div className="task-card task-card-small">
              <span className="small-card-icon"><Droplets size={18} /></span>
              <span><strong>Water delivery</strong><small>One less thing to worry about</small></span>
            </div>
            <div className="floating-note"><Sparkles size={15} /> More time for your day</div>
            <span className="art-caption">Concept illustration · Preview only</span>
          </div>
        </section>

        <section className="trust-strip section-wrap" aria-label="Product principles">
          <div><ShieldCheck size={18} /><span>People-first service</span></div>
          <div><Clock3 size={18} /><span>Convenient scheduling</span></div>
          <div><Check size={18} /><span>Know the details upfront</span></div>
        </section>

        <section className="services-section section-wrap" id="services">
          <div className="section-heading">
            <div>
              <div className="eyebrow eyebrow-muted">HELP FOR REAL LIFE</div>
              <h2>What can we help<br className="mobile-break" /> you take care of?</h2>
              <p>Start with the everyday things that take up your time.</p>
            </div>
            <div className="heading-aside">
              <span className="area-pill"><MapPin size={14} /> {location}</span>
              <span className="area-note">Area selected for this preview</span>
            </div>
          </div>

          <div className="filter-row" role="group" aria-label="Filter services by category">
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

          {filteredServices.length > 0 ? (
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
                      Explore service <ArrowRight size={15} />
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
          <p className="preview-caption">Service options shown are part of the product preview. Live availability will be added after provider onboarding.</p>
        </section>

        <section className="how-section" id="how-it-works">
          <div className="section-wrap how-inner">
            <div className="how-intro">
              <div className="eyebrow eyebrow-light">SIMPLE BY DESIGN</div>
              <h2>Getting help<br />should feel easy.</h2>
              <p>We are designing a simpler way to ask for help, understand what happens next and get on with your day.</p>
              <button className="button button-light" type="button" onClick={() => openRequest()}>
                Make a sample request <ArrowRight size={16} />
              </button>
            </div>
            <div className="steps">
              <div className="step">
                <span className="step-number">01</span>
                <div className="step-icon"><Search size={20} /></div>
                <h3>Choose what you need</h3>
                <p>Pick a service and tell us a little about the task.</p>
              </div>
              <div className="step">
                <span className="step-number">02</span>
                <div className="step-icon"><HandHelping size={20} /></div>
                <h3>Review the details</h3>
                <p>See the provider, timing and full cost before confirming.</p>
              </div>
              <div className="step">
                <span className="step-number">03</span>
                <div className="step-icon"><Check size={20} /></div>
                <h3>Get it taken care of</h3>
                <p>Track the request and confirm when the task is complete.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="trust-section section-wrap">
          <div className="trust-illustration">
            <div className="trust-blob" />
            <div className="trust-shield"><ShieldCheck size={55} strokeWidth={1.5} /></div>
            <div className="trust-sticker sticker-top">People first</div>
            <div className="trust-sticker sticker-bottom">Trust is essential</div>
          </div>
          <div className="trust-copy">
            <div className="eyebrow eyebrow-muted">BUILT AROUND TRUST</div>
            <h2>Good help starts<br />with feeling safe.</h2>
            <p>Trust cannot be an afterthought. Before real bookings begin, the platform will need clear provider checks, transparent pricing, task records and a way to report problems.</p>
            <div className="trust-points">
              <span><Check size={16} /> Provider identity checks</span>
              <span><Check size={16} /> Clear prices before confirmation</span>
              <span><Check size={16} /> Support when something goes wrong</span>
            </div>
            <span className="coming-note">These safeguards are planned product requirements, not active services yet.</span>
          </div>
        </section>

        <section className="final-cta section-wrap">
          <div className="cta-content">
            <span className="cta-spark"><Sparkles size={18} /></span>
            <h2>Make room for the<br />things that matter.</h2>
            <p>Tell us what you need help with. This preview lets you explore the experience before live services launch.</p>
            <button className="button button-dark" type="button" onClick={() => openRequest()}>
              Try a sample request <ArrowRight size={16} />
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
            <div><span className="footer-title">Get involved</span><button type="button" onClick={showProviderNotice}>Become a helper</button><button type="button" onClick={() => setAccountOpen(true)}>Your account</button></div>
            <div><span className="footer-title">The project</span><span className="footer-static">Early product preview</span><span className="footer-static">Made for local communities</span></div>
          </div>
        </div>
        <div className="footer-bottom section-wrap">
          <span>© 2026 Neighbourhood Help. Product preview.</span>
          <span>Designed around everyday life in Nigeria.</span>
        </div>
      </footer>

      {requestOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setRequestOpen(false); }}>
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="request-title">
            <button className="modal-close" type="button" aria-label="Close request form" onClick={() => setRequestOpen(false)}><X size={20} /></button>
            <div className="modal-icon"><HandHelping size={22} /></div>
            <div className="eyebrow eyebrow-muted">SAMPLE REQUEST</div>
            <h2 id="request-title">{selectedService ? "Tell us what you need." : "What can we help with?"}</h2>
            <p className="modal-intro">Explore the request flow. This is a frontend demo, so your details will not be sent to anyone.</p>
            <form className="request-form" onSubmit={submitRequest}>
              <label>
                Service
                <select defaultValue={selectedService?.id ?? ""} required>
                  <option value="" disabled>Choose a service</option>
                  {services.map((service) => <option key={service.id} value={service.id}>{service.title}</option>)}
                </select>
              </label>
              <label>
                Your area
                <select value={location} onChange={(event) => setLocation(event.target.value)}>
                  {areas.map((area) => <option key={area} value={area}>{area}</option>)}
                </select>
              </label>
              <label>
                Briefly describe the task
                <textarea required rows={3} placeholder="Tell us what you need help with..." />
              </label>
              <div className="form-two-col">
                <label>
                  Your name
                  <input required placeholder="Name" />
                </label>
                <label>
                  Phone number
                  <input required type="tel" inputMode="tel" placeholder="080..." />
                </label>
              </div>
              <div className="form-notice"><ShieldCheck size={15} /> Demo only. No booking, payment or provider assignment takes place.</div>
              <button className="button button-green modal-submit" type="submit">Preview request <ArrowRight size={16} /></button>
            </form>
          </section>
        </div>
      )}

      {accountOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAccountOpen(false); }}>
          <section className="modal-card account-modal" role="dialog" aria-modal="true" aria-labelledby="account-title">
            <button className="modal-close" type="button" aria-label="Close account dialog" onClick={() => setAccountOpen(false)}><X size={20} /></button>
            <div className="modal-icon"><HandHelping size={22} /></div>
            <div className="eyebrow eyebrow-muted">ACCOUNT ACCESS</div>
            <h2 id="account-title">Your account is coming later.</h2>
            <p className="modal-intro">We're building the customer experience first. Secure sign-in, profiles and saved addresses will be added when the backend is ready.</p>
            <div className="account-checklist">
              <span><Check size={16} /> Customer accounts</span>
              <span><Check size={16} /> Saved locations</span>
              <span><Check size={16} /> Request history</span>
            </div>
            <button className="button button-dark modal-submit" type="button" onClick={() => setAccountOpen(false)}>Back to preview</button>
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