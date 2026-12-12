# Neighbourhood Help

A mobile-first React web app prototype for coordinating reliable everyday help in Nigerian neighbourhoods.

**Repository:** https://github.com/lateef123442/neighbourhood-help

## What makes the product different

Customers make one request. The platform routes it to approved helpers who serve the customer's area and offer that service. Eligible helpers receive the request on their own side and can accept or decline it; the first valid acceptance is assigned to the customer. Customers do not browse a public provider directory, compare bids or negotiate with several workers.

The product is designed around the full job lifecycle:
- Automatic helper eligibility and assignment.
- Helper approval with identity, profile-photo, service and service-area checks.
- Request timeline and helper details after assignment.
- One-time customer completion code before the task can be marked complete.
- Recurring household routines that create a fresh request each cycle.
- One request-linked support conversation.

The prototype deliberately does not display estimated prices or estimated arrival times in the request and matching flow. A real payable amount must still be disclosed and accepted before a live payment is authorised.

## Current build: local interactive demo

The app now opens with a welcome and account-entry experience: sign in, create account and password recovery screens. These are frontend previews only; no real account is created and no credentials are transmitted. Customers can continue into the customer demo or open the separate helper entry flow.

The local demo now includes a three-step first-run customer setup for neighbourhood, service address and contact profile. The helper side includes a separate three-step application preview for contact details, service/area coverage and document-selection placeholders, followed by a review-pending state. Both flows are local only and do not create accounts or contact a server.

**Frontend:** React 18, TypeScript, Vite, Lucide React and responsive CSS. The hosted prototype uses a full-height, app-style mobile shell and persistent mobile navigation; it is not yet an Expo / React Native build.

**Local demo data:**
- Fictional Lagos customer profile and saved addresses.
- Ten household and neighbourhood services.
- Sample helpers with approved, pending and suspended verification states.
- Sample active, upcoming and completed requests.
- Recurring household routines.
- Local notifications and support conversation.

**Working interactions:**
- Five-tab mobile app navigation: Home, Requests, Routines, Inbox and You.
- Service discovery and search.
- Three-step request composer with automatic device-location capture, reverse-geocoded service address, Google Maps preview and saved-address fallback.
- Customer request broadcast to the local helper feed, filtered by service, neighbourhood, approval, photo-check status, availability and capacity.
- Separate helper welcome, sign-in preview and three-step application/review journey.
- Helper workspace with online/offline status, incoming requests, accept/decline, assigned jobs, job progress, earnings placeholder and profile.
- Helper acceptance and job progress update the same local request shown in the customer app.
- Helper assignment and task progress driven from the helper workspace.
- Customer trip-tracking screen with helper GPS snapshots, Google Maps directions and an explicitly labelled simulated route preview.
- Customer-only completion code reveal at the confirmation step.
- Local completion confirmation.
- Create, pause, resume, skip and remove routines.
- Local support messaging and notification actions.
- User preferences and demo reset.
- State saved in browser localStorage and restored after refresh.

All names, photos/initials, ratings, task updates, verification labels and helper assignments shown in this build are fictional demo data. Customer requests and helper acceptances are shared only inside this browser demo. No worker is contacted, no identity document is verified, no support message is transmitted and no money is charged, held or released. Helper document selections are local filenames only; file content is not uploaded.


## Location and trip tracking preview

- Opening the request composer automatically attempts to read the customer's current device location. The user can refresh it with one tap.
- The location is reverse-resolved into a readable address through OpenStreetMap Nominatim when available; the map pin is retained even if address lookup fails. Saved/manual addresses remain available as a fallback.
- The helper app starts watching device GPS when an accepted job is marked on-the-way or in-progress, while that job is open.
- The helper can also use **Move along demo route** to preview a simulated helper marker moving toward the customer's saved pin.
- The customer request detail displays the latest helper position, location source and a Google Maps directions link.
- A route preview is not a real navigation ETA. The embedded map shows the latest known pin; Google Maps opens the full directions route.

The browser may show a location permission prompt the first time. A website cannot silently bypass Android/iOS browser location permission. Real cross-device tracking, background tracking after the helper closes the app, realtime notifications and authoritative route/ETA calculations require the next backend/mobile integration stage.

## Run locally

Requirements: Node.js 18+.

```bash
npm install
npm run dev
```

Create and preview a production build:

```bash
npm run test
npm run build
npm run preview
```

## iPhone use

The site is mobile-first and includes viewport safe-area support and a web app manifest. Open the deployed site in Safari on iPhone and use Share → Add to Home Screen to add the web app to the Home Screen.

## Vercel deployment

Connect this repository to Vercel. The current project settings are:
- Framework: Vite
- Install command: `npm install`
- Build command: `npm run build`
- Output directory: `dist`
- No environment variables required for the local-only demo.

## Code structure

- `src/app/types.ts` — domain and screen types.
- `src/data/demoData.ts` — fictional seed services, helpers, requests, routines and notifications.
- `src/lib/demoStore.ts` — localStorage persistence and reset.
- `src/lib/matching.ts` — deterministic local helper eligibility and ranking.
- `src/components/` — app navigation and service icon components.
- src/App.tsx — current customer app shell and local interactions.
- src/features/auth/ — account-entry screens, auth contracts and local demo-entry mode.
- src/features/onboarding/ — first-run neighbourhood, address and contact setup with validation helpers and tests.
- `docs/MOBILE_APP_BLUEPRINT.md` — product principles, matching, trust, payment and support rules.
- docs/SCREEN_ARCHITECTURE.md — full screen inventory, target structure and staged delivery plan.
- docs/MOBILE_SCREEN_FLOW.md — screen map and interaction acceptance checks.
- `docs/PRODUCT_WORKFLOW.md` — production workflow requirements.

## Production systems still required

The frontend is not a live marketplace. Before a public service launch, build and test:
1. Backend API and relational data model.
2. Customer/helper authentication and role-based authorisation.
3. Helper onboarding, identity/photo review, service qualification and manual approval.
4. Real-time availability, matching, request offers, expiries and transactional assignment.
5. Recurring schedule engine and notifications.
6. Secure payment authorisation, webhook handling, refunds, payouts and audit trails.
7. Server-side one-time completion-code validation with expiry, attempt limits and replay protection.
8. Request-linked support, admin tooling, dispute escalation and safety operations.
9. Privacy, data retention, security, accessibility and real-neighbourhood operational testing.

The browser-only demo must never be used to imply that these production controls are already active.
