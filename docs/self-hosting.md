# Self-hosting Inbox

Three ways to run it for real, from the least to the most moving parts. Pick one.

**Read this first.** The build session has run Inbox on one laptop: with the built-in database, and with a Postgres 17 server started from Postgres.app. It has **not** run it in Docker (there was none on the machine), on a hosted platform, behind a real proxy, or on the internet. Every command below was written with care and the files are checked by tests, but the first person to run each path for real should expect to fix something small, and is asked to say what.

## What every path needs

| Setting | What it is | Notes |
|---|---|---|
| `INBOX_SECRET` | A long random value. It protects stored keys, sessions and signed links | Make it once (`openssl rand -hex 32`) and never lose it. The server refuses to start without one when it keeps data. A backup's stored keys open only with the same secret |
| `INBOX_PUBLIC_URL` | The address people reach the desk at, with `https://` | Used in links in outgoing mail and for the chat script. Live sending is refused without it |
| A database | The built-in one (`INBOX_DATA_DIR=/a/folder`), or a Postgres server (`DATABASE_URL=...`) | Use a Postgres server for more than a few people: on one laptop it measured about ten times faster (`docs/perf/README.md`) |
| A proxy with a certificate | Inbox speaks plain HTTP on one port. Something in front must hold the certificate | Tell Inbox how many proxies stand in front with `INBOX_TRUST_PROXY` (usually `1`), or every caller looks like the proxy and the limits stop working. Never set it higher than the truth |
| A first account | `scripts/new-account.mts` | It prints a first password once. Nothing is emailed |
| A backup you have tried restoring | `scripts/backup.mts`, `scripts/restore.mts` | From your own timer. See `docs/upgrading.md` |

Real sending is **off** until you set `INBOX_LIVE_SEND=yes` and add mail or text keys. Until then approved replies are held in the catcher and nothing leaves. Leave it that way for your first days.

The Postgres role in `DATABASE_URL` must own its database and be allowed to create one role (`inbox_app`). It does not need to be a superuser. At every start the server checks on that very database that the wall between accounts stands, and refuses to start if it does not.

## Path 1: one Linux server you look after

For someone comfortable with a server. One machine, Node 22, a Postgres server, a proxy.

1. Install Node 22 and Postgres. Make the database:

```bash
sudo -u postgres psql -c "CREATE ROLE inbox LOGIN PASSWORD 'choose-a-password' CREATEROLE" -c "CREATE DATABASE inbox OWNER inbox"
```

2. Put the code in `/opt/inbox`, run `npm ci --omit=dev` as an ordinary user (not root), and write `/opt/inbox/.env` readable only by that user:

```text
INBOX_SECRET=<your long random value>
INBOX_PUBLIC_URL=https://desk.your-company.example
DATABASE_URL=postgres://inbox:choose-a-password@127.0.0.1:5432/inbox
INBOX_TRUST_PROXY=1
INBOX_LOG=json
```

3. Run it under systemd so it starts at boot and restarts if it stops. `/etc/systemd/system/inbox.service`:

```ini
[Unit]
Description=Inbox
After=network.target postgresql.service

[Service]
User=inbox
WorkingDirectory=/opt/inbox
ExecStart=/opt/inbox/node_modules/.bin/tsx src/server/main.ts
Restart=on-failure
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

4. Put a proxy in front. With Caddy, which gets the certificate itself, the whole configuration is:

```text
desk.your-company.example {
    header Strict-Transport-Security "max-age=31536000"
    reverse_proxy 127.0.0.1:4100
}
```

Inbox listens on this machine only (`127.0.0.1`) by default, so only the proxy can reach it. Keep it that way.

5. Make the first account, then sign in:

```bash
cd /opt/inbox && node_modules/.bin/tsx scripts/new-account.mts "Your business" you@your-company.example "Your name"
```

## Path 2: Docker Compose

`Dockerfile` and `compose.yaml` are in the repository. The compose file starts a Postgres server and the desk, waits for the database, and publishes the desk on this machine only.

```bash
cp .env.example .env
```

Set `INBOX_SECRET` and `POSTGRES_PASSWORD` in `.env` to long random values, and `INBOX_PUBLIC_URL` to your address. Then:

```bash
docker compose up -d
```

```bash
docker compose exec inbox node_modules/.bin/tsx scripts/new-account.mts "Your business" you@your-company.example "Your name"
```

```bash
curl http://localhost:4100/healthz
```

Put the same kind of proxy in front as in path 1, and set `INBOX_TRUST_PROXY=1` in `.env`. Back up with `docker compose exec inbox node_modules/.bin/tsx scripts/backup.mts /data/backup.jsonl.gz` and copy the file out; a database volume is not a backup.

**Not run.** `tests/deploy-files.test.ts` checks the files against what the server reads. Nobody has built or started this image.

## Path 3: a hosting platform with a managed database

A platform that builds from a Dockerfile, gives you a managed Postgres and holds the certificate. `examples/deploy/render.yaml` is a ready file for one such host (Render); it was checked against that host's published schema on 2026-11-21 and has not been deployed. Other hosts differ in the file, not in what is needed:

- build from the `Dockerfile`;
- a Postgres database, with its connection string in `DATABASE_URL`;
- `INBOX_SECRET` generated once and kept;
- `INBOX_HOST=0.0.0.0` (the Dockerfile sets it) and the port the host expects;
- `INBOX_TRUST_PROXY=1`, because the host's own proxy stands in front;
- a health check on `/healthz`;
- one instance. Rate limits are kept in each process's memory, so two instances each count for themselves.

Check before you choose a host: does its managed Postgres let your database role create another role? Inbox needs one (`inbox_app`) for the wall between accounts. If the host forbids it, the server says so at start and stops.

## After it is up

- `GET /healthz` for the host's health check. `GET /metrics` for a monitoring tool, only with `INBOX_METRICS_TOKEN` set.
- Logs never carry addresses, phone numbers or message text. With `INBOX_LOG=json` each line is one JSON object.
- Background work (timers, replies set for later, mailbox checks, retention, large imports) is a queue in the database. More than one server process can share it, though that was tested inside one test process, not with real separate processes.
- Upgrades: `docs/upgrading.md`. Many businesses on one install: `docs/many-accounts.md`. What is and is not protected: `docs/security/review.md` and `docs/privacy.md`.

## Running the tests against your own Postgres

```bash
INBOX_TEST_DATABASE_URL=postgres://a_role_that_may_create_databases@localhost:5432/postgres npm run test:server
```

Each test file makes its own new database on that server and drops it afterwards. Point it at a server you do not mind it using.

## Not built

A way to run without any proxy (Inbox does not hold certificates), rate limits shared between processes, a ready image on a registry, charts for Kubernetes, and any managed service.
