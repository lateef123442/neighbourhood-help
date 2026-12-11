# Neighbourhood Help

A local-services coordination platform for everyday errands and household needs in Nigeria.

**Repository:** https://github.com/lateef123442/neighbourhood-help

## Product promise

A customer makes one request. The platform finds an available, approved helper who serves the customer's neighbourhood. Customers should not have to browse provider listings or contact several workers individually.

## Current milestone: responsive frontend

Built with React, TypeScript, Vite and Lucide icons.

The frontend currently includes:
- Responsive landing page and service catalogue
- Search, category filtering and neighbourhood selection
- Sample service request form
- One-time and recurring service schedule selection
- Customer account preview
- Helper onboarding and verification preview
- Automatic-matching product explanation
- Completion-code and payment-release product explanation
- One support-channel product explanation

**Important:** the request form is a frontend preview. It does not send requests, find or contact a real helper, create bookings, process payments, verify identities or transmit support messages.

## Product decisions

### Customer request and matching

1. Customer selects a service, describes the task and chooses a neighbourhood.
2. Backend creates a request and checks only helpers who are approved, active, available, qualified for that service and inside their service area.
3. Matching ranks eligible helpers using configured proximity, service fit, reliability and current workload. It offers the request to one helper at a time, with an expiry and fallback to the next eligible helper.
4. The first helper who accepts is assigned. The customer receives the assigned helper's verified profile and relevant contact/task information.
5. Do not show a list of provider bids, estimated prices or estimated arrival times as the matching experience.

Any actual amount to be charged still needs to be disclosed and accepted at the appropriate payment-confirmation step before charging the customer. The product should not present an estimated price as part of the initial request/matching screen.

### Helper verification

A helper must not become bookable merely by registering. Planned checks:
- Verified phone number
- Clear profile photo and live selfie/liveness check
- Identity document and identity/photo match, handled with privacy and retention controls
- Service-area/neighbourhood validation
- Skill or qualification evidence for regulated or specialist work
- Manual review and explicit approval before activation
- Availability and service capacity managed by the helper

Verification statuses should be explicit (for example: pending, needs-review, approved, rejected, suspended). Suspended or unapproved helpers must never receive requests.

### Completion code and payment release

1. After assignment and job start, generate a random, single-use completion code for the customer.
2. The code is visible only to the customer. The helper must not receive it before the work is complete.
3. When the customer is satisfied, they share the code with the helper.
4. The helper submits the code against the active request.
5. The backend validates the code, task ownership, expiry, attempt limit and unused status, then atomically marks the task complete.
6. Payment release/payout is initiated only after successful validation and payment-provider confirmation. Keep an auditable record of every state change.

Never rely on a frontend-only code check or trust a client-provided "completed" flag. Use secure server-side validation, hashed code storage, expiry, rate limits and replay protection.

### Recurring services

Customers can configure one-off, weekly, every-two-weeks or monthly schedules. Each due occurrence creates a new request and runs the normal matching process; it must not assume that the same helper is always available. Customers can pause, skip, edit or cancel a schedule.

### One support channel

One in-app support thread per request should support questions, service complaints, safety reports and disputes. Keep messages, attachments, evidence, request status and staff actions linked to the request. Support messages must be private to the customer, assigned helper and authorised support staff.

## Suggested backend domain model

- users and customer_profiles
- helper_profiles
- helper_verification_checks
- helper_services
- service_areas
- helper_availability
- service_categories
- service_requests
- request_assignments / assignment_offers
- recurring_schedules
- completion_codes
- payment_intents / payment_events / payouts
- support_threads / support_messages / support_attachments
- audit_events

The database, state transitions and permissions must be designed before enabling real requests or payments.

## Tech stack and local development

- React 18
- TypeScript
- Vite
- Lucide React
- CSS custom properties and responsive layouts

Requirements: Node.js 18+.

```bash
npm install
npm run dev
npm run build
npm run preview
```

## Vercel

The site is a standard Vite frontend:
- Build command: `npm run build`
- Output directory: `dist`
- Install command: `npm install`
- No environment variables are currently required.

`vercel.json` is included with the deployment settings. Connect the GitHub repository to Vercel to enable production deploys from `main` and preview deploys for pull requests.

## Planned stages

1. Complete frontend interactions and accessibility.
2. Design backend schema, API contracts and request state machine.
3. Customer and helper authentication.
4. Helper onboarding, verification and availability.
5. Automatic provider matching and assignment.
6. Recurring schedule engine.
7. Secure payment lifecycle and completion-code verification.
8. In-app support workflow and admin tools.
9. Automated tests, security review and controlled neighbourhood pilot.
