# Neighbourhood Help — product roadmap and delivery specification

This document describes the intended end-to-end product, what the current mobile frontend already demonstrates, and what must be built before a public launch. It is a product plan, not a claim that the future services already exist.

## Product promise

Neighbourhood Help connects a customer who needs a local everyday service with a suitable, approved helper. Customers submit a request and follow its progress; they do not browse providers, compare bids or negotiate in an open marketplace. The platform owns matching, assignment, customer support and the safety rules around completion.

## Current frontend baseline

The repository currently contains an Expo React Native phone-first preview:

- Native welcome, customer sign-in and signup, password-recovery preview and customer onboarding.
- Customer Home, Requests, Routines, Inbox and You tabs, including a dedicated recurring-schedule CRUD flow, cancellation controls and cancelled request history.
- Service request composition, saved/manual address entry, foreground GPS permission and request detail.
- Helper application with contact details, camera/gallery image selection for a profile photo and identity-document front/back, service selection, coverage areas, availability and consent.
- Helper application review status, with media references and evidence checklist stored only as local preview data. A native Trust and Safety guide is available from the customer profile. Applicants can edit their pending application locally and preserve selected evidence references; this does not send a resubmission to reviewers. The notifications view is data-driven from local requests/routines and obeys local preferences, but it does not send remote alerts.
- Helper Home, Requests, Jobs and Profile tabs; demo request acceptance/job progression and a local work-profile editor for name, specialty, skills and neighbourhood coverage.
- Native map markers and a foreground location preview, including clearly labelled simulated movement.
- Local AsyncStorage persistence for the demo. No real accounts, network sync, KYC review, payments or server-side assignment exist yet.

## Screen and user-journey inventory

### Customer journey

1. Welcome: sign in, create an account, view the app preview or apply as a helper.
2. Account: registration, sign in, password recovery, phone/email verification and session management (only the first three UI previews exist today).
3. Onboarding: personal details, neighbourhood, service address and location-permission explanation.
4. Home: service categories, active request, routines and notifications.
5. Create request: choose a service, explain the task, select or enter the address, choose a time window, review and submit.
6. Matching: show a clear waiting state and expected next step; prevent duplicate or conflicting assignments.
7. Request detail: request summary, assigned helper, status timeline, support entry and shared location when available.
8. Completion: customer-only one-time code, review of completed work, issue reporting and receipt.
9. Routines: create, edit, pause, resume and cancel repeat schedules; each occurrence creates a normal request.
10. Inbox and support: request-linked messages, support cases, attachments and response history.
11. Profile: personal details, saved addresses, preferences, privacy controls, notifications, safety centre and sign out.

### Helper journey

1. Apply: contact information, profile photo, identity-document images, service skills, coverage areas, availability and explicit verification consent.
2. Review: application status, missing evidence, resubmission, approval or rejection reason and appeal/support path.
3. Activation: verified profile, approved services and areas, policies, payout onboarding and availability setup.
4. Home: online/offline switch, capacity, earnings summary and active jobs.
5. Request offers: only offers passing every eligibility rule; accept/decline and explain expiry or unavailability.
6. Jobs: accepted job details, customer instructions, route/directions, status progression and issue reporting.
7. Completion: mark work ready for customer confirmation; the customer's private completion code is never shown in helper screens.
8. Profile: services, skills, areas, schedule, documents, verification status, ratings, support and payout details.

### Operations and administration journey — read-only concept preview only

- Secure staff sign-in, role-based permissions and audit history. The current read-only concept screen shows Overview, Requests, Helpers and Issues but does not authenticate staff or perform operational actions.
- Helper application queue with document review, image comparison, approval/rejection, notes, expiry and re-verification.
- Service and coverage-area catalogue management.
- Live request, assignment, cancellation and dispute dashboard.
- Customer/helper support case management and safety escalation.
- Payment, refund, payout and reconciliation views.
- Fraud signals, account restrictions, retention requests and privacy-request handling.
- Operational reporting with access controls and export logging.

## Non-negotiable marketplace rules

1. A helper must be approved and photo-checked, active, available, eligible for the service and area, and below capacity before receiving an offer.
2. The server, not the device, is authoritative for eligibility and matching.
3. Assignment must be atomic: the first valid acceptance wins; all other offers close consistently.
4. Customers do not choose between helper bids or see private helper documents.
5. The one-time completion code is generated and validated server-side and shown only to the customer.
6. Location is shared only for a legitimate active request, with clear permission and visibility. Background tracking requires separate product, platform and legal review.
7. A submitted application is not an approved helper. Selecting an image is not identity verification.
8. Routine occurrences still pass through the same matching and safety gates as one-off requests.

