# Neighbourhood Help

A native-first neighbourhood services app built with Expo, React Native and TypeScript.

## Run the mobile app

Use Node.js 22.13 or newer.

```bash
npm install
npx expo install --fix
npm test
npm run typecheck
npx expo start
```

Install Expo Go on a compatible phone and scan the QR code, or run `npm run android` / `npm run ios` with the relevant native toolchain available.

## Entry and account screens
- Native welcome screen with customer, helper and demo entry paths.
- Sign-in, create-account and password-recovery screen previews.
- Three-step customer onboarding for profile, neighbourhood and location preferences.
- Four-step helper application for contact details, profile photo and ID image selection, service selection, coverage areas, availability and verification consent.
- Saved helper application review status, accessible later from the profile.

Authentication, password recovery and helper verification are presentation flows only in this frontend stage. The helper application can preview a profile photo and ID document images from the camera or photo library, but only local image URIs are retained; no image upload, secure document storage or identity verification takes place. Do not use real identity documents in this preview. No password is stored and no email or phone verification is sent.

## Customer experience
- Home and nearby service discovery.
- Ten everyday, home-care, repair and delivery services.
- Request creation with current device location or saved/manual address.
- Request status, assigned helper and native map-based trip-location preview.
- Request review before submission, ASAP or scheduled date/time, cancellation rules and a distinct customer completion-confirmation flow.
- Recurring routines with first-visit date/time and edit/pause/resume/delete controls.
- Reviews, request-linked issue reports, role-specific local notifications, Help Centre, Trust and Safety, Data & Privacy and saved addresses.
- Payments & Receipts placeholder (not connected).

## Helper experience
- Online/offline availability.
- Matching request feed filtered by approved services, coverage area and capacity.
- Accept or decline requests.
- Assigned jobs and progression updates.
- Foreground GPS sharing with explicit stop control, native map markers and a clearly labelled simulated route preview.
- Preferred working-day/time schedule enforced by local matching preview.
- Helper-specific activity, Help Centre and Earnings & Payouts placeholder (not connected).

## Important demo boundary

This repository now starts as an Expo React Native app. The included data layer is a **single-device preview**: accounts are demo profiles, passwords are not stored, profile/onboarding/application data and requests are persisted locally with AsyncStorage, and customer/helper changes do not sync between separate phones. GPS updates work while the app is open and the operating system grants location permission. Secure multi-device tracking, background tracking, production authentication, server-side matching, identity checks, push notifications, payments and payouts require the backend stage.

The tracking map uses native map tiles and shows helper and service-destination markers when coordinates are available. Expo Go includes the map library for preview; store-distributed native binaries need the applicable map-provider configuration and API key.

The completion code appears only in the customer view after the helper marks a job as ready for confirmation. It is never rendered in the helper workspace.

## Project structure
- `App.tsx`: native app shell and screen composition.
- `src/native/model.ts`: typed service model, helper eligibility and demo data.
- `src/native/theme.ts`: shared design tokens.
- `app.json`: Expo app identity and native permissions.
- `.github/workflows/frontend-build.yml`: Expo typecheck and Android/iOS bundle exports.


## Product and engineering documents

- [Frontend audit and completion gate](docs/FRONTEND_AUDIT.md) — screen inventory, tested interactions and remaining UI sign-off.

- [Product roadmap](docs/PRODUCT_ROADMAP.md)
- [Mobile screen flow](docs/MOBILE_SCREEN_FLOW.md)
- [Mobile app blueprint](docs/MOBILE_APP_BLUEPRINT.md)
- [Backend, database and API blueprint](docs/BACKEND_AND_API_BLUEPRINT.md) — proposed architecture only; not implemented.

- [QA and release checklist](docs/QA_AND_RELEASE_CHECKLIST.md) — manual device testing and production launch gates.


## Backend API

A separate Node.js/TypeScript API and PostgreSQL database foundation now live in [`backend/`](backend/README.md). The initial PostgreSQL migrations have been applied to the dedicated Neighbourhood Help Supabase project. The API includes account registration and email verification, session login/refresh/revocation, a service and area catalogue, customer request creation/listing/cancellation, and helper application submission/reviewer decision routes.

The mobile app is not yet connected to this API; its current account, request, routine, helper, notification and support flows still use local preview state. Do not use real identity documents or make customer payments until private evidence storage and payment-provider workflows have been deployed and tested. See [`docs/BACKEND_IMPLEMENTATION_STATUS.md`](docs/BACKEND_IMPLEMENTATION_STATUS.md) for the current implementation boundary.


