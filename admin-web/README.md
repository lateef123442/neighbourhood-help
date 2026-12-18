# Neighbourhood Help Operations Portal

A separate browser-based, role-gated staff workspace. The customer/helper product remains an Expo React Native app.

## Current functionality in source

- Supabase email/password staff sign-in; no public staff registration.
- Role-aware operations, support and helper-review tabs.
- Helper review queue with private NIN-card and optional supporting-image previews, followed by one application approve/reject decision.
- NIN-card and optional supporting-document uploads with private, application-scoped 120-second previews.
- Approval requires the uploaded NIN-card front image and one admin application decision. The second supporting image is optional.
- Complaints inbox, active-job monitoring, request-scoped GPS route history, payments/records and service/area management for authorised roles.

The portal source is not a public customer website and is not yet deployed to a verified staff URL. The live project has no staff role currently assigned. Do not use it for real reviews until an authorised staff role is assigned and the portal is hosted behind the intended access policy.

## Configure

Create `.env.local` from `.env.example` and provide only:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

The browser must never receive a service-role key or database password. All privileged operations pass through authenticated Edge Functions which re-check staff role and resource ownership.

## Build and run

From this folder:

```bash
npm install
npm run build
npm run dev
```

Deploy `dist/` to a protected staff-only static host after build and role testing. Add the hosted origin to Supabase Auth redirect/site URL settings.

## Staff roles

See [`../docs/ADMIN_ACCESS_SETUP.md`](../docs/ADMIN_ACCESS_SETUP.md). `verification_reviewer` is sufficient for helper identity review; `support_agent` is for support; `operations_admin` is platform-wide. A trusted project owner must assign roles explicitly. There is no role-management UI.

## Private evidence and tracking

- Applicants do not type NIN digits. The portal only opens the private uploaded image through a short-lived signed link; it does not reveal a stored typed NIN.
- NIN-card evidence remains in a private bucket. A short-lived signed image URL is returned only for clean, pending evidence belonging to an application in the current review queue.
- GPS history is tied to a service request and explicit helper consent; the portal does not silently start tracking or claim background tracking.
- Completion codes are never exposed to staff or helpers.
- Payment screens show provider records/status. Live checkout requires a verified Paystack Test-mode transaction before production; automated refunds/transfers are not enabled.


## Applicant identity entry (updated 18 December 2026)

Applicants do not type their NIN into the app. They upload a clear front image of the NIN card/slip. An additional supporting document image is optional. Both uploaded images remain private. An admin opens them through a short-lived reviewer link, then approves or rejects the whole application in one decision. No selfie or profile photo is required.
