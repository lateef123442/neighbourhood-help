# Screen architecture and delivery plan

## Product rule

Neighbourhood Help is a request-and-match service, not a public directory of workers. A customer describes a task once. The platform selects an eligible helper behind the scenes. Customers do not browse provider profiles, compare bids or negotiate with several providers.

The interface should feel premium, calm and dependable. Each screen should have one obvious next action. Motion is restrained, touch targets are comfortable and every important screen has loading, empty, error and success states.

## 1. Account entry

Public screens:
- Welcome and product introduction.
- Sign in.
- Create customer account.
- Forgot password.
- Email or phone verification.
- Reset password.
- Session-expired and sign-in-required states.

Current implementation:
- Welcome, sign-in, create-account and forgot-password interfaces are now available.
- Form validation happens in the browser.
- No credentials are sent or stored and no account is created yet.
- Continue with demo opens the existing local prototype.
- AuthService types define the contract a backend adapter will implement.

## 2. First-time customer setup

Current implementation:
- Three-step first-run setup: choose neighbourhood, add service address, confirm profile contact details.
- Uses the existing supported neighbourhood list, including the correct Lagos/Edo state labels.
- Saves the setup to the local demo profile and default saved address.
- The user can return to the welcome screen without entering the demo.
- The flow is explicitly a local preview; no server request, account, address validation or notification permission is created.

Still to build for production:
- Address search/geocoding and service-coverage verification.
- Optional second address management.
- Explain notification permissions before requesting permission.
- A real authenticated onboarding completion endpoint.

Keep setup short. Ask only for information needed to create the customer's first useful request. A customer should be able to edit addresses and preferences later.

## 3. Customer app shell

Persistent navigation:
- Home.
- Requests.
- Routines.
- Inbox.
- You.

The shell owns navigation, the active customer context, notifications, connection state and shared overlays. Feature screens should not recreate the navigation bar independently.

## 4. Home and service discovery

Screens and states:
- Home dashboard.
- Service search.
- Service category results.
- Service detail.
- No search results.
- No service coverage in the selected neighbourhood.
- Service temporarily unavailable.

Home should prioritise the next useful action, current request progress and a small set of common services. Service discovery must lead into the same request composer. It must not expose a public helper directory.

## 5. Service request lifecycle

Screens and states:
- Choose a service.
- Describe the task.
- Add an optional photo or access instruction.
- Choose a saved or new address.
- Choose a preferred day and time window.
- Choose one-time or recurring service where supported.
- Review request.
- Request submitted.
- Finding a helper.
- No eligible helper found.
- Helper assigned.
- Helper on the way.
- Work in progress.
- Awaiting customer completion confirmation.
- Completed.
- Cancelled.
- Request failed or needs attention.

A request does not show an invented price or arrival estimate. A live payable amount must be disclosed and accepted before payment authorisation. Completion codes must be verified on the server.

## 6. Requests

Screens:
- All requests.
- Active requests.
- Completed requests.
- Request detail.
- Request timeline.
- Assigned helper information.
- Cancellation confirmation.
- Completion confirmation.
- Support entry linked to a request.

## 7. Routines

Screens:
- Routine overview.
- Create routine.
- Edit routine.
- Routine details.
- Pause or resume confirmation.
- Skip next occurrence.
- Cancel routine.

A routine is a schedule template. Each due occurrence creates a normal request and uses the normal matching flow. The interface must never imply a skipped or unassigned task was completed.

## 8. Inbox and support

Screens:
- Inbox overview.
- Notifications.
- Conversation list.
- Individual conversation.
- Request-linked support case.
- Attachment preview.
- No messages.
- Message failed / retry.

Local demo messages remain local. Real conversations, notifications and support cases require authenticated backend services.

## 9. Profile and settings

