# Neighbourhood Help

A native-first Expo React Native app for customers requesting everyday neighbourhood services and helpers offering approved local services. The mobile client connects to Supabase Auth, PostgreSQL and authenticated Edge Functions.

## Current product flows

**Customer:** sign in/create account → location setup → browse the service catalogue → submit a request → follow matching/assignment → chat and optional foreground location sharing → confirm completion using a customer-only code → review/support.

**Helper:** create account as a helper → confirm email → five-step application (contact, NIN-card image and optional supporting image, services, work areas, final review) → wait for an admin to review and approve → after approval, choose availability and receive eligible nearby offers.

Helper identity rules are deliberate: a clear front image of the NIN card/slip is required; applicants do not type NIN digits. An additional document is optional. The app does not request a selfie, profile photograph or animal photograph. Uploading an image is not approval. An authorised admin inspects the NIN-card image and optional supporting image, then makes one audited approve/reject decision.

## Repository layout

- `App.tsx`: mobile app shell and workspace screens.
- `src/native/EntryFlow.tsx`: sign-in, signup, customer location setup and entry UI.
- `src/native/api.ts`: authenticated Supabase and Edge Function client calls.
- `src/native/model.ts`: typed domain model, request labels and demo data.
- `supabase/functions/`: live app Edge Function source.
- `supabase/migrations/`: tracked PostgreSQL schema and workflow migrations.
- `admin-web/`: separate browser operations/reviewer portal source.
- `.github/workflows/`: mobile tests/bundles, Android APK and admin portal.

## Work branch and builds

The active redesign/release work is on `redesign/match-pdf`. Do not treat `main` or an older APK as containing the current screens. The latest signed APK must be built from the final approved branch head and pass the workflow's signature/launcher checks before distribution.

Mobile CI commands (Node.js 22+):

```bash
npm install
npx expo install --fix
npm test
npm run typecheck
npx expo export --platform android
npx expo export --platform ios
```

Operations portal (from `admin-web/`):

```bash
npm install
npm run build
```

## Current release status — 18 December 2026

**Not production-ready / not cleared for user distribution yet.** Static mobile checks passed on a recent source commit, and the Android workflow has been exercised, but the entire final branch head still needs successful CI, signed APK verification and real-device QA.

Operational blockers:

- Helper identity images are stored in a private bucket and opened by authorised admins through short-lived private links. The images remain private for manual admin review.
- No `verification_reviewer`, `operations_admin` or `support_agent` role has been assigned in the connected Supabase project. A trusted owner must designate a named account.
- The admin/reviewer portal source now includes private previews for both uploaded images and one application approve/reject control, but it is not deployed to a verified staff-only URL or operationally tested.
- Custom SMTP is not configured; email-confirmation/password-reset delivery has not been proven for production.
- Supabase Google OAuth is disabled. The Google sign-in button is intentionally hidden until enabled and tested.
- The Firebase Android build configuration is stored privately for GitHub builds, but FCM v1/EAS and APNs push delivery remain unverified.
- `PAYSTACK_SECRET_KEY` is present in Supabase, but Test-versus-Live mode is unknown and no controlled transaction has been completed. Refunds and helper payouts are not active.
- No full physical-device/end-to-end test pass has been completed.
- Root dependencies still include wildcard versions and there is no root package lockfile, so build reproducibility needs improvement.

See [Frontend Audit](docs/FRONTEND_AUDIT.md), [QA & Release Checklist](docs/QA_AND_RELEASE_CHECKLIST.md), [Backend Status](docs/BACKEND_IMPLEMENTATION_STATUS.md), [Integrations Setup](docs/INTEGRATIONS_SETUP.md), [Admin Access Setup](docs/ADMIN_ACCESS_SETUP.md) and [Release Readiness Audit](docs/RELEASE_READINESS_AUDIT_2026-12-18.md) for verified details.

## Security boundaries

Never put a Supabase service-role key, Paystack secret, Firebase service-account private JSON, SMTP password or database password in Expo client code, `EXPO_PUBLIC_` variables, browser portal config, Git or ordinary chat. Do not make identity documents public or grant staff roles to an unconfirmed account. Keep demo/sample data visibly labelled; a demo helper is not a real approved provider.


## Applicant identity entry (updated 18 December 2026)

Applicants do not type their NIN into the app. They upload a clear front image of the NIN card/slip. An additional supporting document image is optional. The images remain private. An admin opens them through a short-lived reviewer link, then approves or rejects the whole application in one decision. No selfie or profile photo is required.
