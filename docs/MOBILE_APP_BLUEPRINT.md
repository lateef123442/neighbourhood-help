# Neighbourhood Help — Mobile Product Blueprint

## Product definition

Neighbourhood Help is a mobile-first web application for requesting dependable help with ordinary household and neighbourhood tasks. The customer describes the need once. The platform finds and assigns an eligible helper in the selected service area.

It is not designed as a public directory where customers browse profiles, compare offers or negotiate with several workers.

## Product distinction

The product is differentiated by its operating model, not by claiming that no Nigerian app offers household services:

- Neighbourhood-routed helper responses: one customer request is delivered to eligible, available helpers; helpers can accept or decline, and the customer does not solicit bids or negotiate.
- Controlled helper network: registration does not automatically grant access to customer jobs. Approval, identity/photo checks, service capability and service-area coverage gate eligibility.
- Job lifecycle accountability: assignment, job updates, one-time customer completion code, completion record and payment-release event belong to the same request.
- Recurring household routines: recurring schedules create a fresh request each cycle and run the normal availability/matching process.
- One support record: customer support conversations, attachments and dispute evidence remain attached to the relevant request.

Market patterns reviewed:
- Queek presents local everyday categories such as food, groceries, gas, laundry and bills.
- Hustown and Tasker emphasise posting tasks and receiving provider offers.
- Taska describes verified taskers and escrow/proof-of-completion safeguards.
- TaskRabbit's service flow uses short, contextual questions to understand the job before it is submitted.

References:
- https://usequeek.com/ng/download
- https://hustown.com/
- https://tasker.ng/
- https://taska.com.ng/
- https://www.bighuman.com/work/taskrabbit

These are reference points, not proof that every local service category or business model is viable in every Nigerian neighbourhood.

## Customer information architecture

The app uses five persistent bottom-navigation destinations:

1. **Home** — greeting, neighbourhood, single-tap request, service shortcuts, active request, recurring routine reminder and trust cues.
2. **Requests** — active, awaiting completion and past requests; each opens a full request timeline.
3. **Routines** — recurring waste, water, laundry and cleaning schedules; pause, resume, edit and skip the next occurrence.
4. **Inbox** — one support entry point with request-linked conversations and notifications.
5. **You** — profile, saved addresses, safety and verification explanation, notification preferences and account settings.

A service discovery sheet/list and multi-step request composer are reachable from Home and service shortcuts.

## Core journeys

### A. First visit and home

- Show a calm, focused mobile home, not a marketing landing page.
- Make the main action obvious: "What do you need help with?"
- Keep the selected neighbourhood visible and editable.
- Show familiar everyday tasks first.
- Give a short explanation of automatic matching and why only approved helpers receive requests.

### B. Create a request

1. Select a service.
2. Describe what needs doing; optionally add a photo (local preview only).
3. Confirm the service location/address and preferred day/window.
4. Choose one-off or recurring schedule where supported.
5. Review the request and submit.

Do not display estimated helper prices or an estimated arrival time during request creation or matching. Do not display a provider bid list.

For a real payment, the amount that will actually be charged must still be disclosed and accepted before payment is authorised. Hiding an estimate must never become hiding the final charge.

### C. Helper request routing and acceptance

Eligibility must be evaluated server-side in the eventual backend. A helper must be:
- Approved and not suspended.
- Identity and photo checks passed, with required evidence current.
- Enabled for the requested service.
- Active in the customer's selected service area.
- Marked available and below configured capacity.

An eligible-helper rank can use service fit, service-area proximity, completed-job quality, cancellations and workload. Offer one request at a time with an expiry, then try the next eligible helper. Use a transactional assignment so two helpers cannot accept the same request.

The prototype uses deterministic local demo data and a local matching function. It must be visibly marked as demo data and must never claim that a real worker has been contacted.

### D. Assigned request and completion

Request lifecycle:
- draft
- matching
- assigned
- helper_en_route
- in_progress
- awaiting_customer_confirmation
- completed
- cancelled
- support_open

The customer can view assigned helper details once assigned. Internal matching scores and other providers' private details remain hidden.

When work is ready for customer confirmation, the customer sees a one-time completion code. The helper must not see the code before the customer gives it to them. A production backend must validate it securely, bind it to the request, enforce expiry and attempt limits, prevent replay, and atomically record completion before initiating payment release. The frontend alone must never decide that money is released.

