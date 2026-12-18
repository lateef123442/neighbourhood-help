# Neighbourhood Help — Backend, Database and API Blueprint

**Status (12 December 2026):** Partially implemented. A separate Node.js/TypeScript API package and PostgreSQL schema now exist in `backend/`. Two tracked migrations have been applied to the dedicated Neighbourhood Help Supabase project, creating 38 public tables, enabling row-level security on all 38 with no direct public API policies, and seeding 10 services and 8 areas. The API foundation currently implements account registration and email verification, session rotation/revocation, safe profile reads, service/area catalogue reads, customer request creation/listing/cancellation, and helper application submission/reviewer decisions. The mobile app is still a local preview and is not yet connected to this API.

## 1. Purpose and system boundaries

The backend becomes the trusted source of truth for identity, helper approval, service requests, request matching, assignments, location permissions, completion, reviews, support, notifications and money movement. The mobile app is a client, not an authority: hiding a button in React Native is not access control.

The product is a managed local-services platform. Customers submit requests and follow them. They do not browse a catalogue of individual helpers, run an open bidding process or negotiate competing offers. The system selects eligible helpers and controls the assignment lifecycle.

### Proposed starting architecture

| Layer | Proposed responsibility | Candidate implementation |
|---|---|---|
| Mobile client | Customer and helper experiences | Expo React Native + TypeScript |
| API | Authentication, validation, business rules, REST endpoints | Node.js + TypeScript, Express or Fastify |
| Primary database | Durable records and transactional invariants | PostgreSQL |
| Queue/cache | Offer expiry, reminders, retries, scheduled routines and outbox processing | Redis + BullMQ |
| Private object storage | Identity evidence and permitted attachments | S3-compatible private bucket |
| Realtime | Request status and permitted location updates | WebSocket or managed realtime gateway |
| Notifications | Push delivery and delivery receipts | Expo Push Service or a provider adapter |
| Operations console | Staff review, support and service monitoring | Separate authenticated staff web app or restricted staff client |
| Observability | Logs, metrics, traces, alerts and crash reporting | Provider-neutral service |

This is a practical starting proposal, not a locked vendor choice. Keep business logic independent of any one payment, identity-check, maps or notification provider.

## 2. Trust boundaries and identity

### Actors and roles

- `customer`: creates and manages their own requests, addresses, reviews and support cases.
- `helper`: manages their own application/profile, receives eligible offers and progresses their own assigned jobs.
- `support_agent`: reads only the cases assigned to them and relevant request context.
- `verification_reviewer`: reviews restricted helper evidence and records a decision.
- `operations_admin`: manages services, areas, policy settings and operational exceptions.
- `system`: background workers and trusted server processes; never a client-supplied role.

Use role-based permissions plus resource ownership checks. Some staff tasks need finer-grained permissions than a single `admin` flag. Staff access to identity evidence, precise location, payment information and message content should be separately granted, justified and audited.

### Authentication requirements

1. Passwords are stored only as a modern adaptive hash (for example Argon2id), never as plaintext or reversible encryption.
2. Verify email and/or phone ownership before enabling account-sensitive actions.
3. Use short-lived access tokens and rotating, revocable refresh sessions. Store mobile secrets using platform-secure storage.
4. Support password reset with single-use, time-limited tokens; return generic responses so account existence is not disclosed.
5. Rate-limit login, OTP, password reset, application submission, completion-code attempts and other abuse-prone routes.
6. Record session creation, refresh, revocation and security-sensitive changes.
7. Require stronger authentication or a step-up challenge for staff and high-risk actions.

Every endpoint must identify the actor from validated authentication context. Do not accept `userId`, `helperId`, `role`, `approved`, `photoChecked`, `price` or `isAdmin` as trusted client authority.

## 3. Relational data model

Use UUIDs (or another opaque server-generated ID) for primary identifiers, UTC timestamps, explicit foreign keys, constraints and migrations. Keep created/updated timestamps on mutable records. Avoid storing duplicated profile or request data unless a historical snapshot is needed for a receipt or audit trail.

### Identity and helper verification