Screens:
- Customer profile.
- Edit profile.
- Saved addresses.
- Add or edit address.
- Notification preferences.
- Password and security.
- Active sessions.
- Privacy and data controls.
- Trust and safety.
- Help centre.
- Terms and privacy policy.
- Sign out.

## 10. Helper workspace (implemented local demo)

This is a separate role-protected app area, not an extra customer tab. The prototype currently includes:
- Helper welcome and sign-in preview.
- Three-step helper application preview: contact details, services/areas, and document-selection placeholders.
- Application review-pending state.
- Helper home with online/offline availability and local request count.
- Area- and service-matched incoming requests with detail, accept and decline.
- My Jobs with assigned tasks and progress updates.
- Earnings/performance placeholder and helper profile.
- Return to the customer app or switch between approved sample helper profiles.

Accepting a request updates the shared local customer request. Pending or unchecked sample helpers do not receive offers. The helper never sees the customer's completion code.

Still required for production: true helper authentication, secured document upload/storage, manual verification operations, server-side service-area controls, real-time request delivery, atomic concurrent acceptance, payout ledger and payment provider integration.

## 11. Operations workspace (future)

Operations:
- Staff sign-in and role permissions.
- Helper verification queue.
- Service-area and service catalogue management.
- Request and assignment monitoring.
- Support case management.
- Dispute and refund workflow.
- Audit history and operational reports.

## Target code organisation

Move features gradually. Do not make one large rewrite.

- src/app: application shell, route definitions and shared app-level types.
- src/features/auth: welcome, sign-in, sign-up, recovery, verification and auth contracts.
- src/features/onboarding: first-run customer setup.
- src/features/home: home dashboard.
- src/features/services: search, categories and service detail.
- src/features/requests: request composer, list, detail and lifecycle states.
- src/features/routines: recurring household schedules.
- src/features/inbox: conversations, notifications and support.
- src/features/profile: profile, addresses, preferences and security.
- src/components: reusable visual components.
- src/services: API client, error handling and backend adapters.
- src/data: clearly labelled local demo fixtures only.

The existing screens currently live mainly in App.tsx. Extract one feature at a time after its behaviour is understood and covered by tests.

## Backend connection contracts

Create service interfaces before wiring network requests:
- AuthService: sign in, sign up, password reset and sign out.
- CustomerService: profile and saved addresses.
- ServiceCatalogueService: available services and coverage.
- RequestService: create, list, detail, cancel and confirm completion.
- MatchingService: customer-safe matching status and assignment updates.
- RoutineService: create, edit, pause, resume and skip.
- InboxService: conversations, messages and notifications.
- SupportService: request-linked support cases.

The local demo adapter and the real API adapter should satisfy the same interfaces. Switching adapters must not require replacing screen components.

Security requirements:
- Never store passwords, access tokens, identity documents or completion codes in browser localStorage.
- Enforce ownership and roles on the server for every protected operation.
- Treat payment webhooks and server-side state transitions as authoritative.
- Keep internal matching scores, identity evidence and staff-only notes out of customer responses.
- Make demo mode visually distinct from authenticated production mode.

## Delivery sequence

1. Account entry and auth contracts. Current first implementation stage.
2. First-time onboarding and neighbourhood/address setup.
3. Extract the existing home and service discovery into feature modules.
4. Complete request composer, request lifecycle and error/empty states.
5. Improve routines, inbox, notifications and profile one feature at a time.
6. Add app routing and shared loading/error states without changing the product rules.
7. Connect real backend adapters and authentication.
8. Build helper and operations workspaces with server-enforced roles.
9. Production security, payments, support operations, accessibility and end-to-end testing.

## Definition of done for each stage

- Existing screens and working interactions remain available.
- TypeScript production build passes.
- Existing and new automated tests pass.
- Mobile layout works at narrow widths and on desktop.
- Keyboard focus, labels and reduced-motion preferences are supported.
- Loading, empty, error and success states are covered.
- Demo behaviour is labelled honestly; no simulated action is presented as a real-world transaction.
