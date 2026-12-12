# Banglacraft Member Portal

## Local development

Copy `.env.example` to `.env` and set `POSTGRES_PASSWORD` to a randomly generated hexadecimal value. Start Next.js and PostgreSQL with:

```sh
docker compose up --detach --build --wait
```

The development site is available at `http://127.0.0.1:3000`. Set `DEV_PORT` to use a different local port. Changes under `app/` are picked up by the development server.

`fixtures/development/` contains fictional member and staff records and a clearly marked sample seal. Staff fixture roles are separated by `|`. The `office` field identifies the Secretary and President independently of their role assignments. The Word register exporter writes a private staging CSV outside the application workspace:

```sh
python3 scripts/prepare-member-register.py /private/member-register.docx /private/member-register.csv
```

## Deployment

GitHub Actions builds and smoke-tests the production image. On `main`, it publishes the tested image to GitHub Container Registry and passes its digest to the VPS over SSH. The restricted SSH command pulls that digest and starts the Compose stack. Application compilation runs in the image build. PostgreSQL uses a persistent named volume.

The server uses root-owned copies of `deploy/compose.yaml` and `deploy/Caddyfile` in `/opt/banglacraft-members`, plus a private `.env` in the same directory. The SSH forced command is installed at `/usr/local/sbin/banglacraft-members-deploy`. The GitHub repository uses `VPS_HOST` and `VPS_KNOWN_HOST` as variables and `VPS_SSH_KEY` as a secret.

Live membership updates use the Compose `websocket` and `redis` services. For the first rollout, release the compatible app image, install the updated Compose file on the VPS, and add the WebSocket route to the existing Caddy file. Start the stack with `docker compose up --detach --wait` using the released `APP_IMAGE`, then reload Caddy with `docker compose exec -T edge caddy reload --config /etc/caddy/Caddyfile`. Redis listens on a private Docker network. The portal stays usable if live updates go offline.

The app port binds to the VPS loopback interface. When DNS points `members.banglacraft.org` to the production VPS, set `COMPOSE_PROFILES=public` in the server environment file to enable Caddy. The next release starts the HTTPS proxy. Caddy obtains and renews the Let's Encrypt certificate through ACME, using the persistent `caddy-data` volume.

### SSLCommerz callback routing

The [Cloudflare Worker](deploy/cloudflare/payment-callbacks.mjs) forwards SSLCommerz callback POSTs to the portal and preserves its browser redirects. Run `npx wrangler deploy --temporary` from `deploy/cloudflare` for a short-lived `workers.dev` preview. Send a synthetic form POST with an invalid `tran_id` to `/api/payments/success` and expect a 303 to `https://members.banglacraft.org/portal/payment/status`. The corresponding POST to `/api/payments/ipn` should return `200 OK`. These probes create no payment attempts.

For the permanent route, deploy the Worker in the organization’s Cloudflare account. Copy and verify the DNS records before switching nameservers. Use the proxied `banglacraft.org` record with XeonBD as the origin, and keep `members.banglacraft.org` pointing directly to Contabo. Use Full (strict) for the WordPress origin and attach `banglacraft.org/api/payments/*` as a Worker Route. If Cloudflare’s Browser Integrity Check blocks the gateway’s server notifications, exempt the callback paths only. Test WordPress, `www`, and mail after DNS delegation.

Set `SSL_CALLBACK_ORIGIN=https://banglacraft.org` in the portal’s private environment after the route passes the synthetic probes. Check sandbox success and cancellation in a designated application. Confirm provider IPN delivery through the root domain before registering `https://banglacraft.org/api/payments/ipn` for live use. Check with SSLCommerz before replacing an existing IPN destination for the Store ID.

## Portal configuration and member register

The public site and staff sign-in are available in the default deployment. In production, put runtime settings in the VPS's private `/opt/banglacraft-members/.portal.env` file. Restart the app service after changing it.

Members enter their four-digit ID or verified email address and password, then enter the six-digit code sent to their registered email. Password recovery also uses an emailed code. New applicants register with email and password, verify their address, then choose **Become a Member** in the portal. After certificate issuance, they can also sign in with their new member ID and the same password. Existing guest applicants can resume their records in the original browser while the guest session remains valid.

