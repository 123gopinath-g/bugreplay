# BugReplay subscription test

Use Razorpay Test Mode and a dedicated BugReplay account on a MongoDB-backed test deployment. Keep live credentials and any existing production subscriptions on their original deployment. Local JSON storage only supports the preview buttons.

## Setup

1. Create three INR plans in Razorpay Test Mode, each repeating every month. Use the prices below. Free needs no Razorpay plan.
2. Add the variables below to the backend service in Render. Use the service's environment settings for secrets. Never put them in the frontend, screenshots, source control or chat.
3. In Razorpay Test Mode add the webhook at `https://YOUR-TEST-HOST/api/billing/webhook`. On the current BugReplay host the path is `https://bugreplay-4c37.onrender.com/api/billing/webhook`. Choose the subscription events, including `subscription.charged`, activation, payment problems and cancellation. Use a separate random webhook secret and set the same value in Render.
4. Redeploy and sign in with the designated account. Confirm the Razorpay test mode label before opening checkout.

| Backend variable | Value |
| --- | --- |
| RZP_ID | Test key ID starting with rzp_test_ |
| RZP_SECRET | Secret paired with that test key |
| RZP_WEBHOOK | Secret chosen for the test webhook |
| RZP_TEST_EMAIL | Email of one existing BugReplay tester |
| RZP_PLAN_DEVELOPER | Test plan ID for ₹299 per month, 2,000 reports |
| RZP_PLAN_STARTUP | Test plan ID for ₹999 per month, 10,000 reports |
| RZP_PLAN_BUSINESS | Test plan ID for ₹2,999 per month, 50,000 reports |

## Verify

- Open Plans & Settings, select Developer and choose Test checkout. Use Razorpay test payment details only. Return to BugReplay and refresh usage. The plan should activate once the provider confirms a paid cycle with a future end date.
- If the dashboard is still waiting, choose Check payment. It refreshes subscription state. History requires successful delivery of the signed subscription.charged event. Check webhook delivery in Razorpay if history is empty.
- Confirm the limit is 2,000 and Test payment history shows a single ₹299 entry for the captured charge. Test charges do not appear in live history. The latest 20 captured charges are displayed, with up to 100 kept per user across modes. This list does not track refunds or backfill old charges.
- Check a second account cannot start a test checkout. Stop renewal in the tester account and verify access remains through the paid cycle. Monthly report usage is shared across projects and resets on the first day of the UTC calendar month, independently of renewal.
- When finished, cancel any outstanding test subscriptions in Razorpay and remove the test settings. Never substitute live keys for this test. Test subscriptions are stored separately, but actual bug reports still count toward the account's usage.

See [Razorpay subscription webhook events](https://razorpay.com/docs/webhooks/subscriptions).
