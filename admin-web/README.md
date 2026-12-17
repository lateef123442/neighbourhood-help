# Neighbourhood Help Operations Portal

A separate browser-based operations workspace for authorised staff. The mobile app remains Expo React Native; this website is the staff console.

## Features

- Supabase email/password staff sign-in. There is no public staff registration.
- Role-gated helper application review using the manual NIN and call/WhatsApp process.
- Complaints inbox with case claiming, replies and resolution.
- Active and recent job monitoring with request-scoped GPS route history.
- Payment, refund and payout record visibility.
- Service and neighbourhood catalogue overview.

The map uses OpenStreetMap tiles and does not require a Google Maps API key. A route is drawn only from GPS points the assigned helper shared after accepting a request and granting foreground location permission. It is not background tracking or an estimated road route. The current database supports one service/customer destination per request.

## Configure

Copy .env.example to .env.local and set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.

The browser only receives the Supabase publishable key. Never add the service-role key to a Vite environment variable, frontend source file or hosting dashboard variable exposed to the client.

## Run locally

From this folder:

1. Run npm install.
2. Run npm run dev.
3. Open the Vite URL shown in the terminal.

## Deploy

Deploy this folder as a Vite static site on Vercel, Netlify or another static host. Build command: npm run build. Output directory: dist. Configure the two Supabase environment variables in the hosting provider.

Add the deployed website origin to the Supabase Auth allowed redirect/site URL settings as appropriate. The Edge Functions currently use permissive CORS but validate the signed-in user and staff role on every operation.

## Staff access

A staff account must already exist in Supabase Auth, have an active/verified row in public.users, and have an appropriate public.user_roles role:

- operations_admin: overview, jobs/map, payments, services and staff-wide complaint access.
- verification_reviewer: helper application review.
- support_agent: complaints assigned to that agent or unassigned complaints.

Do not create staff roles from the browser. Grant or revoke roles through a trusted administrative process.

## Privacy and tracking

- NIN values are fetched only when an authorised reviewer explicitly opens an application. The full number remains in page memory and is not saved to local storage.
- Location history is tied to a service request and active helper consent. The web portal does not silently start tracking.
- GPS breadcrumbs expire after 24 hours. A route can be incomplete where the helper stopped sharing, GPS was unavailable or the job was not actively tracked.
- Completion codes are not exposed to staff or helpers.
- Payment screens show provider records and current statuses. Live Paystack checkout requires the secret key configured server-side; refunds and payouts must not be described as available until their provider workflows are implemented and verified.


## First staff account

The connected Supabase project currently has no staff roles assigned. Before using the portal, an existing trusted project owner must add the operations role to the correct active account in the Supabase SQL Editor. See the root guide at docs/ADMIN_ACCESS_SETUP.md. The portal intentionally has no public staff registration or role-grant form.