| Setting | Purpose |
| --- | --- |
| `PORTAL_OPEN=1` | Enable member sign-in and applicant registration after activation checks. |
| `PORTAL_CASH_INCENTIVE=1` | With `PORTAL_OPEN` unset, enable Cash Incentive and its supporting profile and signature updates for verified members. |
| `SMTP_URL`, `MAIL_FROM` | Private SMTP transport and sender. The sender defaults to `info@banglacraft.org`. General enquiries go to `info@banglacraft.org`. Verify delivery from the Google Workspace sender before opening registration. |
| `SSL_MODE` | Use `sandbox` for testbox verification, `live-test` for two-digit checkout on every payable online service during the POC, or `live` for full-price online checkout after handover. Leave unset to use staff-recorded office cash where offered. |
| `SSL_CALLBACK_ORIGIN` | HTTPS origin for SSLCommerz return and IPN URLs. Defaults to the portal origin. Browser returns still redirect to the portal origin. |
| `SSL_TEST_REQUESTS` | Comma-separated request UUIDs for scoped sandbox card tests. |
| `SSL_TEST_CARD_CHANNEL` | Direct card channel for scoped sandbox checks and the separate membership sandbox checkout. Defaults to `visacard`. Use `mastercard` or `amexcard` for those cards. |
| `SSL_MEMBERSHIP_SANDBOX_REQUEST` | Optional UUID of one unpaid public application for a hosted two-digit sandbox card checkout. Set `SSL_TEST_STORE` and `SSL_TEST_PASSWORD` while leaving `SSL_MODE` unset. The application's browser session displays the verified test result and review stages. Test verification is stored separately from the payment ledger. |
| `SSL_TEST_STORE`, `SSL_TEST_PASSWORD` | Testbox credentials. |
| `SSL_LIVE_STORE`, `SSL_LIVE_PASSWORD` | Live credentials. |
| `SECRETARY_SIGNATURE`, `PRESIDENT_SIGNATURE`, `OFFICIAL_SEAL` | Absolute paths under `/run/banglacraft` to the approved JPEG or PNG files. The container reads them from the VPS's private directory. |
| `LETTER_SIGNERS` | Set to the sole approved signatory, `secretary` or `president`. Letter of Certification checkout requires the configured signature and official seal to be readable. |
| `ORIGIN_SIGNERS` | Set to `secretary`, or `president` when the Secretary is absent. Certificate of Origin checkout requires that single signature and the official seal. |
| `NOC_SIGNERS` | Defaults to `secretary`. Set to `president` when the Secretary is absent. NOC checkout requires that single signature and the official seal. |
| `OLLAMA_URL`, `OLLAMA_MODEL` | Optional internal Ollama endpoint for assisted letter drafting. The default model name is `qwen2.5:3b`. |
| `NOC_OLLAMA_URL`, `NOC_OLLAMA_TEXT_MODEL` | Private Ollama endpoint and text model for drafting NOCs from local PDF extraction and English/Bangla OCR. The default model is `qwen3:4b-instruct`. |

Give the private signing directory and files read access for the container’s `node` group (GID 1000). Keep the configuration file readable only by the deployment administrator.

A Super Admin can set the Secretary and President designations and upload their JPEG or PNG signatures under **Staff accounts**. When both officers are ready, choose **Activate uploaded signatures** on the staff list. The Secretary needs Reviewer access, the President needs Approver access, and the official seal must be configured. Keep the configured signature files available until approvals pending at activation have issued.

Start the private NOC drafting service with `docker compose -f deploy/compose.ollama.yaml up -d` on the portal host after the portal network exists. Pull the model with `docker compose -f deploy/compose.ollama.yaml exec ollama ollama pull qwen3:4b-instruct` and set `NOC_OLLAMA_URL=http://ollama:11434` in the portal runtime. Back Office generates an editable draft from the signed application and attachments. Staff review the draft before approval and payment.

The readiness route initializes the PostgreSQL schema. Import the authorized register after readiness, with the private CSV supplied on stdin. The import requires IDs 0001–0674, retains source fields, and leaves account activation and dues verification to the Secretariat. It skips already imported IDs.

