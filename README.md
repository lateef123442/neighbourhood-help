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
- Supabase email/password sign-in and account registration flows.
- Password-recovery presentation flow; delivery of real reset emails still depends on SMTP configuration.
- Three-step customer onboarding for profile, neighbourhood and location preferences.
- Four-step helper application for contact details, profile photo and ID image selection, service selection, coverage areas, availability and verification consent.
- Saved helper application review status, accessible later from the profile.

Phone OTP and Google sign-in are not enabled yet. Email/password authentication is implemented in the app, but SMTP delivery is not configured, so new-account verification and password-reset email delivery are not ready for production. The helper phone-verification endpoint exists, but it requires the phone provider to be configured.

Helper evidence is uploaded to a private Supabase Storage bucket through a signed-upload flow. Files are stored in quarantine until the private ClamAV scanner is deployed and a human reviewer accepts them. Do not treat an uploaded document as verified.

## Customer experience

- Home and nearby service discovery, backed by the live service and neighbourhood catalogue.
- Ten everyday, home-care, repair and delivery services.
- Request creation with device location, or saved/manual address where supported.
- Remote customer request listing, cancellation and request status refresh for signed-in accounts.
- Server-side helper matching, request offers, price negotiation and locked agreed prices.
- Request-linked private customer/helper chat and live location sharing.
- Request review before submission, ASAP or scheduled date/time, cancellation rules and a distinct customer completion-confirmation flow.
- Remote recurring routines, reviews, support cases/messages and notification preferences.
- Role-specific notifications; push-token registration is implemented, but external push delivery still requires Firebase/Expo credentials.
- Help Centre, Trust and Safety, Data & Privacy and saved addresses.
- Payments & Receipts screen uses the payment backend, but Paystack secret credentials are not configured, so real checkout is not active.

## Helper experience

- Online/offline availability and server-side matching.
- Matching request feed, helper offer acceptance/decline, assigned jobs and progression updates.
- Foreground GPS sharing with explicit stop control and native map markers. Background tracking is not implemented.
- Persisted working-day/time schedule enforced by server-side matching.
- Helper-specific remote activity, support and notifications.
- Earnings & Payouts remains unavailable until a real Paystack transfer and payout workflow is configured and tested.

## Important preview and release boundaries

The app is now a **hybrid mobile implementation**: several core customer and helper workflows call the live Supabase backend, while demo entry paths and some presentation/cache state remain local in AsyncStorage. A demo profile is not a verified customer or helper account. Use a signed-in account for the live server-backed flows.

The following are not ready for production: phone OTP, Google sign-in, SMTP delivery, private scanner deployment, human helper review operations, push-provider credentials, Paystack checkout and helper transfers, background location, and physical-device end-to-end QA. The EAS Android build quota was exhausted for December 2026; do not assume an older APK contains the latest work.

The tracking map uses native map tiles and shows helper and service-destination markers when coordinates are available. Store-distributed native binaries need the applicable map-provider configuration and API key.

The completion code appears only in the customer view after the helper marks a job as ready for confirmation. It is never rendered in the helper workspace.

## Project structure

- `App.tsx`: native app shell and screen composition.
- `src/native/model.ts`: typed service model, helper eligibility and demo data.
- `src/native/api.ts`: authenticated Supabase and Edge Function client calls.
- `src/native/theme.ts`: shared design tokens.
- `app.json`: Expo app identity and native permissions.
- `.github/workflows/frontend-build.yml`: Expo typecheck and Android/iOS bundle exports.
- `.github/workflows/scanner-image-check.yml`: private scanner image and ClamAV smoke checks.

## Product and engineering documents

- [Frontend audit and completion gate](docs/FRONTEND_AUDIT.md) — screen inventory, tested interactions and remaining visual/device sign-off.
- [Product roadmap](docs/PRODUCT_ROADMAP.md)
- [Mobile screen flow](docs/MOBILE_SCREEN_FLOW.md)
- [Mobile app blueprint](docs/MOBILE_APP_BLUEPRINT.md)
- [Backend, database and API blueprint](docs/BACKEND_AND_API_BLUEPRINT.md)
- [Backend implementation status](docs/BACKEND_IMPLEMENTATION_STATUS.md)
- [QA and release checklist](docs/QA_AND_RELEASE_CHECKLIST.md)

## Backend API

A separate Node.js/TypeScript API and PostgreSQL database foundation live in `backend/`. The Node API itself has not been deployed. The Expo app currently connects directly to the Supabase project using a client-safe publishable key and authenticated Supabase Edge Functions. The `neighbourhood-help-api` Edge Function exposes the public health, service-catalogue and area reads; authenticated workflows use dedicated Edge Functions.

Never put `DATABASE_URL`, JWT secrets, SMTP credentials, storage secrets or the Supabase service-role key in the Expo client or commit them to Git. Keep customer-facing previews clearly labelled until the remaining production and device-QA gates are closed.

## Provider integrations

See [docs/INTEGRATIONS_SETUP.md](docs/INTEGRATIONS_SETUP.md) for Paystack, Firebase push notifications and Android Google sign-in setup.
