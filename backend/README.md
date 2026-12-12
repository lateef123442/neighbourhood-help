# Neighbourhood Help API

The API is a separate Node.js/TypeScript service. PostgreSQL is the source of truth for customer accounts, helper applications, requests, assignments, routines and operational records. The mobile client remains a local preview until it is explicitly configured to use a deployed API.

## Local development

Requirements: Node.js 22.13+, Corepack/pnpm 10+, and Docker Compose.

1. Copy `.env.example` to `.env` and replace `JWT_ACCESS_SECRET` with a random value of at least 32 characters.
2. Start PostgreSQL: `docker compose up -d postgres`.
3. Install dependencies: `pnpm install`.
4. Apply schema and catalogue migrations: `pnpm db:migrate`.
5. Start the API: `pnpm dev`.
6. Check `GET http://localhost:4100/health/live` and `GET http://localhost:4100/health/ready`.

The API listens on port `4100` by default. The database is exposed on local port `5433` by Docker Compose.

## Current endpoints

- `POST /v1/auth/register` — create an unverified customer account. In development without SMTP, the response includes a development-only verification token.
- `POST /v1/auth/verify-email` — verify the email address with the one-time token.
- `POST /v1/auth/resend-verification` — request a new verification token; the response does not reveal whether an account exists.
- `POST /v1/auth/login` — authenticate an active, email-verified account.
- `POST /v1/auth/refresh` — rotate a one-time refresh token; token reuse revokes the session family.
- `POST /v1/auth/logout` — revoke the current session.
- `GET /v1/me` — read the authenticated account's safe profile and roles.
- `GET /v1/catalog/services` and `GET /v1/catalog/areas` — read active catalogue entries.
- `POST /v1/requests` — create a customer request. Send a unique `Idempotency-Key` header for each new request.
- `GET /v1/requests` and `GET /v1/requests/:requestId` — list or read only the authenticated customer's requests.
- `POST /v1/requests/:requestId/cancel` — apply the server cancellation rule.

All authenticated routes require `Authorization: Bearer <accessToken>`. Amounts and completion codes are not accepted from the client as authority. Request creation starts in `matching` and does not assign a helper or issue a completion code.

## Important setup before production

Set a managed PostgreSQL connection string, enable TLS with `DATABASE_SSL=true`, configure `JWT_ACCESS_SECRET`, allow only the intended mobile/web origins in `CORS_ORIGINS`, and configure `SMTP_URL` plus `SMTP_FROM`. Use different secrets and databases for staging and production. Do not commit `.env` files or paste provider secrets into the mobile app.

The migration creates durable tables for users and roles, refresh sessions, customer addresses, helper profiles and applications, private verification evidence metadata, services and areas, requests, offers, assignments, status history, completion-token hashes, job-scoped location, recurring schedules, reviews, support cases, notifications, payment and payout records, idempotency, audit events and an outbox.

## Deliberate release boundaries

This first backend foundation does not yet provide production email/SMS verification delivery without SMTP configuration, private evidence object storage, reviewer screens, helper matching workers, live location, push delivery, payment provider webhooks, refunds or payouts. The database includes the structures needed for these next stages, but those features must not be represented as live until their services, access checks and tests are implemented. No real ID documents should be uploaded until the private-storage upload path is available.