### E. Recurring household routines

A routine is a schedule template, not a permanently booked worker. When due, it creates a new request and runs matching again. Customers can pause, resume, skip next occurrence, edit or cancel. If no helper is available, the occurrence must remain unresolved and the customer must be notified rather than marked fulfilled.

### F. Support

Each request can open a support conversation with category, messages, attachments, case status and staff updates. Inbox is the one customer-facing support entrance. The same support thread stays linked to the request.

## Helper workspace

The helper interface is a separate role-protected app area, not an extra customer tab. The local demo includes:
- Helper welcome, sign-in preview and a three-step application journey.
- Contact details, service selection, neighbourhood coverage and local-only document selection.
- Review-pending screen; pending or unchecked profiles cannot receive jobs.
- Helper home with online/offline status, new request count and active job count.
- Incoming request detail with task description, address, service area and preferred time.
- Accept or decline actions; accepting changes the same customer request from matching to assigned.
- Assigned jobs, on-the-way, arrived/in-progress and work-complete updates.
- Earnings placeholder, performance summary, service areas and profile selection.

The request feed is shared only in the browser demo. Real-time push delivery, authentication, provider records, concurrency-safe assignment, secure document verification, payment settlement and payouts require backend services. The helper never sees the customer's completion code.

## Local prototype scope

No backend is connected in this milestone. Seeded demo data provides:
- A Lagos customer profile and several saved neighbourhood addresses.
- Multiple service categories and specific services.
- Several sample helpers with fictional profiles, skills, approved/pending verification states, coverage areas and availability.
- Multiple requests across different lifecycle states.
- Recurring household routines.
- Request-linked support conversations and notifications.

All mutations are local to the browser (localStorage). A reset-demo action restores the seed state. The app must state this clearly in the profile/about section.

## Planned frontend structure

- `src/app/types.ts` — shared domain types and request states.
- `src/data/demoData.ts` — fictional service, customer, helper, request, routine and support seed data.
- `src/lib/demoStore.ts` — safe localStorage persistence and reset.
- `src/lib/matching.ts` — deterministic local-only eligibility and ranking.
- `src/components/` — reusable app shell, bottom navigation, icon/avatar, badges, sheets and form controls.
- `src/screens/` — Home, Requests, Request detail, Routines, Inbox and Profile.
- `src/App.tsx` — view routing and orchestration.

Keep the state model independent of the persistence implementation so a real API can replace the local store later.

## Mobile design direction

- iPhone-first viewport, 390px design baseline, safe-area insets and a persistent bottom tab bar.
- On larger browser widths, centre the app in a restrained mobile canvas rather than stretching every card across a desktop monitor.
- Warm off-white canvas, deep forest ink, fresh acid-lime action colour, restrained coral/amber state accents.
- Large readable type, strong typographic hierarchy, deliberate whitespace, generous tap targets.
- Use motion for screen transitions, bottom sheets, request progress and completion states; respect reduced-motion preferences.
- Use a cohesive icon system and real interface content rather than generic stock dashboards, excessive gradients or decorative metrics.

## Quality and safety rules

- Demo profiles, reviews, task updates and helper matches are fictional sample data.
- Do not represent a sample verification badge as a real identity check.
- Do not collect, store or display real NIN, BVN, identity documents, passwords or payment credentials in the prototype.
- No customer-facing price estimate or ETA display.
- Do not claim actual contact, assignment, payment, support delivery or location tracking.
- Make final prices, terms, cancellation/refund policies and payment authorisation clear before any real charge in a production product.
- Keep local prototype code replaceable by future API services.
- Run TypeScript/Vite production build on every change.


## Frontend location and tracking prototype

The current browser prototype includes a customer one-tap geolocation attempt when opening the request composer, reverse address lookup, saved-address fallback, a Google Maps preview, helper-side browser GPS watch while a job is open and underway, plus a simulated trip movement control. The customer request detail displays the latest known helper pin and offers a Google Maps directions link.

This stage is strictly a frontend/local demo. Browser location permission is controlled by the user's browser and operating system; it cannot be silently bypassed. Browser GPS updates are saved only in the same local demo state. They do not broadcast to another phone, continue in the background when the helper app is closed, or provide a trusted live ETA. A backend with authenticated helper sessions, realtime transport and server-side authorization is required for production tracking.
