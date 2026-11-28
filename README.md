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
