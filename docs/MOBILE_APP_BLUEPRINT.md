# Native mobile app blueprint

## Technology

- Expo SDK 58
- React Native 0.88
- React 19.3
- TypeScript
- Expo Location for foreground device location
- Expo Image Picker for profile-photo and identity-document image capture/selection (local preview only)
- React Native DateTimePicker for native request/routine/helper schedule time selection
- React Native Animated for restrained screen-entry transitions
- React Native Maps for native customer/helper location views
- AsyncStorage for local demo persistence (profile, onboarding, helper application and requests)
- Expo Haptics for interaction feedback
- Expo Vector Icons and React Native Safe Area Context

## Design direction

The interface is designed for phone use, not adapted from a desktop website: portrait-first screen composition, safe-area aware spacing, compact native headers, a persistent bottom tab bar, stacked cards, native text inputs and keyboard behavior, restrained typography, touch-sized controls and subtle haptic feedback. The visual system uses a deep evergreen primary, warm off-white canvas, white surfaces and quiet status colours. Main and entry routes use short fade/slide transitions; notification indicators are not shown unless backed by read-state data.

## Product principles

- Customers request a service rather than comparing helper bids.
- Only approved, photo-checked helpers who cover the area, offer the service, are available and have capacity can receive a request.
- The first valid acceptance assigns the job.
- Customers see request progress and helper location only when shared.
- The one-time completion code stays in the customer view; it is not visible in the helper workspace.
- Routines are schedules; each occurrence follows the normal matching flow.

## Frontend screens now present

Customer screens include the request review-before-submit and native scheduling flow, routines, request detail/cancellation/completion/review/reporting, Inbox, local activity notifications, preferences, addresses, profile, Help Centre, payments placeholder, Trust and Safety, and Data & Privacy. Helper screens include the application, helper profile editing, availability/work-hour schedule, role-specific activity, Requests, Jobs, job maps/location sharing, Help Centre and earnings placeholder. Operations remains a read-only concept preview. See [FRONTEND_AUDIT.md](FRONTEND_AUDIT.md) for the complete inventory and open sign-off gate.

## Production work still required

- Authentication and role-based authorisation.
- API and persistent server database.
- Atomic request matching and assignment.
- Cross-device real-time request and location updates.
- Background location policy, foreground service and explicit user consent.
- Secure helper identity, phone and qualification verification, with a reviewer workflow and audit trail.
- Encrypted document upload/storage, restricted reviewer access, retention/deletion policy and consent records. The current image-picker flow only holds local image references and must not be treated as secure KYC storage.
- Push notifications and support case management.
- Payment authorisation, webhooks, refunds and helper payouts.
- Data retention, privacy, security controls, monitoring and audit history.

The repository currently contains a local mobile preview, not a production backend. Welcome, sign-in, signup, password reset, customer onboarding and helper-application screens are native UI flows only; helper photo and ID image selection is a local preview capability and performs no upload or verification; no passwords are persisted and no real email/phone verification or approval is performed. Native map tiles are available in Expo Go; app-store builds require the applicable Google Maps configuration and API credentials.


## Future backend design

See [BACKEND_AND_API_BLUEPRINT.md](BACKEND_AND_API_BLUEPRINT.md) for the proposed API, relational model, state machines, security controls, queues and production delivery plan. These are future specifications; no backend is currently connected.
