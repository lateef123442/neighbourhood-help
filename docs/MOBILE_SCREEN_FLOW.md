# Mobile Screen Flow

## Persistent app shell
- Compact top bar: brand mark, active area, notification indicator.
- Active screen canvas with one clear primary action.
- Fixed bottom navigation: Home / Requests / Routines / Inbox / You.
- Safe-area padding for iPhone browser and installed PWA contexts.

## Screen map

### Home
- Personal greeting and current neighbourhood.
- Main action card: request everyday help.
- Search and service shortcuts.
- Featured service list: waste, water, market errands, gas, laundry, cleaning, repairs, parcel pickup.
- Active job card with clear next step.
- Household routine preview.
- Trust promise: approved local helpers; one request; completion confirmation.

### Service discovery
- Search input.
- Category chips and service cards.
- Service detail sheet with service-specific prompt and clear request button.
- No provider listing or bid comparison.

### Request composer
- Step 1: service and task details.
- Step 2: where and when (saved address, one-off date/window, optional recurrence).
- Step 3: review request.
- Submit -> local matching state -> matched-helper state.
- Local demo can attach a photo and preview it without upload.

### Requests
- Filters: Active / Needs attention / Completed.
- Request cards with status, service, created date and next action.
- Request detail timeline.
- Assigned helper profile card.
- Safe contact action placeholders (no real call/message integrations).
- Completion code display only at customer confirmation step.
- Local-only helper event simulator for exploring progress and completion.

### Routines
- Active and paused routines.
- Schedule label, next occurrence and service address.
- Pause/resume, skip next, edit and delete.
- Create routine from service flow.

### Inbox
- Notification feed and support conversation list.
- Request-linked support thread.
- Send message locally, add a local-only attachment placeholder and change sample case status.

### You
- Fictional user profile.
- Saved addresses and preferred neighbourhood.
- Account preferences and notification toggles.
- Trust and safety explainer.
- Demo data reset.
- Clear local-demo notice.

## Prototype interaction acceptance checks
- Bottom navigation changes screen and preserves demo state.
- Service search and category filters work.
- A user can create a task and receive a deterministic eligible sample helper.
- No eligible helper produces a retry/reschedule state instead of a fake assignment.
- Request detail advances through local helper stages.
- Completion code is shown only at customer confirmation and a demo confirmation marks the request complete.
- Recurring routines can be created, paused, resumed and skipped.
- Support messages append to the local thread.
- Demo changes survive refresh and can be reset.
- Production build passes TypeScript and Vite.
