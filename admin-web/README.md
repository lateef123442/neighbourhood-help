# Neighbourhood Help Operations Portal

A separate browser-based, role-gated staff workspace. The customer/helper product remains an Expo React Native app.

## Current functionality in source

- Supabase email/password staff sign-in; no public staff registration.
- Role-aware operations, support and helper-review tabs.
- Helper review queue showing contact details, availability preference, requested services and the working neighbourhoods selected by the applicant, with private NIN-card and optional supporting-image previews before one application approve/reject decision.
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


## Deploy on Vercel

1. In Vercel, choose **Add New → Project** and import `lateef123442/neighbourhood-help` from GitHub.
2. Set **Root Directory** to `admin-web` (not the repository root, `backend`, or the mobile app folder). Set the Vercel **Production Branch** to `redesign/match-pdf`, because that is where the current admin portal work is committed.
3. Keep the framework as **Vite**. The included `vercel.json` sets `npm install`, `npm run build`, and the `dist` output directory.
4. Add these Production environment variables in the project settings:
   - `VITE_SUPABASE_URL` = `https://czfkfufhpigdxgaooaua.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = the Supabase project's publishable key (or its legacy anon public key if that is what the project exposes).
5. Deploy. After Vercel gives you a domain, add that exact HTTPS URL to Supabase Authentication → URL Configuration → Additional Redirect URLs (for example `https://your-admin-project.vercel.app/**`). Keep the existing Site URL and the mobile redirect `neighbourhoodhelp://auth/callback`; do not replace the mobile app callback with the Vercel URL. Add the Vercel preview URL pattern only if you intend to test preview deployments.
6. Open the deployed URL and sign in with an existing active account that has `verification_reviewer` or `operations_admin`. There is no public staff registration. The backend checks the role again for every protected action.

Only the Supabase URL and publishable/anon public key belong in Vercel's `VITE_` variables. **Never** add `SUPABASE_SERVICE_ROLE_KEY`, a database password or any server secret to Vercel's browser environment.

## Staff roles

See [`../docs/ADMIN_ACCESS_SETUP.md`](../docs/ADMIN_ACCESS_SETUP.md). `verification_reviewer` is sufficient for helper identity review; `support_agent` is for support; `operations_admin` is platform-wide. A trusted project owner must assign roles explicitly. There is no role-management UI.

Working neighbourhoods are names the helper manually adds or selects in the application. They describe where the helper is willing to accept work, not the helper’s current GPS location. The staff review page lists those areas separately from the services offered.

## Private evidence and tracking

- Applicants do not type NIN digits. The portal only opens the private uploaded image through a short-lived signed link; it does not reveal a stored typed NIN.
- NIN-card evidence remains in a private bucket. A short-lived signed image URL is returned only for pending evidence belonging to an application in the current authorised review queue.
- GPS history is tied to a service request and explicit helper consent; the portal does not silently start tracking or claim background tracking.
- Completion codes are never exposed to staff or helpers.
- Payment screens show provider records/status. Live checkout requires a verified Paystack Test-mode transaction before production; automated refunds/transfers are not enabled.


## Applicant identity entry (updated 18 December 2026)

Applicants do not type their NIN into the app. They upload a clear front image of the NIN card/slip. An additional supporting document image is optional. Both uploaded images remain private. An admin opens them through a short-lived reviewer link, then approves or rejects the whole application in one decision. No selfie or profile photo is required.
