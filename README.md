# Neighbourhood Help

A mobile-first React web app prototype for coordinating reliable everyday help in Nigerian neighbourhoods.

**Repository:** https://github.com/lateef123442/neighbourhood-help

## What makes the product different

Customers make one request. The platform selects an approved, available helper who serves the customer's area and offers that service. Customers do not browse a public provider directory, compare bids or contact several workers.

The product is designed around the full job lifecycle:
- Automatic helper eligibility and assignment.
- Helper approval with identity, profile-photo, service and service-area checks.
- Request timeline and helper details after assignment.
- One-time customer completion code before the task can be marked complete.
- Recurring household routines that create a fresh request each cycle.
- One request-linked support conversation.

The prototype deliberately does not display estimated prices or estimated arrival times in the request and matching flow. A real payable amount must still be disclosed and accepted before a live payment is authorised.

## Current build: local interactive demo

The app now opens with a welcome and account-entry experience: sign in, create account and password recovery screens. These are frontend previews only; no real account is created and no credentials are transmitted. Customers can continue into the existing local demo.

The local demo now includes a three-step first-run setup for neighbourhood, service address and contact profile. The setup writes only to the browser demo profile; it does not create an account or contact a server.

**Frontend:** React 18, TypeScript, Vite, Lucide React and responsive CSS.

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
- Three-step request composer.
- Deterministic local helper matching by service, neighbourhood, approval, photo-check status, availability and capacity.
- Helper assignment and task progress simulator.
- Customer-only completion code reveal at the confirmation step.
- Local completion confirmation.
- Create, pause, resume, skip and remove routines.
- Local support messaging and notification actions.
- User preferences and demo reset.
- State saved in browser localStorage and restored after refresh.

All names, photos/initials, ratings, task updates, verification labels and helper assignments shown in this build are fictional demo data. No worker is contacted, no identity document is verified, no support message is transmitted and no money is charged, held or released.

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
