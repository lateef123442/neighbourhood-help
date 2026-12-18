# Neighbourhood Help — frontend audit and completion gate

**Audit date:** 18 December 2026  
**Release status:** **Not cleared for APK distribution or public launch.**  
**Working branch:** `redesign/match-pdf`

## What is implemented in the current source

### Entry and account journey

- A refreshed sign-in screen with email/password entry, password reset access and a separate helper entry path.
- Account creation is a guided two-step flow: choose Customer or Helper and enter contact details, then set email/password.
- Confirm-password duplication has been removed. Passwords must still meet the configured 10-character minimum.
- Customer setup is a two-step location journey with permission explanation, detected-location status/map and a final account summary.
- The Google sign-in button is deliberately hidden while Supabase Google OAuth is disabled. Firebase configuration alone does not activate Supabase Google sign-in.

### Helper application and identity review

- The live helper editor is a five-step wizard: contact details, identity, services, work coverage and review/consent.
- The applicant uploads a clear image of the front of their NIN card/slip; they do not type or enter NIN digits. An additional supporting document is optional. No selfie, profile photograph or animal photograph is requested.
- The NIN image is uploaded through the existing authenticated signed-upload path into the private `helper-verification-evidence` bucket. The image is quarantined until malware scanning succeeds.
- The browser staff portal has a role-gated helper-review queue, a short-lived private NIN-card image preview, separate accept/reject evidence decisions and call/WhatsApp contact confirmation. New applicants do not submit typed NIN digits.
- Server-side approval now requires a scan-clean, reviewer-accepted `identity_front` NIN image and manual contact confirmation. The applicant does not type the NIN; an authorised reviewer inspects the uploaded NIN-card image. The additional document is not required.
- Helper accounts selected at signup now open in Helper mode after email confirmation. The server still blocks job access until approval and eligibility checks pass.

### Main customer and helper workspaces

The app is a hybrid native implementation. Signed-in customer/helper flows use Supabase Edge Functions for the supported request, matching, job, schedule, support, privacy, notification and payment operations. Seeded demo screens/data remain in the source and must stay visibly labelled as previews; demo records are not proof of a real account, helper or transaction.

## Checks that have run

- The mobile CI workflow passed its Node domain tests, React Native TypeScript check and Expo Android/iOS bundle exports on the helper-account mode fix commit (`901627d`).
- Earlier APK failures exposed and led to fixes for a TypeScript callback mismatch, an invalid icon name and the base64 format of the private Firebase build secret.
- The operations portal now has an automated typecheck/build workflow. The evidence-review UI changes must pass that workflow on the current branch head before they are considered validated.
- The approval migration and updated verification-review Edge Function have been applied/deployed. The function is active with JWT verification enabled.

A passing typecheck or bundle export is not an end-to-end test. These checks do not prove that email delivery, document scanning, staff review, push notifications, payments or real device permissions work.

## Remaining frontend and release checks

- [ ] Install and inspect the newest signed APK on a physical Android device after all required backend/provider gates are cleared.
- [ ] Test fresh customer registration, confirmation link, sign-in, sign-out, password reset and session restoration.
- [ ] Test Helper registration, confirmation return, all five wizard steps, camera/gallery permissions, image selection/removal, required NIN image validation and optional attachment.
- [ ] Test an uploaded NIN image through quarantine, malware scan, staff preview, evidence accept/reject and final approval on real accounts.
- [ ] Test customer request creation, scheduling, matching, helper offer, assignment, chat, foreground tracking, completion code and customer confirmation end to end.
- [ ] Test payment with an explicitly confirmed Paystack Test key and a controlled test request. Do not make a live charge.
- [ ] Check responsive layouts, safe areas, keyboard avoidance, font scaling, screen-reader labels, touch targets, offline/reconnect behaviour and reduced-motion settings on device.
- [ ] Run the current admin-web typecheck/build after the evidence-review UI commit and verify the staff portal on a deployed/staging origin.
- [ ] Confirm the release APK artifact belongs to the latest branch commit and passes the workflow's signed-APK verification step.

## Release-blocking operational dependencies

1. The private ClamAV evidence scanner source exists but is **not deployed** to a private container host. Until it is deployed and healthy, uploaded ID images remain quarantined and cannot be opened by reviewers.
2. The live Supabase project has no `verification_reviewer`, `operations_admin` or `support_agent` role assigned. The staff portal has no authorised operator yet. A trusted account must be explicitly selected and granted the appropriate least-privilege role.
3. The staff portal code is not publicly deployed. CI builds the portal, but there is no verified production URL.
4. Custom SMTP is not configured in Supabase Auth; confirmation/reset email delivery has not been verified for production use.
5. Supabase Google OAuth is disabled. The Google button remains hidden.
6. Firebase Android configuration is stored securely for GitHub builds, but FCM v1 service-account credentials/EAS delivery and iOS APNs delivery have not been verified.
7. The Paystack secret exists in Supabase, but its Test/Live mode is unknown and no controlled end-to-end transaction has been completed. Refunds and helper payouts are not activated.
8. Twilio/phone OTP is not configured. The helper process currently relies on authorised manual call/WhatsApp confirmation.
9. No full UI end-to-end suite or physical-device QA has been completed.

## Audit conclusion

The entry and helper forms have been redesigned in source, and the most recent mobile static checks passed. This is **not yet a release-ready app**. Do not distribute the APK until the scanner, authorised reviewer, staff portal deployment, email delivery and device/payment checks above are addressed or explicitly scoped out of the intended release.
