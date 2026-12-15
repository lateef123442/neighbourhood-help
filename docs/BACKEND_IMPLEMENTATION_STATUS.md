# Neighbourhood Help — backend implementation status

**Last updated:** 15 December 2026

## Current architecture

The Expo app connects directly to the Neighbourhood Help Supabase project (`czfkfufhpigdxgaooaua`) with a client-safe publishable key. Public catalogue reads use `neighbourhood-help-api`; authenticated customer, helper, support, privacy, location and administrative workflows use purpose-specific Supabase Edge Functions.

A separate Node.js 22+/TypeScript API package exists under `backend/`, with an Express application, PostgreSQL migrations, security middleware and domain routes. That full Node API is **not deployed**. Do not confuse it with the live Supabase Edge Functions.


## Live deployment verification and migration reconciliation — 15 December 2026

The live Neighbourhood Help Supabase project (`czfkfufhpigdxgaooaua`) was checked on 15 December 2026. It is `ACTIVE_HEALTHY` in `eu-west-2`, with 47 public tables, 18 active Edge Functions and 35 tracked database migrations.

The feature-branch migration folder was reconciled to that recorded migration history. Ten existing migration files had source filename versions that differed from their deployed version identifiers; their SQL was compared against the deployed statements before renaming. The deployed `persist_helper_working_hours` statement includes a terminating semicolon after its function body, so the repository copy was corrected to match. The applied `customer_request_listing_and_cancellation` migration was restored to the repository from its tracked SQL statement. The repository now retains source files for the full set of 35 applied migrations.

This reconciliation changed repository files only; it did not execute, replay or modify any database migration. Before creating future migrations, check the live migration history and keep the repository filename version aligned with the migration version recorded by Supabase.

## Implemented and deployed

- Dedicated Supabase project in London (`eu-west-2`) with 47 public tables in the current inventory.
- Row-level security enabled on the reviewed application data tables. Sensitive operations are performed through authenticated Edge Functions and server-side database functions.
- 18 active Edge Functions in the current deployment inventory, covering:
  - public health, service catalogue and neighbourhood areas;
  - customer request creation, listing and cancellation;
  - helper applications and private evidence uploads;
  - helper work, offer responses, availability schedules and phone-verification endpoints;
  - request price negotiation and private customer/helper chats;
  - request-scoped live-location sharing;
  - customer routines, reviews, support cases/messages and notification preferences;
  - user notification retrieval, push-token registration and dispatch;
  - helper verification review and admin operations;
  - privacy export/deletion requests;
  - Paystack quote, checkout and verification endpoints.
- Mobile client functions in `src/native/api.ts` are wired from `App.tsx` for the implemented signed-in paths. These include email/password auth, customer request creation/listing/cancellation, helper application and evidence upload, helper work/offer/job status, working hours, price negotiation, chat, live location, notifications, routines, reviews, support, privacy requests, payment quote/checkout calls and admin operations.
- Request creation is server-validated and idempotent. Pricing/assignment and request-state decisions are not trusted from the phone.
- Helper matching checks active account status, approved helper and service, verified profile photo and phone, online state, current location, service radius, capacity and saved working hours using `Africa/Lagos`.
- Request offers expire after 15 minutes. The recurring request operations job rechecks eligible unmatched requests and processes the outbox.
- Customer/helper price negotiation is persisted server-side. Agreement is locked before assignment.
- Completion requires the helper to mark the job ready and the customer to confirm using the private six-digit completion code. Payment eligibility is restricted to completed requests after customer confirmation.
- Request-scoped live-location sharing is private to the assigned helper and matching customer, with explicit start/stop behaviour and terminal-state cleanup.
- Helper online presence is refreshed from foreground GPS heartbeats. Stale helper locations are rejected for new matching and stale online helpers are automatically moved offline.
- Helper working hours are persisted remotely and enforced again by server-side matching.
- Customer routines, reviews, support cases/messages and notification preferences use authenticated remote workflows.
- Notification preferences and database outbox processing create in-app notifications. Expo push-token registration is implemented; actual external push delivery still depends on provider credentials.
- Helper identity evidence is uploaded through signed URLs into the private `helper-verification-evidence` bucket. Upload finalization checks ownership, MIME type, byte size, file signature and SHA-256, and records the file in quarantine.
- The verification review API only creates short-lived private view links for scan-clean evidence and requires a separate human reviewer decision. Application approval is blocked until the profile photo and both ID sides are uploaded, scan-clean and accepted by review.
- A ClamAV scanner worker is present under `scanner/`. It checks quarantined files, verifies size/checksum again, scans in a private container and reports results through a service-role-only RPC. The database RPC is restricted to `postgres` and `service_role`.
- A GitHub Actions workflow now builds the scanner image, checks non-root filesystem permissions, refreshes ClamAV signatures and runs a harmless EICAR detection test. The scanner image validation workflow passed on 13 December 2026. The worker still needs deployment to a private container host before evidence scans can run.
- GitHub Actions runs the mobile tests, TypeScript checks and Android/iOS JavaScript bundle exports. The backend package has separate typecheck, test and build checks.

## Active scheduled database jobs

The current database schedule contains four active jobs:

1. Every minute: expire helper offers, retry matching for eligible requests and process supported outbox notification events.
2. Every minute: create due customer recurring requests.
3. Every five minutes: remove expired live-location updates.
4. Every minute: set helpers offline and clear presence coordinates when their latest location heartbeat is older than ten minutes.

## Provider and deployment blockers

These are intentionally not treated as complete:

- **Phone OTP:** Supabase phone auth is disabled and Twilio credentials are not configured. The helper phone-verification endpoint is not usable until this is configured.
- **Google sign-in:** Google OAuth credentials are not configured.
- **Email verification/password reset:** email auth exists, but SMTP delivery is not configured.
- **Push delivery:** device-token registration is implemented; Firebase FCM V1 credentials and a fresh native build are still required for Android delivery. APNs credentials are required for iOS delivery.
- **Private document scanner:** worker source and image CI are present, but the scanner has not been deployed to a private container host with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` configured as protected secrets. Until the scanner runs, uploaded evidence remains quarantined and reviewers cannot approve helpers.
- **Payments:** Paystack backend endpoint supports the payment flow and idempotency checks, but `PAYSTACK_SECRET_KEY` is not configured in Supabase. Real customer checkout/settlement remains disabled.
- **Helper payouts:** the payout ledger table exists, but there is no active Paystack transfer recipient/transfer/webhook workflow. No helper payout should be reported as available.
- **Private file retention and complete deletion/export operations:** API requests are available, but the operational lifecycle still needs security and end-to-end verification.
- **Node API hosting:** the separate Express API package has not been deployed; the app uses Supabase Edge Functions for the current connected workflows.
- **Real-device QA:** CI exports and domain tests do not replace testing with actual customer/helper accounts on physical Android/iOS devices. Background location is not implemented.

## Release boundary

The app has live Supabase-connected workflows, but it is not yet production-ready. Keep phone OTP, Google sign-in, push delivery, payments, payouts and helper verification clearly labelled as unavailable until their required providers and private services are configured and tested. Do not bypass evidence quarantine, manually mark documents clean, bundle service-role keys into the app, or ship an old APK as the latest build.

## Local backend package

See [`backend/README.md`](../backend/README.md). Keep staging and production credentials separate. Never put `DATABASE_URL`, JWT secrets, SMTP credentials, storage secrets or service-role keys in Expo client code or Git.
