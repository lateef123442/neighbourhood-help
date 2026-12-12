# Neighbourhood Help — Frontend Audit and Completion Gate

**Scope:** Expo React Native frontend audit. Backend implementation has now started separately under `backend/` at the product owner’s direction; this does not close the frontend audit gate. The mobile UI is still a local preview and has not been connected to the deployed API. A screen existing in code is not proof that it has been visually or interactively verified on a device.

## Current audit result

The main customer, helper and read-only operations journeys are represented by native screens. Recent changes added real request date/time selection and a pre-submit review, recurring schedule date/time selection, helper work-hour rules, request completion/cancellation guards, location stop controls, accessibility labels, role-specific notifications and entry-screen transitions. Automated Node tests, TypeScript and Android/iOS JavaScript bundle exports run in GitHub Actions.

**Frontend sign-off is still open.** A source-level review and successful bundle export do not prove that every layout, animation, touch target, keyboard interaction, OS permission flow or accessibility behaviour renders correctly. Those require visual/runtime review. Backend work is now proceeding in parallel, but the mobile app must remain clearly identified as a local preview until API integration and physical-device QA are complete.

## 1. Screen inventory

### Entry and account journey

| Screen / flow | Current behaviour | Boundary |
|---|---|---|
| Welcome | Customer sign-in/signup, helper application, customer demo, read-only operations preview | Local preview entry |
| Customer sign-in | Email validation and password field | Does not authenticate with a server |
| Customer signup | Name, email, phone, password and confirmation | Password is not stored; no account is created remotely |
| Password recovery | Email validation and confirmation screen | No reset email is sent |
| Customer onboarding | Profile, neighbourhood and address/location explanation | Saves local profile fields |
| Helper application | Contact, camera/gallery image selection, services, areas, availability and consent | Image URIs remain local; no secure upload or identity verification |
| Helper application confirmation/status | Pending state, evidence summary and editable application details | No reviewer is notified; no approval is performed |
| Approved helper demo | Opens seeded sample helper workspace | This does not approve the user's application |

### Customer workspace

| Screen | Current behaviour | Boundary |
|---|---|---|
| Home | Services, active request, routines, notifications entry | Demo data and local state |
| Service selection/request form | Service, instructions, address, ASAP or scheduled date/time | Native date/time picker; no remote booking |
| Request review | Summary before final local request creation | Does not show a price or choose a provider |
| Requests | All, active, completed and cancelled filters | Local request records |
| Request detail | Progress, helper summary, map, cancellation, completion, review and issue report | Local state; no real assignment or server token |
| Completion | “Ready to confirm” is distinct from “Completed”; customer action is guarded and confirmed | Six-digit preview code is only displayed in the customer view |
| Review | Five-star rating and optional comment; can be edited | Local only; not published or sent to helper |
| Issue report | Request-linked category and description; can be reopened/edited from Inbox | Local only; no agent receives the report |
| Routines | Create/edit/pause/resume/delete, frequency and first visit date/time | Schedule is stored locally; no background occurrence scheduler |
| Inbox | Demo customer support conversation and locally saved issue reports | No live support delivery |
| Notifications | Request/routine activity feed respecting local customer preferences | No push/SMS/email delivery |
| Saved addresses | Add, de-duplicate, select and confirm removal | Local only |
| Profile editor | Name, valid email and phone | No account verification |
| Notification preferences | Request updates, routine reminders and community news switches | Local preference state only |
| Help Centre | Customer FAQ with expandable answers and contact-support route | Content is static preview guidance |
| Payments & receipts | Explicit unavailable state and future capability list | No pricing, checkout, card storage or receipts |
| Trust and Safety | Completion code, helper checks, location and privacy guidance | Guidance only; no live emergency/support operation |
| Data & Privacy | Explains local AsyncStorage, foreground location and reset-to-sample-data action | Reset restores seeded demo data; it is not a real account deletion/privacy-request service |

### Helper workspace

| Screen | Current behaviour | Boundary |
|---|---|---|
| Home | Online/offline switch, eligible offers and active jobs | Local matching preview |
| Requests | Eligible offers; can accept or decline | Matching rule is client-side demo logic |
| Jobs | Assigned jobs and progress | Local state only |
| Job detail | Directions, status progression, map, GPS sharing and simulated route | Foreground-only device location; no backend location service |
| Location sharing | Explicit start/stop, request-scoped foreground watch and “last shared” state after stop/restart | No background tracking or other-device live sync |
| Profile | Seeded demo profile, availability and workspace navigation | Demo helper is not a real verified account |
| Work-profile editor | Name, specialty, services and areas | Local profile; not submitted for review |
| Working hours | Weekdays and start/end time | Local matching preview now checks the saved day/time window |
| Helper notifications | Eligible offers and own active jobs only | Local activity; no remote push/offer delivery |
| Support inbox | Separate helper-only demo conversation with its own local message state | Never renders customer messages; no live support delivery |
| Earnings & payouts | Explicit unavailable state and future payout capability list | No balances, income calculations or payouts |
| Help Centre | Helper-specific FAQ and support route | Static preview guidance |
| Application status/edit | Shows pending application and local evidence references; permits edits | Does not contact a reviewer or change approval state |
| Trust and Safety / Data & Privacy | Same safety and local-data guidance as customer workspace | No production safety operations |