| Table | Important fields | Notes |
|---|---|---|
| `users` | `id`, `email_normalized`, `phone_e164`, `password_hash`, `status`, `created_at` | Unique normalised email/phone where present; account lifecycle status |
| `user_roles` | `user_id`, `role`, `granted_by`, `granted_at` | Role changes are audited; no client-side role assignment |
| `sessions` | `id`, `user_id`, `refresh_token_hash`, `expires_at`, `revoked_at`, `device_label` | Store only token hashes and revoke on sign-out/reset |
| `customer_profiles` | `user_id`, `display_name`, `default_area_id` | Customer-specific profile data |
| `helper_profiles` | `user_id`, `public_name`, `specialty`, `availability_state`, `capacity_limit`, `approval_state`, `photo_check_state` | Public-safe fields only; verification decision controlled by staff workflow |
| `helper_applications` | `id`, `user_id`, `status`, `submitted_at`, `consent_version`, `reviewed_by`, `reviewed_at`, `decision_reason_code` | Keep versioned application snapshots and reviewer history |
| `verification_evidence` | `id`, `application_id`, `kind`, `object_key`, `mime_type`, `checksum`, `review_state`, `expires_at`, `deleted_at` | Private storage key only; never public image URLs |
| `verification_reviews` | `id`, `application_id`, `reviewer_id`, `decision`, `reason_code`, `notes_reference`, `created_at` | Append-only decision history with least-privilege access |
| `services` | `id`, `name`, `description`, `active` | Platform-managed catalogue |
| `areas` | `id`, `name`, `parent_area_id`, `active` | Normalised service geography |
| `helper_services` | `helper_id`, `service_id`, `approval_state` | Approved service eligibility |
| `helper_areas` | `helper_id`, `area_id`, `approval_state` | Approved coverage eligibility |

### Requests and matching

| Table | Important fields | Notes |
|---|---|---|
| `service_requests` | `id`, `customer_id`, `service_id`, `area_id`, `address_snapshot`, `instructions`, `preferred_window_start`, `preferred_window_end`, `status`, `created_at` | Server owns state; address history is a deliberate snapshot |
| `request_offers` | `id`, `request_id`, `helper_id`, `status`, `offered_at`, `expires_at`, `responded_at` | Unique active offer per request/helper; never trust a stale client offer |
| `assignments` | `id`, `request_id`, `helper_id`, `accepted_offer_id`, `assigned_at`, `ended_at`, `status` | Enforce at most one active assignment per request |
| `request_status_events` | `id`, `request_id`, `from_status`, `to_status`, `actor_id`, `reason_code`, `created_at` | Append-only timeline and audit trail |
| `completion_tokens` | `id`, `request_id`, `token_hash`, `expires_at`, `attempt_count`, `consumed_at` | Store a hash, rate-limit attempts, return plaintext only to the customer at issuance |
| `location_sessions` | `id`, `request_id`, `helper_id`, `started_at`, `stopped_at`, `consent_version` | A job-scoped permission record |
| `location_updates` | `id`, `session_id`, `lat`, `lon`, `accuracy_m`, `recorded_at`, `expires_at` | Retain only the precision and time needed for the job; strict access and deletion policy |

### Routines, communication and reputation

| Table | Important fields | Notes |
|---|---|---|
| `routine_schedules` | `id`, `customer_id`, `service_id`, `address_id`, `frequency_rule`, `next_run_at`, `timezone`, `status` | A schedule, not a standing helper booking |
| `routine_occurrences` | `id`, `routine_id`, `scheduled_for`, `request_id`, `generation_status` | Unique routine/date key prevents duplicate request generation |
| `support_cases` | `id`, `customer_id`, `request_id`, `category`, `priority`, `status`, `assigned_agent_id` | Case lifecycle is separate from general chat |
| `support_messages` | `id`, `case_id`, `author_id`, `body`, `attachment_id`, `created_at` | Access checked against case ownership/assignment |
| `reviews` | `id`, `request_id`, `customer_id`, `helper_id`, `rating`, `comment`, `moderation_state`, `created_at` | Unique review per eligible completed request; server validates eligibility |
| `notification_preferences` | `user_id`, `request_updates`, `routine_reminders`, `community_news`, `updated_at` | Server-side preference authority |
| `notifications` | `id`, `user_id`, `kind`, `payload_reference`, `read_at`, `created_at` | Do not put private document data or completion codes in payloads |
| `notification_deliveries` | `id`, `notification_id`, `channel`, `provider_message_id`, `status`, `attempt_count` | Delivery retries and receipts |

### Payments, payouts and audit

| Table | Important fields | Notes |
|---|---|---|
| `payment_intents` | `id`, `request_id`, `customer_id`, `provider`, `provider_reference`, `amount_minor`, `currency`, `status` | Amounts in integer minor units; never store card PAN/CVV |
| `payment_events` | `id`, `payment_intent_id`, `provider_event_id`, `event_type`, `verified_at`, `payload_digest` | Unique provider event ID prevents duplicate webhook processing |
| `refunds` | `id`, `payment_intent_id`, `amount_minor`, `reason_code`, `status`, `provider_reference` | Explicit partial/full refund rules |
| `helper_payouts` | `id`, `helper_id`, `request_id`, `gross_minor`, `fee_minor`, `net_minor`, `currency`, `status` | Immutable calculation snapshot and reconciliation |
| `audit_events` | `id`, `actor_id`, `action`, `resource_type`, `resource_id`, `reason_code`, `created_at`, `correlation_id` | Append-only; avoid logging raw secrets or document contents |
| `idempotency_keys` | `actor_id`, `route_key`, `idempotency_key`, `request_digest`, `response_reference`, `expires_at` | Prevent duplicate request/payment creation on retries |

