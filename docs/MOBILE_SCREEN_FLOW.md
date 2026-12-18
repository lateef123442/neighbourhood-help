# Native mobile screen flow

The application entry point is Expo React Native. The previous browser/Vite entry point is being retired.

## First launch and customer entry

Welcome → sign in or create account → customer onboarding (profile → neighbourhood → location preferences) → customer Home.

Returning users can use the sign-in preview. Password recovery has its own confirmation screen, but no email is sent until an email service and backend are connected. The Explore preview action opens sample data without credentials.

## Helper application

Welcome → become a helper → contact details → NIN-card front image and optional supporting-document image selection → service selection → service areas, availability and verification consent → application received/review status.

A submitted application is saved locally as pending. The live helper application flow uploads the required NIN-card front image and optional supporting image into private storage. An authorised admin reviews the images and records one approval or rejection for the application. The application status can be opened later from the customer or helper profile. The separate approved-helper preview uses seeded demo helper data and does not approve the submitted application.

## Customer tabs

1. **Home** — greeting, neighbourhood selector, popular services, active request and upcoming routines.
2. **Requests** — all, active and completed requests; each opens a native request-detail screen.
3. **Routines** — recurring service schedules with pause and resume controls.
4. **Inbox** — support conversation preview.
5. **You** — profile, saved addresses, notifications, editable customer details, notification preferences, Help Centre, Payments & Receipts placeholder, Trust and Safety guidance, Data & Privacy information/local preview reset and helper-workspace switch.

## Customer request flow

Home or Requests → New request → choose service → task details → address or current device location → choose ASAP or a future date/time → review request summary → confirm and create local request → request detail. Customers can cancel while a request is matching or assigned, before helper travel begins; later cancellation requires support. Cancelled requests have their own history filter and an explanatory terminal state.

A request begins in matching state. Customers do not compare bids or browse provider profiles. Only helpers who pass the approval, photo-check, service-area, service and availability/capacity gates can receive an offer. The first valid acceptance gets the assignment.

## Helper tabs

1. **Home** — availability, matching offers and active jobs.
2. **Requests** — request offers that match the helper's approved service, area and capacity.
3. **Jobs** — accepted jobs and status progression.
4. **Profile** — helper profile, service coverage, working hours, helper notifications, Earnings & Payouts placeholder, Help Centre, Trust and Safety and Data & Privacy.

An accepted job progresses through assigned → on the way → in progress → awaiting customer confirmation. The completion code is private to the customer and is never rendered in the helper workspace. Customers can cancel a matching or newly assigned request before helper travel begins.

## Location

The request form requests foreground device location through Expo Location. Customer and helper request-detail screens use a native map view with separate helper and service-destination markers when coordinates are available. The helper can start and stop request-scoped GPS sharing and, while the app remains open on the active job screen, enable foreground location updates. A stopped or previously saved point is labelled as the last shared position, not live GPS. A demo route control previews movement without claiming to be GPS.

iOS and Android control location permission. Background location updates, closed-app tracking and cross-device synchronisation are not included in this local preview.


## Other native screens

- **Help Centre** — role-specific expandable FAQ and route to the Inbox.
- **Payments & Receipts** — explains that pricing and payment processing are not enabled.
- **Earnings & Payouts** — explains that helper balances and payouts are not calculated or connected.
- **Working hours** — helper selects working weekdays and start/end time; local matching checks these windows.
- **Operations preview** — read-only Overview, Requests, Helpers and Issues tabs accessible from Welcome.
- **Screen motion** — short fade/slide transitions are applied to entry routes and main app screens.
- **Accessibility** — interactive controls expose roles and form inputs have accessible labels.
