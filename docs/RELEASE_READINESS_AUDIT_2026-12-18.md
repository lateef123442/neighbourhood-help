# Neighbourhood Help — release readiness audit

**Audit date:** Friday, 18 December 2026  
**Repository:** `lateef123442/neighbourhood-help`  
**Audited branch:** `redesign/match-pdf`  
**Release decision:** **DO NOT DISTRIBUTE THE APK YET.**

## Scope

Reviewed the mobile entry/account flow, customer location onboarding, helper wizard and upload API, auth callback/session routing, helper account mode selection, helper eligibility and review rules, private evidence endpoints, staff portal reviewer path, Supabase auth/provider state, live storage privacy, database migration history, key Edge Function status, root/package/test workflows, private upload path and release documents.

## Changes made during this audit

- Reworked sign-in and registration into a more guided experience; registration is two steps and customer location onboarding explains permission and detected location.
- Rebuilt the live helper application editor as a five-step wizard. NIN card/slip image is required, extra document is optional; there is no selfie/profile/animal photo upload.
- Removed the unreachable duplicate legacy helper application form so one helper onboarding implementation remains.
- Hid the Google sign-in UI until the Supabase Google OAuth provider is enabled.
- Preserved selected Helper account type on email confirmation so helper applicants enter the Helper workspace; server-side approval still gates actual job access.
- Corrected helper approval wording that incorrectly implied a profile photo was required.
- Corrected `GOOGLE_SERVICES_JSON_BASE64` secret format so GitHub's Android build can restore the Firebase JSON. Secret remains encrypted in GitHub Actions and the file is not committed.
- Added a role-gated staff portal panel with temporary private previews for the NIN-card image and optional supporting image, followed by one application decision.
- The revised database gate requires the NIN-card front image to be uploaded and not rejected. The admin decision approves or rejects the whole application; the second supporting image remains optional.
- Deployed `neighbourhood-help-verification-review` version 8, active, JWT verification enabled, with a clear response for the NIN evidence approval requirement.
- Updated frontend, QA, product, backend, integration and staff-access documents to reflect current state.

## Verified live backend facts

- `helper-verification-evidence` storage bucket is private.
- The helper evidence endpoint validates owner/application scope, image type/size/signature and checksum, then stores uploads privately as pending admin review.
- The reviewer endpoint creates a 120-second signed viewing link for pending evidence attached to an application in the authorised reviewer's queue.
- Applicants do not submit typed NIN digits. The required NIN-card image is the identity evidence reviewed by staff.
- Final approval requires the uploaded `identity_front` NIN-card image and one admin decision. The uploaded image review and application outcome are recorded together in one audited decision.
- The original audited manual helper decision procedure was preserved behind a wrapper; service-role can execute the wrapper and cannot execute the renamed original procedure directly.
- Migration `20261218023000_require_accepted_nin_image` is present in Supabase migration history. The reviewer Edge Function is active v8 with `verify_jwt=true`.
- At audit time, `helper_applications` had 0 rows and active `verification_evidence` had 0 rows.
- Live `user_roles` contained two customer roles and no helper/reviewer/operations/support roles. No reviewer can currently process a real applicant.

## CI and build evidence

A recent mobile workflow on commit `901627d25e7b1a0e3fd45fc795cd41b691a624c9` passed the mobile Node tests, TypeScript check, and Expo Android/iOS bundle exports. Those checks preceded some later backend and staff-portal changes and are not a final sign-off.

The prior APK attempt failed due to a Firebase secret encoding error; the secret format was corrected. Other subsequent APK jobs were cancelled when newer commits arrived. The final current-head APK result, signed-APK verification and uploaded artifact must be checked after this audit's final commits. The browser portal's build must also pass after its reviewer image-view changes.

## Blocking items before user download

1. **No authorised staff reviewer.** The live project has no `verification_reviewer` or `operations_admin` role. A trusted account must be identified and explicitly authorised.
2. **Staff portal not deployed.** The source code and CI do not equal an operational staff URL.
3. **Email deliverability unverified.** Custom SMTP is not configured for reliable confirmation/reset messages.
4. **Google sign-in disabled.** It is hidden in the app and must not be described as available.
5. **Push delivery unverified.** Firebase app config restoration is not the same as FCM v1/APNs delivery setup.
6. **Paystack mode and end-to-end test unknown.** A secret name exists, but Test/Live mode was not confirmed and no controlled transaction was made. No real charges were triggered in this audit.
8. **Physical-device QA not completed.** No complete real Android customer/helper end-to-end test has been performed.
9. **Reproducible dependencies need work.** Root `package.json` has wildcard dependency versions and no root `package-lock.json` in the repository.

## Download decision

The source is materially improved and core automated mobile checks have passed on a recent commit, but the release is still blocked by staff access, portal hosting, provider configuration and missing device QA. Do not describe it as production-ready until the required tests and operational setup are complete.


## Applicant identity entry (updated 18 December 2026)

Applicants do not type their NIN into the app. They upload a clear front image of the NIN card/slip. An additional supporting document image is optional. Both images remain private. An admin opens them through a short-lived reviewer link and makes one approve/reject decision for the application. No selfie or profile photo is required.