Use join tables for services and areas. Add unique constraints for normalized email, unique service/area assignments, one review per request, one occurrence per routine date and provider webhook IDs. Index frequently queried foreign keys and statuses; add indexes for `request_offers(expires_at, status)` and `service_requests(status, area_id, service_id, created_at)`.

## 4. Request and assignment state machines

### Service request

```text
created -> matching -> assigned -> on_the_way -> in_progress
                                      -> awaiting_confirmation -> completed

matching/assigned -> cancelled (subject to server cancellation policy)
active state -> needs_support (only if the support policy explicitly permits it)
```

State changes must happen through named server commands, not arbitrary `PATCH status`. Each transition validates the actor, current state, assignment ownership and required evidence. A status event is written in the same transaction as the state change.

### Helper application

```text
draft -> submitted -> under_review -> approved
                               |-> more_information_required -> resubmitted
                               |-> rejected -> appeal_requested
approved -> suspended -> reinstated/rejected
```

Approval and photo-check are separate review outcomes. An applicant may update their own editable fields, but changing service or coverage eligibility may require renewed approval. A mobile form submission never sets an approved state.

### Offer acceptance — concurrency critical path

The server must enforce the first-valid-acceptance rule atomically:

1. Start a database transaction.
2. Lock the request row (or use a compare-and-swap transition) and confirm it is still `matching`.
3. Lock/check the helper row and count active assignments within capacity.
4. Re-evaluate server-side approval, photo check, service, area, availability and capacity.
5. Confirm the offer is still active and unexpired.
6. Create the assignment, mark the selected offer accepted, close competing offers and transition the request to `assigned` in the same transaction.
7. Commit and publish an outbox event.

A unique partial index or equivalent database invariant should ensure one active assignment per request. A second helper accepting at the same time receives a conflict response and cannot overwrite the winner. Redis locks alone are not enough to guarantee correctness; the database invariant remains authoritative.

## 5. API contract outline

Version the API (for example `/v1`). Use JSON, TLS, server validation and consistent response envelopes. These are proposed routes, not currently deployed endpoints.

### Authentication and account

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/v1/auth/register` | Create account and begin verification |
| `POST` | `/v1/auth/login` | Authenticate and issue session |
| `POST` | `/v1/auth/refresh` | Rotate refresh token |
| `POST` | `/v1/auth/logout` | Revoke current session |
| `POST` | `/v1/auth/forgot-password` | Start generic password-recovery flow |
| `POST` | `/v1/auth/reset-password` | Consume one-time reset token |
| `POST` | `/v1/auth/verify-email` / `/verify-phone` | Confirm account contact channel |
| `GET` | `/v1/me` | Return the authenticated user's safe profile and roles |
| `PATCH` | `/v1/me/profile` | Update permitted profile fields |

### Customer requests and routines

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/v1/requests` | Validate and create a request; return matching state |
| `GET` | `/v1/requests` | List only the caller's requests |
| `GET` | `/v1/requests/{requestId}` | Return authorised request detail and timeline |
| `POST` | `/v1/requests/{requestId}/cancel` | Apply cancellation policy and record reason |
| `POST` | `/v1/requests/{requestId}/confirm-completion` | Validate customer-only completion token |
| `POST` | `/v1/requests/{requestId}/reviews` | Create or update an eligible review |
| `POST` | `/v1/routines` | Create a recurring schedule |
| `PATCH` | `/v1/routines/{routineId}` | Edit/pause/resume schedule |
| `DELETE` | `/v1/routines/{routineId}` | Cancel future occurrences, not past requests |

