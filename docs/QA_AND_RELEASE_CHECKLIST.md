# Neighbourhood Help — QA and Release Checklist

**Status:** Test plan for the current Expo mobile preview and future production release. Passing the current CI workflow does not certify the app for public launch.

## 1. What CI checks today

The GitHub Actions workflow `.github/workflows/frontend-build.yml` runs:

1. Install Node dependencies.
2. Align compatible packages with the installed Expo SDK.
3. Run the built-in Node domain tests in `tests/model.test.mjs`.
4. Run TypeScript with `npm run typecheck`.
5. Export the Android JavaScript bundle with Expo.
6. Export the iOS JavaScript bundle with Expo.

The Node test suite currently checks helper eligibility gates (approval, photo-check, availability, service, area and capacity), helper working-day/time windows, service lookup fallback, request status labels, customer cancellation boundaries, completion state/code validation and initial review/support data. The current CI exports JavaScript bundles; it does not build installable APK/AAB or IPA artifacts and does not run simulator/device UI automation.

## 2. Local development setup

Use Node 22 and a compatible npm version. From the repository root:

```bash
npm install
npx expo install --fix
npm test
npm run typecheck
npx expo start
```

Open the project in Expo Go on a physical device by scanning the QR code. Keep the phone and development computer on a reachable network. For device-only debugging, read the Expo terminal output and Metro logs. Never put private API keys or production secrets into `app.json`, source files or client-side environment variables.

## 3. Customer journey checklist

### Entry and profile

- [ ] Welcome screen is readable and all entry actions respond.
- [ ] Customer sign-in preview rejects an invalid email and empty password.
- [ ] Customer signup requires a name, valid email, password length and matching confirmation.
- [ ] Password recovery clearly explains that no email is sent in this preview.
- [ ] Customer onboarding can complete with and without an optional phone/address.
- [ ] App can sign out and return to welcome without losing local saved preview state.

### Request lifecycle

- [ ] Customer can start a new request from Home and Requests.
- [ ] Request form supports ASAP and a future date/time and the review screen allows edit or confirm before local creation.
- [ ] Service selection, instructions, address and preferred window validate correctly.
- [ ] A saved address can be selected and a new address can be saved.
- [ ] Location is requested only after the user uses the location feature; denial does not block manual address entry.
- [ ] Matching state, assigned helper, request timeline and map display are clear.
- [ ] Customer can cancel only while the local state is matching or assigned.
- [ ] Cancelled request appears in the Cancelled filter and shows a terminal cancelled explanation.
- [ ] Customer-only completion code is never shown in the helper workspace.
- [ ] Completion can be confirmed and a review can be created/edited.
- [ ] A request-specific issue can be created, reopened and updated from the Inbox.

### Routines, inbox and preferences

- [ ] Customer can create, edit, pause, resume and delete a routine.
- [ ] Routine changes do not silently create a one-off request.
- [ ] Routine first-visit date/time is a real native picker value and past times are rejected.
- [ ] Deleting a routine does not delete an already separate request.
- [ ] Notification settings can be changed and remain saved after a restart.
- [ ] In-app activity feed reflects local requests and active routines and respects category preferences.
- [ ] The UI does not claim that remote push, SMS or email has been sent.
- [ ] Help Centre, Payments & Receipts, Trust and Safety and Data & Privacy screens are reachable.
- [ ] Payments screen shows no fake prices, methods, charges or receipts.
- [ ] Reset to sample data requires confirmation, restores seeded demo records and returns to the sample workspace; it does not claim to delete an online account.

## 4. Helper journey checklist

- [ ] Helper application validates contact details, at least one service, at least one coverage area and verification consent.
- [ ] Camera and photo-library permissions are requested only when the related action is used.
- [ ] User can select and remove profile/identity image previews.
- [ ] The application status screen lists available evidence and clearly states that no real review or upload occurred.
- [ ] Pending application details can be edited without changing the application to approved.
- [ ] Helper demo workspace is explicitly a seeded preview; preview access is not approval of the submitted application.
- [ ] Helper can edit local name, specialty, services and coverage areas.
- [ ] Helper can set working weekdays and start/end time; local offer eligibility respects the saved window.
- [ ] Helper Notifications show matching offers and only that helper’s active jobs.
- [ ] Earnings & Payouts screen shows no invented balances or payout history.
- [ ] Help Centre answers match the helper journey.
- [ ] Online/offline switch changes the local preview availability.
- [ ] Only eligible demo requests appear according to approval, photo-check, availability, service, area and capacity rules.
- [ ] Helper can accept/decline an eligible demo request and progress a job.
- [ ] Location sharing requires permission, is labelled clearly and is only foreground in the current preview.
- [ ] Simulated movement is never labelled as device GPS.
- [ ] Helper profile can access Trust and Safety and Data & Privacy.
- [ ] Helper support Inbox shows only helper-specific messages and does not display customer support messages.
- [ ] Helper support Inbox returns to the correct originating screen.

