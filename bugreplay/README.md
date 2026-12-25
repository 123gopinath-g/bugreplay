# BugReplay V5

See START-HERE.txt for the one-window Windows launcher. This is a local release candidate. It includes the prebuilt web client, source, SDK, Android project and local Chrome extension. It requires Node.js and npm. Use Node 22 or 24. No previous ZIP is needed.

## Local use

The launcher serves the web client and API together at http://127.0.0.1:4000. If the port is busy, stop the existing BugReplay window. The first launch makes one independent copy of the selected database. Keep the old installation for rollback. Future changes stay in V5. Back up backend/data/bugreplay-db.json with the server stopped. Keep it private.

Forgot password prints a 15-minute link in the local terminal when SMTP is absent. Local plans are simulated. Monthly usage counts each accepted report and resets at the start of each UTC calendar month. Grouping only changes presentation.

SDK & Extension provides the snippet for a separate website. Use the public ingest key only. Obtain opt-in before calling BugReplay.setConsent(true) and call BugReplay.setConsent(false) on withdrawal. Reload old test sites to load the new SDK. The checkout test intentionally throws a TypeError. It sends no payment. Returning to the visible dashboard should show new reports within a polling cycle after processing.

The replay reconstructs clicks and approximate positions of visible controls from the last eight clicks. It is not a screen recording. Text and input values are excluded from the layout. Mark sensitive regions with data-br-private to exclude their shapes. Error messages and source metadata can still contain sensitive information. Review data collection before onboarding users.

## Development

Run npm run install:all and npm run test:backend. Run npm run build after client edits. For hot reload use npm run dev with the launcher stopped. The development dashboard runs on port 5173. The V5 launcher uses the prebuilt client on port 4000.

## Hosting checklist

Deploy the Dockerfile from this folder on a host with HTTPS, using a fresh MongoDB database. Use one replica initially. Set secrets in the host environment. Never upload your local data or .env files. Configure MONGODB_URI, a strong random JWT_SECRET, APP_ORIGIN (full HTTPS web origin), SMTP_URL, MAIL_FROM and CORS_ORIGINS (comma-separated dashboard and monitored origins). Add https://localhost for a bundled Capacitor client. For a reverse proxy, configure trusted proxy hops and rate limits for that specific host before exposing traffic. Verify /api/health, registration, email recovery, account isolation, quota handling and backup restoration in staging. The local demo is disabled in production.

For optional Gemini diagnosis set GEMINI_API_KEY using a new key and GEMINI_MODEL to a model available to your account. Use Plans & Settings > Test Gemini. A configured server sends limited diagnostic evidence to Google and may incur charges. Leave it disabled until you have reviewed consent and costs. GitHub Markdown export is available. Shared-token issue creation is disabled.

## Optional Razorpay subscriptions

Checkout requires MongoDB. Use test credentials and a separate staging database. Create three monthly INR plans matching the UI. Developer costs ₹299, Startup ₹999 and Business ₹2,999. Set RZP_ID, RZP_SECRET, RZP_WEBHOOK (a separate webhook secret), RZP_PLAN_DEVELOPER, RZP_PLAN_STARTUP and RZP_PLAN_BUSINESS. Register the HTTPS endpoint /api/billing/webhook for subscription events including activation, charges, cancellation, pending, halted, pauses, resumption and completion. Keep test and live configurations separate.

The server checks plan amount and interval before opening hosted checkout. A subscription runs for up to 12 monthly payments. The provider handles payment details. Return to Plans & Settings and select Check payment if webhooks have not yet updated usage. Stop renewal requests cancellation at cycle end. Test activation, duplicate events, failed renewals, expiry, last-cycle access and cancellation against provider records before accepting money. Reconcile any stuck or disputed subscriptions in the merchant dashboard. Plan switching during an active term, automated refunds, tax invoicing and billing email automation are outside this build.

Provider references
- https://razorpay.com/docs/api/payments/subscriptions/create-subscription/
- https://razorpay.com/docs/api/payments/subscriptions/cancel-subscription/
- https://razorpay.com/docs/webhooks/validate-test/

## Android

Use a hosted HTTPS API and the same origin settings as above. The included assets must be rebuilt for your own API. Set VITE_API_URL to the full HTTPS endpoint ending in /api. Use JDK 21 and Android SDK platform 35. For a signed bundle set BR_STORE_FILE to the absolute location of your private upload keystore outside this folder. Set BR_STORE_PASSWORD, BR_KEY_ALIAS and BR_KEY_PASSWORD in the build environment. Run node scripts/android-release.cjs from this folder. Keep signing files and passwords private. The output goes to frontend/android/app/build/outputs/bundle/release. Test on a physical device, review platform payment rules and publishing requirements, and verify touch sounds and haptics before distribution. No store upload or push service is configured.

The Chrome extension manifest targets the local service. Review its permissions and update the API host before distribution. Verify consent and retention procedures, review security and perform load testing before public launch.