### Helper workflows

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/v1/helper-applications` | Submit or resubmit application |
| `GET` | `/v1/helper-applications/me` | Get own application state and safe feedback |
| `PATCH` | `/v1/helper-applications/me` | Update editable application fields |
| `POST` | `/v1/helper-applications/{id}/evidence-upload` | Request short-lived private upload capability |
| `GET` | `/v1/helper/offers` | List currently eligible offers |
| `POST` | `/v1/helper/offers/{offerId}/accept` | Atomically accept an offer |
| `POST` | `/v1/helper/offers/{offerId}/decline` | Decline an active offer |
| `GET` | `/v1/helper/jobs` | List helper's assigned jobs |
| `POST` | `/v1/helper/jobs/{jobId}/status` | Advance an allowed job state |
| `POST` | `/v1/helper/jobs/{jobId}/location` | Append an authorised job-scoped location update |
| `POST` | `/v1/helper/jobs/{jobId}/stop-location` | End location sharing |

### Support and operations

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/v1/requests/{requestId}/support-cases` | Open a request-linked issue report |
| `GET` | `/v1/support-cases` | List the caller's cases or staff-authorised queue |
| `GET` | `/v1/support-cases/{caseId}` | View an authorised case |
| `POST` | `/v1/support-cases/{caseId}/messages` | Add a case message |
| `POST` | `/v1/operations/helper-applications/{id}/decision` | Reviewer-only decision with reason code |
| `GET` | `/v1/operations/requests` | Staff request monitoring with filters and audit logging |
| `POST` | `/v1/operations/support-cases/{id}/assign` | Assign a case to an authorised support agent |

### Payments and payout routes

Use provider-hosted checkout or tokenised payment components. Proposed backend routes include create/confirm payment intent, retrieve a request's payment status, request eligible refund and list helper payout summaries. Provider webhooks must be signature-verified, idempotent and processed asynchronously. Never accept a client assertion that a payment succeeded.

### Response and error format

Success responses should include the requested resource and a request/correlation ID. Errors should be predictable, for example:

```json
{
  "error": {
    "code": "REQUEST_ALREADY_ASSIGNED",
    "message": "This request has already been assigned.",
    "requestId": "server-correlation-id",
    "fieldErrors": []
  }
}
```

Do not expose stack traces, SQL text, provider secrets, internal reviewer notes or whether another user account exists.

## 6. Events, queues and realtime

Use a transactional outbox: write business state and an outbox event in the same database transaction; a worker publishes it and marks delivery. This avoids a successful database commit with a silently missing notification.

Proposed events include `request.created`, `offer.created`, `offer.expired`, `request.assigned`, `request.status_changed`, `routine.occurrence_due`, `helper_application.submitted`, `helper_application.decision_recorded`, `support_case.created`, `payment.updated` and `payout.updated`.

Queue jobs should be idempotent and retry with bounded exponential backoff. Dead-letter repeatedly failing jobs and expose a staff-visible alert. Use queues for offer expiry, routine occurrence creation, notification fan-out, manual identity-image review, webhook processing and payout reconciliation.

Realtime subscriptions must be authorised per resource. A customer may subscribe only to their own request. A helper may subscribe only to their own offer/job. A helper should never receive the customer's completion token or another helper's private data. Reconnects must fetch the canonical server state; realtime messages are hints, not the only source of truth.

## 7. Helper evidence and identity protection

1. Create an application record before accepting evidence.
2. Issue short-lived, single-object upload URLs after authorising the applicant and validating the declared file type/size.
3. Upload directly into private storage; validate ownership, image MIME type, byte size, image signature and checksum. Keep the object private and pending until an authorised admin reviews the application.
4. Move accepted objects to private storage with encryption and access logs.
5. Expose evidence only through short-lived access for specifically authorised reviewers.
6. Store decisions and reason codes; do not overwrite historical review results.
7. Keep public helper profiles free of ID numbers, document images, home addresses and private reviewer notes.
8. Define document expiry, re-verification, retention, deletion and legal hold policy before launch.
9. Record consent version, purpose, timestamp and withdrawal handling.

Do not keep identity documents in public buckets, permanent public URLs or ordinary application logs. The current mobile image-picker URI is not a secure upload mechanism.

## 8. Location and privacy

Location sharing should be request-scoped, purposeful, visible and revocable. Start it only for an eligible active job after permission and product consent. Stop it when the job ends, the helper goes offline or the customer/helper relationship no longer requires it. Do not enable background location by default.

Minimise precision and retention. Store the latest position for map updates and retain a short history only if operationally required. Protect precise coordinates as sensitive data, restrict staff access and never place location in general analytics. Provide a privacy notice explaining when location is collected and who can see it.

A completed job, cancelled request and location session must have explicit retention/deletion rules. Respect account deletion and legal retention obligations without silently keeping raw location forever.

## 9. Payments, pricing and reconciliation

Pricing rules must be defined before coding a quote calculator. Decide by service whether pricing is fixed, quantity-based, distance-based, time-based or quoted after inspection. Show the final amount, currency, fees, tax treatment and cancellation/refund policy before the customer authorises payment.

