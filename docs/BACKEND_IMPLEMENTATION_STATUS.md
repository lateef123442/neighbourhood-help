# Neighbourhood Help — backend implementation status

**Last updated:** 12 December 2026

## Implemented

- Dedicated Node.js 22+/TypeScript API package under `backend/`, with Express, strict environment validation, security headers, CORS allow-list, request IDs and consistent errors.
- PostgreSQL database created separately for Neighbourhood Help in Supabase (London, `eu-west-2`). The existing Steth.3 project was not modified.
- Three tracked migrations applied successfully. Database verification returned 38 public tables with RLS enabled on all 38, 10 active services and 8 active areas. No anon/authenticated table policies were created; data access is through the private API connection.
- Identity and access tables for users, customer/helper roles, password hashes and revocable/rotating refresh sessions.
- Helper application and evidence metadata tables, reviewer decision history and audit trail.
- Request/offer/assignment/state-event, completion-token hash, routine/occurrence, request-scoped location, review, support, notification, payment/payout, outbox and idempotency tables.
- API endpoints: `POST /v1/auth/register`, `/verify-email`, `/resend-verification`, `/login`, `/refresh`, `/logout`; `GET /v1/me`; `GET /v1/catalog/services`, `/areas`; `POST/GET /v1/requests`, `GET /v1/requests/:id`, `POST /v1/requests/:id/cancel`; `POST /v1/helper-applications`, `GET /v1/helper-applications/me`, and reviewer-only `POST /v1/helper-applications/:id/decision`.
- Request creation is server validated and idempotent. Cancellation is server-side restricted to matching/assigned requests. No price, assignment, completion code or helper approval is trusted from the phone.
- Reviewer approval is blocked unless clean, privately stored and reviewed profile-photo/identity evidence records exist. Local camera/gallery URIs are not accepted as evidence uploads.
- Vercel serverless handler/config prepared in `backend/api/` and `backend/vercel.json`.
- Backend TypeScript typecheck, production build and 3 request-state unit tests pass.

## Not yet live or complete

- The API has not yet been deployed to a public runtime; the Vercel account connection is awaiting authorization.
- The mobile app still uses AsyncStorage/demo data and has not been connected to the API.
- SMTP is not configured, so real verification emails and password-reset emails cannot yet be delivered.
- Private object storage, file scanning, signed upload/download URLs and document-retention jobs are not implemented; helper document upload is deliberately disabled.
- Automatic matching workers, offer expiry/retry, atomic helper offer acceptance endpoints and helper job-state endpoints are not implemented yet.
- Real-time subscriptions, push notification delivery, request-scoped server location endpoints and retention workers are not implemented yet.
- No payment provider, pricing rules, refunds, chargebacks or payouts are connected. Payment tables are schema only.
- Operations console, support agent API, account deletion/export and complete security/concurrency end-to-end tests remain future work.

## Local backend setup

See [`backend/README.md`](../backend/README.md). Use separate staging/production credentials. Never put `DATABASE_URL`, JWT secrets, SMTP credentials or storage secrets in the Expo client or commit them to Git.

## Release boundary

The new API and database are a backend foundation, not a claim that the full product is production-ready. Keep customer-facing previews clearly labelled until mobile API integration, private evidence storage, matching, support/safety, notification and payment workflows have been completed and tested.
