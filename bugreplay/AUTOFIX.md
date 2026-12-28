# One-click AutoFix

## Operator setup for the current Render deployment

1. [Register the GitHub App](https://github.com/settings/apps/new?name=BugReplay-4c37-AutoFix&url=https%3A%2F%2Fbugreplay-4c37.onrender.com%2F&callback_urls%5B%5D=https%3A%2F%2Fbugreplay-4c37.onrender.com%2F&request_oauth_on_install=false&public=false&contents=write&pull_requests=write&webhook_active=false). Use a unique name and start with installation limited to your own account. For other customers, review permissions and distribution before allowing installations on other accounts.
2. Set both homepage and callback to `https://bugreplay-4c37.onrender.com/`. Keep **Expire user authorization tokens** enabled. Leave OAuth during installation, device flow, webhooks and setup URL off. Authorize separately in the dashboard. Set repository **Contents** and **Pull requests** to read and write. Metadata stays read only. No additional permissions are required.
3. Generate a client secret in the GitHub App settings. On Render, open the web service's Environment tab and add the following server variables. Keep secrets out of source control, client code, chat and screenshots.

| Variable | Value |
|---|---|
| GITHUB_APP_CLIENT_ID | Client ID from the app page |
| GITHUB_APP_CLIENT_SECRET | Client secret generated for the app |
| GITHUB_APP_SLUG | Last segment of the public GitHub App URL, such as bugreplay-4c37-autofix |
| AUTOFIX_ORIGIN | https://bugreplay-4c37.onrender.com |

4. Save and redeploy. The origin can fall back to RENDER_EXTERNAL_URL. Without configuration the normal dashboard, alerts and manual preview remain available. The dashboard and API must share an origin for the notification worker.

## Developer setup

1. Select the project. Open Plans & Settings on a trusted browser, enable alerts and send a test.
2. Under One-click AutoFix install the app on just the target repository, then return and click Connect GitHub. Authorize the app, select the repository and enable AutoFix. The GitHub account must have push access. Each project has one target. Disconnecting removes stored authorization for all projects. You can separately revoke the app in GitHub settings.
3. For 123gopinath-g/bugreplay choose **Practice missing data** or **Practice invalid JSON**. This ingests one simulated report, counts toward quota and can trigger Gemini. It targets the isolated example file. Choose Yes to open a real pull request and close it without merging. The accuracy lab is intentionally excluded from one-click changes in this repository.
4. Supported notifications offer Yes and No. Clicking the notification body opens the report for review. If a browser hides the buttons, use the report page. A Yes can trigger repository workflows. Review the diff and run your own tests before merging.

## Before and after checks

Local previews and GitHub proposals check the syntax of the modified script and simulate the extracted return statement and guard. Missing-data checks use null, undefined and four valid property values. JSON checks use three malformed inputs and six valid inputs. Each failure must reproduce before the change and stop with exactly one simulated alert afterward. Successful results must remain unchanged without alerts.

The checker recognizes only the two supported statement patterns. It never executes repository code. A failed check blocks the proposal. A passing score covers those samples only. It cannot prove that the caller handles undefined, the data producer was corrected or the application works. Run the project tests before merging. Practice pull requests should be closed without merging.

## Boundaries

- This supports simple null or undefined property reads and single-argument `return JSON.parse(text)` calls in direct returns in supported JavaScript and inline HTML. AutoFix uses a deterministic syntax-checked guard. It does not execute the repository, inject model output, repair missing upstream data, merge or deploy.
- The change uses a browser alert and returns undefined. For JSON, the guard catches syntax errors and rethrows other exceptions. Test malformed input and valid values including zero and null. Check caller behavior. Ambiguous files, oversized or truncated listings, changed revisions and unsupported syntax need manual review.
- Push approvals expire after ten minutes. Protect the lock screen. The repo name may be visible and anyone with access to the notification could approve. Disabling alerts revokes that endpoint. Disabling the project invalidates outstanding offers. One decision is recorded per report, so a second device cannot create a second PR. A network interruption may require checking GitHub for a branch or PR.
- GitHub App user credentials are encrypted in the database. Keep JWT_SECRET and the app secret private and stable. Rotation requires reconnecting. Expired or revoked grants require fresh authorization. Links and approvals in local preview are memory-only.
- Install dependencies in both frontend and backend with npm ci. Run npm test in backend, then node --test tests/*.test.js and npm run build in frontend. Docker copies the same parser and GitHub implementation into the server image.
