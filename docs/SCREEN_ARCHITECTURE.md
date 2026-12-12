# Screen architecture — Neighbourhood Help

The current application runtime is Expo React Native. Screens are rendered with React Native primitives (`View`, `Text`, `Pressable`, `ScrollView`, `TextInput`, `Switch`) and native platform services. There is no React DOM or Vite runtime in the current entry path.

## Customer tab model

- Home: neighbourhood context, common services, active request and upcoming routines.
- Requests: request history with all/active/completed filters and request detail.
- Routines: recurring service schedules.
- Inbox: support conversation.
- You: profile, saved addresses, notifications, safety information and helper workspace switch.

## Helper tab model

- Home: online status, matched request offers and active jobs.
- Requests: offers qualified by approved service, area, availability and capacity.
- Jobs: accepted work and status progression.
- Profile: helper information, services, coverage areas and availability.

## Shared screen primitives

The native entry uses shared button, icon button, avatar, section heading, status pill, empty state, service icon, request card, routine card, and detail row patterns. Shared design tokens live in `src/native/theme.ts`; typed product and demo state live in `src/native/model.ts`.

## Navigation and device integration

The app uses a persistent bottom tab bar for primary destinations and native back headers for task flows such as creating a request or opening a request detail. Safe-area insets are respected. Haptics are used for primary taps. Expo Location handles foreground permission, current location capture, and foreground helper position updates. AsyncStorage persists the preview data locally.

## Scaling boundary

The present version is a single-device frontend preview. Real authentication, remote request storage, atomic helper assignment, cross-device real-time tracking, production maps, push notifications, payment handling and background tracking remain backend/product stages.