## Delivery stages

### Stage A — native frontend foundation

Status: implemented as a local preview, including request cancellation/history, routine create/edit/pause/resume/delete, local five-star service reviews, helper work-profile editing, local notification preference controls, a Trust and Safety screen, and a Data & Privacy screen with an explicit local preview reset. A dependency-free Node test suite now covers core helper eligibility and request-label rules in CI. Continue refining accessibility, empty/error/loading states, small-screen behavior, input validation, navigation recovery and real-device testing.

### Stage B — helper application and trust UI

Status: initial frontend includes camera/gallery selection, evidence checklist, local helper work-profile editing, Trust and Safety guidance, and a read-only operations dashboard concept. The actual staff console, review actions and role-based access are not implemented. Remaining UI work includes document expiry/type fields, explicit consent versions, reviewer-facing status reasons and an accessible privacy explanation. The edit form exists locally, but real reviewer resubmission and review history still require backend workflows. Do not use real ID images before secure upload and retention controls exist.

### Stage C — backend foundation

Build a documented API and persistent database. Define customer, helper, helper application, verification evidence, service, coverage area, request, offer, assignment, routine, message, notification, payment, payout, support case and audit-event records. Use migrations, constraints, server-side validation, idempotency keys and environment-specific configuration.

### Stage D — authentication and authorisation

Implement secure registration and sign-in, email/phone verification, session refresh/revocation, password reset, account recovery, role-based authorisation and rate limiting. Never store plaintext passwords or rely on client-side role flags.

### Stage E — helper verification and operations console

Implement secure, encrypted document upload, private object storage, short-lived access, staff-only review, manual/third-party checks as appropriate, approval history, rejection/resubmission, document expiry, deletion schedules and audit logs. Define who can view identity data and why.

### Stage F — request matching and real-time jobs

Move eligibility and matching to the server. Add offer expiry, atomic acceptance, capacity reservation, cancellation rules, customer/helper state synchronisation, presence, reconnect handling and real-time request updates. Add push notifications for important state changes.

### Stage G — location and maps

Use authenticated, request-scoped location updates; minimize precision and retention; provide visible sharing controls and stop-sharing behavior. Decide whether background location is genuinely required before implementing it. Configure native map keys for release builds and test location failure, poor GPS and revoked permission paths.

### Stage H — payments and payouts

Select a payment provider and define pricing, authorisation, capture, refunds, failed payments, chargebacks, helper commissions, payout schedules, reconciliation and webhook signature validation. Keep payment secrets on the server and use idempotent webhook handling. Do not collect card details directly in the app.

### Stage I — support, safety and reliability

Build real support cases, emergency/safety escalation, blocking/reporting, dispute workflows, service quality monitoring, abuse controls, backups, observability, incident response and disaster recovery.

### Stage J — launch readiness

Complete privacy policy and terms, data inventory and retention schedules, consent design, accessibility audit, localisation, performance and network testing, device/OS matrix, automated unit/integration/end-to-end tests, security review, store assets, crash reporting, release signing, staged rollout and rollback plan.

## Production quality checklist

- Every screen has loading, empty, success, validation, offline and recoverable-error states where applicable.
- Inputs are keyboard-safe, accessible, labelled and sized for touch; critical actions have confirmation and clear outcomes.
- Server-side validation and authorisation protect every state-changing API.
- Sensitive identity and location data are encrypted in transit and at rest, access-limited, audited and deleted on schedule.
- Matching and completion-code rules are enforced on the server and covered by concurrency/security tests.
- Push notifications never expose private identity details or completion codes.
- Analytics are minimised and do not capture passwords, document images, precise location or private message content.
- Automated checks cover Android and iOS; release builds are tested on physical devices before store submission.

## Explicitly not production-ready in the current repository

Customer reviews can be created or edited against a completed request in the local preview; public ratings, moderation and helper reputation aggregation require backend services. Request-linked issue reports can be recorded, edited and reopened from the Inbox locally; they are not routed to an operations agent.

The current project is a single-device frontend preview. Sign-in does not authenticate with a server, password reset sends no email, helper documents are not uploaded or verified, helper approval is not performed, job matching is local demo logic, data does not sync across phones, support replies are simulated, notifications are not push notifications, payments and payouts are not connected, and location sharing is foreground-only. A successful TypeScript check or Expo bundle export is not an App Store or Play Store release build.