```sh
cd /opt/banglacraft-members
export APP_IMAGE="$(cat current-image)"
docker compose exec -T app node scripts/portal-data.mjs register < /private/member-register.csv
docker compose exec -T app node scripts/portal-data.mjs staff < /private/staff-roster.csv
```

Staff and vendors use their work email address or an assigned username of at least eight characters and password at [the Back Office](https://members.banglacraft.org/backoffice). The staff roster has headers `staff_username,name,email,roles,office,temporary_password,phone`. Leave `staff_username` blank for email-only access. Usernames must be unique and contain 8–64 ASCII letters, digits, periods, underscores, or hyphens, beginning with a letter or digit. Use lowercase role names separated by `|` and enter `secretary` or `president` in the office column when applicable. Enter a temporary password of at least eight characters and an optional phone number. Each new staff account must change its temporary password to a password of at least eight characters. Only the Secretary can verify member credentials using the member register.

A Super Admin signs in through the Back Office and lands on **Staff accounts**. This role manages staff and vendor profiles, ordinary role assignments, access, and temporary passwords. It has no application, document, payment, member-register, or workflow access. Assign it on a dedicated roster row with `superadmin` as the sole role and leave `office` blank.

Register `/api/payments/ipn` on the configured callback origin with SSLCommerz. In `live-test` mode, online checkout makes a real charge on the live store using the first two digits of the total in BDT. This applies to membership, renewal, Cash Incentive, Origin, Letter of Certification, and NOC. Cash Incentive uses the sum of the selected fees before taking the first two digits. All six use SSLCommerz’s payment-method chooser. Office cash uses the full fee. Verified POC payments advance the normal workflow and are excluded from official collections.

At handover, settle or cancel open test checkouts, set `SSL_MODE=live`, and restart the app. New checkouts use the full fee. Verified POC payments remain settled, and pending gateway callbacks validate against the charge stored for each attempt. Confirm a completed testbox transaction and review the official certificate layouts, the Cash Incentive declaration wording, and the remaining 12 tariff bands before opening the portal. The seeded tariff covers the 27 verified bands. Choose a Secretary with Approver access to publish new effective-dated fee versions.

Submitting a Cash Incentive application calculates a charge from its declared net FOB and the published fee schedule, then adds it to `/portal/cart`. Members can pay for their selection in one SSLCommerz checkout. One verified payment records each allocation and sends all selected new applications to the Operator for review. Each approved application receives its own certificate. Applications already awaiting payment after approval continue through their original workflow.

When a membership certificate is issued, the applicant’s uploaded signature becomes the company’s authorized signature for the same representative. The representative can replace it through **Update Profile**.

The published February 15, 2023 tariff contains 39 bands. In **Fee schedule**, Super Admin, Admin, Vendor, and the Secretary can create or edit drafts. A Secretary with Approver access publishes fee versions. An Admin can set a domestic-material percentage under **Cash Incentive settings** when an approved percentage is available. Members otherwise use the standard exporter declaration. The portal records the declaration text with the submission.

For a Cash Incentive release, configure `SSL_MODE=live-test` for the POC or `SSL_MODE=live` at handover. Supply the live store credentials, the production mail sender, and the Secretary and President signatures and official seal. Confirm SSLCommerz approves the portal and its configured callback origin, then register the matching IPN URL. Enable verified member accounts with confirmed membership status and dues, and provision staff for intake, review, and approval. Set `PORTAL_CASH_INCENTIVE=1` and recreate the app container when those inputs are ready.

The public Banglacraft logo and handicraft photographs are from the association's public home page. The interface follows the accessibility and responsive interaction guidance from [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill).

## Manual test portal

Start a separate local Compose project with sample data and a synthetic Certificate of Origin fee of ৳450.

```sh
export COMPOSE_PROJECT_NAME=banglacraft-manual DEV_PORT=3215 PORTAL_TEST=1 PORTAL_MANUAL_TEST=1
docker compose up --detach --build --wait
curl -fsS http://127.0.0.1:3215/api/health
docker compose exec -T app node scripts/portal-data.mjs fixtures
```

Open [member sign-in](http://127.0.0.1:3215/portal/sign-in) or [Back Office sign-in](http://127.0.0.1:3215/backoffice). Use separate browser profiles to keep member and staff sessions open at the same time.

| Account | Sign-in ID | Initial password |
| --- | --- | --- |
| Current member with a sample signature | `0001` | `TestMember!12345` |
| Overdue member for testing renewal | `0002` | `TestMember!12345` |
| Operator | `STAFF001` | `TestStaff!12345` |
| Secretary and Reviewer | `STAFF002` | `TestStaff!12345` |
| President and Approver | `STAFF003` | `TestStaff!12345` |
| Vendor | `VENDOR0001` | `TestStaff!12345` |
| Super Admin | `superadm` | `TestStaff!12345` |

For a new membership, [register an applicant](http://127.0.0.1:3215/portal/register) with an address ending in `@example.test`. Enter the displayed test code and choose **Become a Member**. After approval and issuance, the Secretary can find the assigned member ID under **Test email inbox**. Sign in with either the ID or the verified email and the password chosen during registration, then enter the displayed test code. Use sample documents and data. Certificates issued in this environment carry a synthetic test watermark.

Choose **Pay with test confirmation** and accept the popup to exercise payment and certificate release. Confirmations appear in collections as `test`. Office cash still has its own three-stage workflow. To use SSLCommerz testbox instead, set `SSL_MODE=sandbox`, `SSL_TEST_STORE`, and `SSL_TEST_PASSWORD` in the local environment and recreate the app container. Testbox IPNs require a callback address the gateway can reach.

## Workflow tests

Use an isolated disposable Compose project and set both `PORTAL_TEST=1` and `DEV_PORT=3215`. Test mode uses a synthetic mailbox, permits fixture accounts, and watermarks generated certificates.

```sh
export COMPOSE_PROJECT_NAME=banglacraft-test PORTAL_TEST=1 DEV_PORT=3215 PORTAL_ORIGIN=http://edge:3000
docker compose up --detach --build --wait
curl -fsS http://127.0.0.1:3215/api/health
docker compose exec -T app node scripts/portal-data.mjs fixtures
docker compose exec -T -e PLAYWRIGHT_BASE_URL=http://edge:3000 -e PLAYWRIGHT_REALTIME=1 app npm test
```

Use a fresh test database for each run because the tests exercise first sign-in, credential changes, and real workflow transitions against the synthetic records.

To exercise the fallback in the isolated stack, stop Redis with `docker compose stop redis` and run `docker compose exec -T -e PLAYWRIGHT_BASE_URL=http://edge:3000 -e PLAYWRIGHT_REALTIME_OUTAGE=1 app npm test -- --grep 'membership handoff catches up'`. Start Redis again with `docker compose start redis`.

## Membership dues automation

Automatic annual billing starts July 1, 2027, using the July–June membership year in Asia/Dhaka. Preserve the existing register. Reconcile verified dues and credits through June 30, 2027, from **Back Office → Member register → Membership dues**. Review and approve each proposed settlement or opening entry before collecting it.

Use **Member register → Dues approvals and reminder preview** to preview June 1, 8, 15, 22, and 29 and July 1. Leave `MEMBERSHIP_DUES_AUTOMATION` unset while reconciling opening records and reviewing reminder recipients. Set it to `1` in the private application environment and recreate the app to enable the worker. The worker posts scheduled annual charges once per member and term and checks reminders every 15 minutes after 09:00 Dhaka time on scheduled days. The portal calculates any annual charge due from the cutoff even if the worker has yet to post it. The delivery log prevents a restart from automatically sending an uncertain email again.

Confirm working SMTP delivery. New ledger renewals and inactive-member settlements use full-price SSLCommerz checkout in production. Use the live credentials with `SSL_MODE=live`, or set `MEMBERSHIP_DUES_LIVE=1` to enable full-price dues checkout while other services continue using `SSL_MODE=live-test`. Test with synthetic data and the existing isolated sandbox or manual test portal before enabling production collection.

[Membership dues rules](sessions/renewals-and-membership-certificates.md) · [Back Office procedures](sessions/back-office.md)