### Operations concept

| Screen | Current behaviour | Boundary |
|---|---|---|
| Overview | Counts local preview requests/issues and application presence | Not live operational metrics |
| Requests | Read-only local request list | No assignment or override controls |
| Helpers | Read-only application presence | No evidence viewing or approve/reject action |
| Issues | Read-only local issue reports | No case assignment or agent replies |

The operations concept has no staff authentication, private-document access, account-control actions or audit log. A production staff console is still future work.

## 2. Important interaction rules now covered in source/tests

- Customers cannot cancel after helper travel has begun; the local cancellation guard only permits matching or assigned requests.
- A request can be confirmed complete only when it is awaiting customer confirmation and has a valid six-digit completion code. Confirmation asks the customer to confirm.
- The progress timeline separates “Ready to confirm” from “Completed”.
- The completion code is shown only in the customer request view and is not rendered in helper job UI.
- Request creation has a review-before-submit step; appointment dates/times must be in the future.
- Routine creation/edit uses an actual first-visit date/time; the screen validates the selected time.
- Helper matching checks approval, photo check, service, area, availability, capacity and the helper's saved working-day/time window.
- Helper location is request-scoped, foreground-only, can be started on an assigned/travelling/working job, and can be stopped. The watcher now covers assigned jobs too; permission loss or watcher failure clears the live flag while retaining the last position.
- Notifications differ by role; the customer feed shows requests/routines, while the helper feed shows only matching offers and that helper's own active jobs.
- Permanent unread dots were removed because the preview does not yet persist a read/unread state.
- Profile settings return to the originating profile; notification detail returns to Notifications.
- Entry and main app screen transitions use short, restrained fade/slide motion, with OS Reduce Motion support that disables the movement when requested.
- Request, routine, support, review and issue-report submission controls use local duplicate-tap guards and disabled/loading feedback.
- Reusable buttons, icon actions, form fields and interactive controls expose accessibility roles/labels. Static code inspection found no Pressable without a role and no direct TextInput without an accessibility label; the EntryFlow `Field` component applies its label to the underlying input.

## 3. Automated checks

GitHub Actions runs:

1. `npm install`
2. `npx expo install --fix`
3. `npm test` — Node's built-in test runner
4. `npm run typecheck`
5. `npx expo export --platform android`
6. `npx expo export --platform ios`

The test suite covers helper approval/photo/service/area/availability/capacity eligibility, helper working-day/time windows, service lookup fallback, request-state labels, customer cancellation boundaries, completion-code/status requirements and initial preview data. These are domain tests, not UI end-to-end tests.

## 4. Remaining frontend gate — do before device QA or backend

- [ ] Confirm the newest GitHub Actions run on the current `main` commit completes tests, TypeScript and both platform exports successfully.
- [ ] Review every route entry and return target against the screen inventory; verify all menus and buttons lead to the intended screen.
- [ ] Inspect the native date/time picker on both platform render targets and confirm date/time values, dismiss and boundary behaviour.
- [ ] Check form validation for empty values, invalid email, duplicate addresses, past appointment times, missing helper consent and empty helper schedule.
- [x] Request, routine, support, review and issue-report save actions include local duplicate-tap guards.
- [ ] Visually verify disabled/loading feedback and repeated-tap behaviour in a rendered runtime.
- [x] Customer and helper use separate support message lists and role-specific notification screens.
- [ ] Check all role-specific screens show only the relevant customer's or helper's local information in a rendered runtime.
- [ ] Review empty, populated, pending, completed, cancelled and unavailable states for every list/screen.
- [ ] Review small-screen scrollability, safe-area padding, keyboard avoidance and content overflow by static layout inspection and then runtime visual check.
- [ ] Review accessible names, selected/checked states, focus order, contrast and touch targets. Automated source inspection cannot replace VoiceOver/TalkBack review.
- [ ] Check motion is short, consistent and does not block touch. Add a reduced-motion path before release.
- [ ] Keep all preview-only states clearly labelled; no fake balance, payment, push notification, KYC or live support claim.
- [ ] Update this document when a screen or acceptance rule changes.

## 5. Explicitly not required to call the frontend feature-complete

Production authentication, backend APIs, cross-device sync, secure KYC upload/review, push delivery, real payment/pricing/payouts, server-side matching, staff operations, background location, and release signing belong to later stages. They should not be started as a substitute for closing the frontend gate.

## 6. Honest completion status

Current status: **feature-rich frontend preview with automated domain/build checks; visual/runtime sign-off still open.** A passing TypeScript check or bundle export does not prove the app is perfect or production-ready. Physical-device testing is the next validation step only after the remaining source-level and screen-inventory gate has been closed.


## Dependency and configuration note

The direct React Native and TypeScript versions reported as mismatched by Expo SDK 58 have been pinned to the SDK-compatible versions. The system date/time picker does not require calendar access; the unnecessary calendar permission config was removed. CI still reports three moderate npm advisories during install; these need a separate dependency-level review before production, without blindly running `npm audit fix --force`.

