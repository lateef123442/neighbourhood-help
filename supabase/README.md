# Supabase backend

Project: `neighbourhood-help-backend` (London, `eu-west-2`). The app uses the project's publishable key only. The service-role key remains in Supabase Edge Function runtime secrets and is never bundled into Expo.

## Deployed functions

- `neighbourhood-help-api`: public, GET-only health, active service catalogue and active neighbourhood area reads.
- `neighbourhood-help-requests`: authenticated GET request listing and POST request creation/cancellation. It validates a Supabase Auth access token with `auth.getUser`, checks the active customer in PostgreSQL, then calls service-role-only RPCs. Request creation is atomic/idempotent; cancellation is locked and audit logged. Customers can cancel while matching or assigned, before the helper begins travel; active assignments and offers are closed in the same transaction.
- `neighbourhood-help-helper-applications`: authenticated GET/POST for the signed-in user's helper application. It validates the bearer session, then calls `submit_helper_application`, which requires an active email-verified customer account and atomically records the application, selections, audit event and outbox event. Device-local image URIs are not accepted as uploaded evidence.

These functions deliberately use `verify_jwt = false` at the Edge Gateway because each handler performs explicit bearer-token validation with Supabase Auth. Service-role access stays inside Edge Function secrets; the mobile app never contains the service-role key.

## Applied migrations

1. `20261212160123` — initial schema
2. `20261212160132` — seed service and area catalogue
3. `20261212160509` — enable RLS
4. `20261212174410` — Supabase Auth identity bridge
5. `20261212175256` — atomic customer request creation
6. `20261212182355` — customer request listing and cancellation
7. `20261212183354` — atomic helper application submission
8. `20261212184200` — customer cancellation through the assigned-before-travel stage

The corresponding SQL is versioned in `supabase/migrations/`; the original Express backend migrations remain under `backend/migrations/`.

## Mobile integration

The Expo app uses Supabase Auth for customer sign-up/sign-in and refreshable AsyncStorage sessions. Live service and area selectors refresh from Supabase. Authenticated customer request submissions, listing and matching-stage cancellation use server APIs. The customer Profile screen now includes `Become a helper`; helper applications are submitted to Supabase only from a signed-in, email-verified customer account and are refreshed on app startup. Explore Demo requests remain on-device and are explicitly labelled demo-only.

## Private evidence storage

A private bucket named `helper-verification-evidence` has been created with an 8 MiB per-file limit and JPEG, PNG, WebP and PDF MIME restrictions. It is not public and has no client upload/read policies. Uploading and reviewing identity evidence remains disabled until private signed upload/download flows, content validation, malware scanning, retention and reviewer access controls are completed. No local device file URI is treated as uploaded evidence.

## Not production-complete yet

- Configure custom SMTP and test account verification and recovery on a real device/mailbox.
- Reviewer/operations decision endpoints and review console are not yet deployed; helper applications can be submitted and read but are not approved automatically.
- Secure evidence upload, malware scanning and identity review are not yet active. No helper should receive jobs until manual checks and approval are in place.
- Helper matching, offer expiry/retry, atomic offer acceptance and job progression/completion APIs remain to be implemented.
- Realtime updates, push delivery, tracking/location retention, routines, customer reviews, support messaging, payments/payouts, account deletion/export and production operations tools remain incomplete.
- No real verified account has yet been used for a successful end-to-end helper application or request creation test. Anonymous requests are rejected, but successful authenticated workflows still need a controlled test account.
