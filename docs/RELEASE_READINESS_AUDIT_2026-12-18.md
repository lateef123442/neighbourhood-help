# Neighbourhood Help — release readiness audit

**Audit date:** Friday, 18 December 2026  
**Repository:** `lateef123442/neighbourhood-help`  
**Audited branch:** `redesign/match-pdf`  
**Release decision:** **DO NOT DISTRIBUTE THE APK YET.**

## Scope

Reviewed the mobile entry/account flow, customer location onboarding, helper wizard and upload API, auth callback/session routing, helper account mode selection, helper eligibility and review rules, private evidence endpoints, staff portal reviewer path, Supabase auth/provider state, live storage privacy, database migration history, key Edge Function status, root/package/test workflows, scanner source and release documents.

## Changes made during this audit

- Reworked sign-in and registration into a more guided experience; registration is two steps and customer location onboarding explains permission and detected location.
- Rebuilt the live helper application editor as a five-step wizard. NIN card/slip image is required, extra document is optional; there is no selfie/profile/animal photo upload.
- Removed the unreachable duplicate legacy helper application form so one helper onboarding implementation remains.
- Hid the Google sign-in UI until the Supabase Google OAuth provider is enabled.
- Preserved selected Helper account type on email confirmation so helper applicants enter the Helper workspace; server-side approval still gates actual job access.
- Corrected helper approval wording that incorrectly implied a profile photo was required.
- Corrected `GOOGLE_SERVICES_JSON_BASE64` secret format so GitHub's Android build can restore the Firebase JSON. Secret remains encrypted in GitHub Actions and the file is not committed.
- Added a role-gated staff portal NIN-image review panel using temporary private URLs and separate accept/reject decisions.
- Applied a database gate requiring the NIN-card evidence to be malware-scan clean and reviewer accepted before final approval. The second supporting document remains optional.
- Deployed `neighbourhood-help-verification-review` version 8, active, JWT verification enabled, with a clear response for the NIN evidence approval requirement.
- Updated frontend, QA, product, backend, integration and staff-access documents to reflect current state.

## Verified live backend facts

- `helper-verification-evidence` storage bucket is private.
- The helper evidence endpoint validates owner/application scope, file type/size/signature and checksum, then quarantines uploads.
- The reviewer endpoint only creates a 120-second signed viewing link for evidence that belongs to an application in the reviewer's queue, is scan-clean and pending human review.
- Manual typed-NIN storage uses a Vault-backed encrypted record; reviewer reveal is audited.
- Final approval requires uploaded NIN-card image inspection and manual contact confirmation. The newly applied migration also requires a clean and accepted `identity_front` evidence record.
- The original audited manual helper decision procedure was preserved behind a wrapper; service-role can execute the wrapper and cannot execute the renamed original procedure directly.
- Migration `20261218023000_require_accepted_nin_image` is present in Supabase migration history. The reviewer Edge Function is active v8 with `verify_jwt=true`.
- At audit time, `helper_applications` had 0 rows and active `verification_evidence` had 0 rows.
- Live `user_roles` contained two customer roles and no helper/reviewer/operations/support roles. No reviewer can currently process a real applicant.

## CI and build evidence

A recent mobile workflow on commit `901627d25e7b1a0e3fd45fc795cd41b691a624c9` passed the mobile Node tests, TypeScript check, and Expo Android/iOS bundle exports. Those checks preceded some later backend and staff-portal changes and are not a final sign-off.

The prior APK attempt failed due to a Firebase secret encoding error; the secret format was corrected. Other subsequent APK jobs were cancelled when newer commits arrived. The final current-head APK result, signed-APK verification and uploaded artifact must be checked after this audit's final commits. The browser portal's build must also pass after its reviewer image-view changes.

## Blocking items before user download

1. **Scanner not deployed.** Without the private ClamAV worker, uploaded NIN images stay quarantined and cannot be reviewed.
2. **No authorised staff reviewer.** The live project has no `verification_reviewer` or `operations_admin` role. A trusted account must be identified and explicitly authorised.
3. **Staff portal not deployed.** The source code and CI do not equal an operational staff URL.
4. **Email deliverability unverified.** Custom SMTP is not configured for reliable confirmation/reset messages.
5. **Google sign-in disabled.** It is hidden in the app and must not be described as available.
6. **Push delivery unverified.** Firebase app config restoration is not the same as FCM v1/APNs delivery setup.
7. **Paystack mode and end-to-end test unknown.** A secret name exists, but Test/Live mode was not confirmed and no controlled transaction was made. No real charges were triggered in this audit.
8. **Phone OTP/Twilio not configured.** Helper approval currently uses a manual reviewer call/WhatsApp check.
9. **Physical-device QA not completed.** No complete real Android customer/helper end-to-end test has been performed.
10. **Reproducible dependencies need work.** Root `package.json` has wildcard dependency versions and no root `package-lock.json` in the repository.

## Download decision

The source is materially improved and core automated mobile checks have passed on a recent commit, but the release is still blocked by operational trust/verification dependencies and missing device QA. Do not install this as a user-ready app yet. A diagnostic APK may be used only by an explicitly informed internal tester, with the scanner/reviewer/email/payment limitations understood; this is not the release the user requested.


## Applicant identity entry (updated 18 December 2026)

Applicants do not type their NIN into the app. They upload a clear front image of the NIN card/slip. An additional supporting document image is optional. The required image is private, quarantined until a malware scan passes, then opened through a short-lived reviewer link for a separate accept/reject decision. Contact confirmation is performed separately. No selfie or profile photo is required.
