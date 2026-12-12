# Supabase backend

Project: `neighbourhood-help-backend` (London, `eu-west-2`). The app uses the project's publishable key only. The service-role key remains in Supabase Edge Function runtime secrets and is never bundled into Expo.

## Deployed functions

- `neighbourhood-help-api`: public, GET-only health, active service catalogue and active neighbourhood area reads.
- `neighbourhood-help-requests`: authenticated GET request listing and POST request creation/cancellation. It validates a Supabase Auth access token with `auth.getUser`, checks the active customer in PostgreSQL, then calls the service-role-only `create_customer_service_request` RPC. The RPC atomically stores the request, initial status event, audit event, outbox event and 24-hour idempotency response.

Both functions deliberately use `verify_jwt = false` at the Edge Gateway because they perform explicit validation inside the handler. The requests function rejects missing/invalid bearer tokens and never trusts a customer ID from the request body. The catalog function exposes no user data or write operation.

## Applied migrations

1. `20261212160123` — initial schema
2. `20261212160132` — seed service and area catalogue
3. `20261212160509` — enable RLS
4. `20261212174410` — Supabase Auth identity bridge
5. `20261212175256` — atomic customer request creation

6. 20261212182355 — customer request cancellation with row locking and audit/outbox records

The corresponding SQL is versioned in `supabase/migrations/` and the original backend migrations remain under `backend/migrations/`.

## Mobile integration

The Expo app uses Supabase Auth for customer sign-up/sign-in and refreshable AsyncStorage sessions. Live service and area selectors refresh from the Supabase catalogue. Authenticated customer request submissions call the requests Edge Function. On sign-in, the app loads the customer’s server-owned requests; customer cancellation is server-authoritative and only allowed while a request is still matching. Explore Demo requests remain on-device and are explicitly labelled as demo-only.

## Not production-complete yet

- Supabase default email delivery is not suitable for public launch; configure custom SMTP and test email confirmation on-device.
- Request listing and pre-assignment cancellation now use authenticated server APIs. Request detail retrieval, helper assignment/acceptance, job progression, completion confirmation, tracking and other helper actions are still not server-authoritative.
- Helper application review, private document storage/scanning, realtime, push delivery, routines, reviews, support messaging, payments/payouts, deletion/export, matching workers, and operations/admin tools still require implementation and security tests.
- No real authenticated customer account has yet been created end-to-end to test the email link and request creation against a production mailbox.


## Request API verification

The deployed neighbourhood-help-requests function is version 3. Its startup compile issue (duplicate request-body variable) was found in Supabase runtime logs, fixed, and redeployed. Anonymous GET and POST checks both return HTTP 401; a real verified customer session is still required to test successful create/list/cancel end-to-end.