## 5. Operations preview checklist

- [ ] Operations preview is reachable from Welcome without entering the customer or helper workspace.
- [ ] There are no permanent unread dots when read/unread state is not implemented.
- [ ] Customer and helper notification feeds show role-relevant items only.
- [ ] Overview, Requests, Helpers and Issues tabs can be selected.
- [ ] Metrics derive from locally available demo data rather than being presented as live business numbers.
- [ ] The application list is a local preview only.
- [ ] No approve, reject, document-open, payout or user-ban control is exposed.
- [ ] Read-only preview is not described as a production admin portal.

## 6. Physical device test matrix

Before any release candidate, test on at least one supported Android phone and one iPhone, then broaden the matrix based on the declared minimum OS versions.

- [ ] Fresh installation and first launch.
- [ ] Existing local state after force-close/reopen and device restart.
- [ ] Small screen, large screen, safe areas, notches and different font scaling.
- [ ] Keyboard does not hide form fields, selected values or primary actions.
- [ ] Camera permission allow/deny/revoke and no-camera hardware path.
- [ ] Photo-library permission allow/deny/revoke and a large image selection.
- [ ] Location allow/deny/revoke, approximate/poor accuracy and unavailable GPS.
- [ ] Network loss/reconnect (the preview is local; record any misleading network-dependent UI).
- [ ] Rapid repeated taps on submit, accept, cancel, save and delete actions.
- [ ] App background/foreground during a job screen; confirm no false background-location claim.
- [ ] Screen reader labels, button roles, selected/checked states, contrast and touch target sizes.
- [ ] Enable OS Reduce Motion and confirm screen route transitions do not animate movement.
- [ ] Entry routes and main app routes use restrained transitions; reduced-motion behaviour is still a release check.
- [ ] App restart after a routine, issue report or review is saved.
- [ ] Rapid repeated taps on request, routine, support message, issue report and review submissions do not create duplicate local records.

## 7. Production release blockers

Do not launch real customers or helpers until the following are built and independently reviewed:

- [ ] Production API, database schema/migrations, backups and recovery drills.
- [ ] Secure authentication, verified email/phone, session management, reset and account deletion.
- [ ] Server-enforced role/resource authorisation and abuse/rate controls.
- [ ] Encrypted private evidence upload, malware scanning, staff review, consent versioning, retention and deletion.
- [ ] Operations console with least-privilege staff roles and immutable audit logs.
- [ ] Server-side helper eligibility, offer expiry, atomic first-acceptance and capacity reservation.
- [ ] Server-side request timeline and customer-only completion token handling.
- [ ] Request-linked support routing, case ownership, safety escalation and dispute resolution.
- [ ] Push notification service, delivery receipts, preferences and retry/dead-letter handling.
- [ ] Real routine scheduler with idempotent occurrence generation.
- [ ] Request-scoped location service, explicit sharing controls, minimised retention and privacy review.
- [ ] Payment provider selection, pricing, refunds, chargebacks, helper payouts and reconciliation.
- [ ] Terms, privacy notice, consent and retention policy reviewed for the actual operating regions.
- [ ] Security test, penetration review, dependency scan and fix/exception review.
- [ ] Crash reporting, monitoring, alerting, incident response and support coverage.
- [ ] Automated unit, integration, concurrency, authorisation and end-to-end tests.

## 8. Release build path

After release blockers are satisfied:

1. Set the app identifier, version/build number and supported OS versions.
2. Configure production API endpoints, map credentials and provider settings through secure build-time configuration.
3. Configure Apple/Google signing and Expo EAS build profiles.
4. Build internal Android and iOS release candidates.
5. Test those signed binaries on physical devices; Expo Go behavior alone is not enough.
6. Verify permissions text, app privacy disclosures, screenshots, icons, store metadata and support contact.
7. Release to a small internal/test group, monitor crash/error rates and roll back if needed.
8. Expand rollout gradually after support and incident procedures are staffed.

## 9. Current build status wording

Safe wording: “The Expo app passes the configured domain tests, TypeScript check and Android/iOS JavaScript bundle exports.”

Do not say: “The APK is ready”, “The app is live”, “Identity verification is working”, “Payments are enabled”, “Helpers are approved”, or “The app is production-ready” unless those statements are independently true and verified.
