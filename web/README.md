# Neighbourhood Help — Customer and Helper Website

This is the public browser experience. The staff operations/reviewer portal remains a separate, protected app in admin-web.

## Run locally

Use Node.js 22 or newer.

    cd web
    cp .env.example .env.local
    # Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY
    npm install
    npm run dev

## Production build

    npm ci
    npm run build

Vite writes the production site to dist/. Vercel should use web/ as the Root Directory, npm install as install command, npm run build as build command, and dist as output directory.

## Supabase

The browser uses only the project's publishable key. All private workflows call authenticated Supabase Edge Functions and rely on server-side ownership, role checks and database policies. Never add a service-role key or database password to a VITE_ variable.

After the production hostname is known, add its exact HTTPS auth callback to Supabase Auth URL Configuration:
https://YOUR-WEBSITE-DOMAIN/auth/callback

The site uses the current browser origin for signup, Google OAuth and password recovery redirects. Email confirmation and password recovery still depend on the Supabase email provider/SMTP configuration.

## Product rules preserved

- Customers do not see a guessed price or ETA when submitting a request.
- Live matching, offer expiry, price agreement and request transitions remain server-owned.
- A customer-only completion code is never shown in the helper workspace.
- Helper identity files are uploaded using short-lived signed upload URLs to the private quarantine bucket. Upload does not mean approval.
- Helper GPS is foreground-only and request-scoped. Browser tracking stops when the user stops sharing or leaves the active view.
- Payment checkout is shown only when the backend reports a configured, payable quote.
- The staff reviewer console is not exposed as a customer/helper role or public signup path.

## Release gate

A successful CI build does not replace real-account browser QA. Verify signup redirects on the deployed domain, customer request creation, helper application/evidence upload, server-side role denials, chat, location consent/stop, mobile responsive layouts, and payment provider status before calling the service production-ready.