The server calculates the amount from trusted catalogue/rules; the client cannot set the payable total. Use integer minor units and an ISO currency code. Create payment intent with an idempotency key, rely on signed provider events, and reconcile provider transactions against internal records. Model refunds and helper payouts as separate states. Do not release payout merely because the app received a local completion tap.

Do not store card numbers or CVVs. Keep provider secret keys server-side and rotate them using managed secrets.

## 10. Security, abuse and reliability controls

- Validate every input on the server, including lengths, enums, file sizes and address/location bounds.
- Enforce ownership and role permissions on every read and write.
- Use parameterised queries and safe output encoding.
- Apply rate limits and abuse controls to OTP, password reset, offer acceptance, location, reviews and support messages.
- Add content moderation and reporting for user-generated content before public reviews or message attachments launch.
- Encrypt traffic and sensitive storage; separate production and development credentials.
- Keep secrets out of source control and mobile bundles.
- Maintain migrations, backups, restore drills, structured logs, metrics, tracing and alert thresholds.
- Redact passwords, tokens, document content, completion codes and precise coordinates from logs.
- Use a tested retention schedule for applications, evidence, location, messages, support cases and payment records.

## 11. Testing strategy

### Unit tests

Test validation, state transitions, helper eligibility, capacity calculations, cancellation rules, routine recurrence, consent handling and payment calculations.

### Integration tests

Test database constraints, transaction rollback, offer-expiry workers, webhook signatures, idempotency, evidence upload permissions, notification preference filtering and data deletion.

### Concurrency tests

Run two or more helper acceptance requests against the same request at the same time. Assert exactly one assignment. Test capacity with simultaneous accepts across multiple requests. Verify an expired offer cannot win a race.

### Authorisation tests

Attempt cross-customer request access, cross-helper job access, customer access to helper evidence, helper access to customer completion tokens, support-agent access to unassigned cases and reviewer access without the required permission. All must fail.

### End-to-end scenarios

- Customer registers, verifies account, creates request, receives offer/assignment update, follows job and confirms completion.
- Helper applies, uploads evidence securely, receives review result, becomes eligible only after approval, accepts one matching offer and completes a job.
- Customer cancels within the policy window; helper's offer/assignment and notifications resolve consistently.
- Routine generates one occurrence once, even after worker retry.
- Customer files an issue; support agent replies; the case lifecycle and audit trail update.
- Payment succeeds, fails, is refunded or is disputed without double charge/payout.

## 12. Environment and delivery sequence

Suggested environments: local development, isolated test/staging and production. Each environment has distinct database, object store, Redis namespace, auth keys, webhook secrets, push credentials and map keys. Use managed secret storage and least-privilege service accounts.

Delivery order:

1. Agree pricing, cancellation, refund, verification, privacy and support policies.
2. Freeze the state machines and relational schema; generate migrations and test fixtures.
3. Build authentication, user/role access and profile endpoints.
4. Build helper application submission, evidence storage and reviewer workflow.
5. Build requests, transactional matching, helper offers and job status events.
6. Build routine scheduler, request-scoped location and realtime subscriptions.
7. Build support cases, reviews, notification outbox and delivery preferences.
8. Add payment authorisation/capture, refunds and payout reconciliation after provider and pricing decisions.
9. Complete security review, data-retention/deletion workflows, monitoring and recovery drills.
10. Run staging end-to-end tests and controlled release before enabling real customer transactions.

## 13. Explicit frontend/backend boundary today

The repository now contains an initial API and PostgreSQL implementation under `backend/`, but not every route or provider described in this blueprint. Customer registration, email verification, session lifecycle, safe profile reads, catalogue reads, customer request creation/listing/cancellation and helper application submission/reviewer decisions are implemented. The PostgreSQL migrations for identities, roles, sessions, helper applications/evidence metadata, services/areas, requests/offers/assignments, status events, completion-token hashes, location sessions, routines, reviews, support, notifications, payments/payouts, audit, outbox and idempotency are applied to the dedicated Neighbourhood Help database.

The mobile application is not yet connected to the API: its current sign-in/signup, helper screens, requests, routines, support, reviews and notifications still use local preview state. SMTP is not configured for real verification email delivery. Private evidence object storage and upload URLs, live helper matching/offer workers, helper job-state/location endpoints, realtime subscriptions, push delivery, payment/refund/payout providers and a production operations console remain future work. A reviewer approval is rejected unless clean, privately stored and manually reviewed photo/identity evidence records exist. Do not treat the local app's sample approval, completion code, helper profile or request assignment as real service state. The backend must be deployed, the mobile client wired to it, and end-to-end/security tests completed before any public production use.

