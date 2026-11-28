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

The app port binds to the VPS loopback interface. When DNS points `members.banglacraft.org` to the production VPS, set `COMPOSE_PROFILES=public` in the server environment file to enable Caddy. The next release starts the HTTPS proxy. Caddy obtains and renews the Let's Encrypt certificate through ACME, using the persistent `caddy-data` volume.

## Portal configuration and member register

The public site and staff sign-in are available in the default deployment. In production, put runtime settings in the VPS's private `/opt/banglacraft-members/.portal.env` file. Restart the app service after changing it.

| Setting | Purpose |
| --- | --- |
| `PORTAL_OPEN=1` | Enable member sign-in and applicant registration after activation checks. |
| `SMTP_URL`, `MAIL_FROM`, `ENQUIRY_TO` | Mail transport, approved sender, and Secretariat enquiry inbox. |
| `SSL_MODE` | Set to `sandbox` for testbox verification or `live` once the store covers members.banglacraft.org. Leave unset to use staff-recorded office cash. |
| `SSL_TEST_STORE`, `SSL_TEST_PASSWORD` | Testbox credentials. |
| `SSL_LIVE_STORE`, `SSL_LIVE_PASSWORD` | Live credentials. |
| `SECRETARY_SIGNATURE`, `PRESIDENT_SIGNATURE`, `OFFICIAL_SEAL` | Absolute paths under `/run/banglacraft` to the approved JPEG or PNG files. The container reads them from the VPS's private directory. |
| `LETTER_SIGNERS`, `ORIGIN_SIGNERS` | Approved designation for each service, one of `secretary`, `president`, or `both`. |
| `ORIGIN_FEE` | Approved Certificate of Origin fee in whole BDT. Set to `0` if approved as free. |
| `OLLAMA_URL`, `OLLAMA_MODEL` | Optional internal Ollama endpoint for assisted letter drafting. The default model name is `qwen2.5:3b`. |

Give the private signing directory and files read access for the container’s `node` group (GID 1000). Keep the configuration file readable only by the deployment administrator.

The readiness route initializes the PostgreSQL schema. Import the authorized register after readiness, with the private CSV supplied on stdin. The import requires IDs 0001–0674, retains source fields, and leaves account activation and dues verification to the Secretariat. It skips already imported IDs.

```sh
cd /opt/banglacraft-members
export APP_IMAGE="$(cat current-image)"
docker compose exec -T app node scripts/portal-data.mjs register < /private/member-register.csv
docker compose exec -T app node scripts/portal-data.mjs staff < /private/staff-roster.csv
```

Staff and vendors use their work email address or an assigned username of at least eight characters and password at [the Back Office](https://members.banglacraft.org/backoffice). The staff roster has headers `staff_username,name,email,roles,office,temporary_password,phone`. Leave `staff_username` blank for email-only access. Usernames must be unique and contain 8–64 ASCII letters, digits, periods, underscores, or hyphens, beginning with a letter or digit. Use lowercase role names separated by `|` and enter `secretary` or `president` in the office column when applicable. Enter a temporary password of at least eight characters and an optional phone number. Each new staff account must change its temporary password to a password of at least eight characters. Only the Secretary can verify member credentials using the member register.

A Super Admin signs in through the Back Office and lands on **Staff accounts**. This role manages staff and vendor profiles, ordinary role assignments, access, and temporary passwords. It has no application, document, payment, member-register, or workflow access. Assign it on a dedicated roster row with `superadmin` as the sole role and leave `office` blank.

Register the production IPN URL `https://members.banglacraft.org/api/payments/ipn` with SSLCommerz. Confirm a completed testbox transaction and review the official certificate layouts, the Cash Incentive declaration wording, and the remaining 12 tariff bands before opening the portal. The seeded tariff covers the 27 verified bands. Choose a Secretary with Approver access to publish new effective-dated fee versions.

The public Banglacraft logo and handicraft photographs are from the association's public home page. The interface follows the accessibility and responsive interaction guidance from [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill).

## Workflow tests

Use an isolated disposable Compose project and set both `PORTAL_TEST=1` and `DEV_PORT=3215`. Test mode uses a synthetic mailbox, permits fixture accounts, and watermarks generated certificates.

```sh
export COMPOSE_PROJECT_NAME=banglacraft-test PORTAL_TEST=1 DEV_PORT=3215 PORTAL_ORIGIN=http://127.0.0.1:3000
docker compose up --detach --build --wait
curl -fsS http://127.0.0.1:3215/api/health
docker compose exec -T app node scripts/portal-data.mjs fixtures
docker compose exec -T -e PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 app npm test
```

Use a fresh test database for each run because the tests exercise first sign-in, credential changes, and real workflow transitions against the synthetic records.
