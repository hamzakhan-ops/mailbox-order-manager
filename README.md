# Mailbox Order Manager

> **Demo video (2–3 min):** _link coming soon_

An internal tool for selling pre-warmed Google Workspace and Microsoft 365 mailboxes. Customers place
orders, a background worker provisions each mailbox through a provider abstraction, and admins monitor
everything and retry failed orders. Each order moves through a strict, audited state machine:
`PENDING → PROVISIONING → ACTIVE | FAILED`, plus an admin retry `FAILED → PENDING`.

**Stack:** Next.js 16 (App Router) · TypeScript (strict) · PostgreSQL 16 · Prisma 7 · zod · Tailwind v4 · Vitest

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): patterns, where each one lives, why it was chosen, and the rejected alternatives
- [docs/AI_WORKLOG.md](docs/AI_WORKLOG.md): how the project was built with Claude Code
- [docs/QA.md](docs/QA.md): test layers, the last full QA run, a manual UI checklist and the demo script
- [CLAUDE.md](CLAUDE.md): rules Claude Code follows in this repo

---

## Quick start (about 5 minutes)

**Prerequisites:** Node.js ≥ 22.12 (tested on 24), npm, Docker Desktop. Port 5432 must be free.
(Without Docker, any PostgreSQL 16 works if it has the user, password and two databases listed in
`.env.example`.)

```bash
# 1. Setup
git clone https://github.com/hamzakhan-ops/mailbox-order-manager.git
cd mailbox-order-manager
cp .env.example .env            # PowerShell: Copy-Item .env.example .env
docker compose up -d            # Postgres 16 + an empty test database
npm ci                          # installs dependencies and runs `prisma generate`

# 2. Migrations
npm run db:migrate              # prisma migrate deploy

# 3. Seed
npm run db:seed                 # 1 admin, 2 customers, 14 sample orders (safe to run again)
```

`npm run db:setup` runs steps 2 and 3 together.

**4. Start the app and the worker** in two terminals:

```bash
npm run dev       # terminal 1 → http://localhost:3000
npm run worker    # terminal 2 → background provisioning worker
```

Without a running worker, new orders stay `PENDING`. You can start more than one worker; they never
process the same order twice.

### Logins (seeded)

All seeded accounts use the password **`Password123!`**.

| Role     | Email                | What you see                                            |
| -------- | -------------------- | ------------------------------------------------------- |
| Admin    | `admin@mailbox.test` | Every order, status/provider filters, pagination, retry |
| Customer | `alice@acme.test`    | Only Alice's orders                                     |
| Customer | `bob@globex.test`    | Only Bob's orders                                       |

The login page lists these accounts in development so you can sign in with one click. The list is hidden
when `NODE_ENV=production`.

### Things to try

1. Sign in as **Alice** → **New order** → e.g. `acme.io`, Google Workspace, 6 mailboxes.
   The detail page updates live as each mailbox is provisioned. About 20% of provider calls fail, so some
   orders end `FAILED`.
2. Double-click submit, or resubmit the same form: you still get **one** order (idempotency key).
3. Sign in as **Admin** → filter by `Failed` → open an order → **Retry**. Only the failed mailboxes are
   provisioned again, and the audit log shows every transition with its actor.
4. As **Bob**, open one of Alice's order URLs: you get a 404. Open `/admin/orders`: also a 404.

To see more failures, set `PROVIDER_FAILURE_RATE=0.6` in `.env` and restart the worker.

---

## Tests

```bash
npm test                  # unit + integration (integration needs Docker Postgres running)
npm run test:unit         # no database needed
npm run test:integration  # runs against mailbox_orders_test (created by docker compose)
npm run typecheck
npm run lint
```

- **Unit tests** (`tests/unit`):
  - the state machine (all 16 from→to pairs);
  - validation schemas;
  - the error envelope and CSRF check;
  - rate limiter, env parsing, mock providers, request hashing.
- **Integration tests** (`tests/integration`, real Postgres):
  - order creation: idempotent replay, key reuse → 409, 10 concurrent identical requests → exactly 1 order,
    cross-customer read → 404, admin-only use cases;
  - auth: sessions, expiry, logout revocation;
  - database CHECK constraints and the append-only audit trigger;
  - the worker: full lifecycle; retry re-provisions only failed mailboxes; **4 concurrent workers process
    each order exactly once**; the lease reaper; a worker that lost its lease cannot write.
- **CI** (`.github/workflows/ci.yml`) runs lint, format check, typecheck, migrations, seed (twice, to
  prove it can be re-run), all tests and a production build against a Postgres service on every PR.

Integration tests refuse to run unless the database name contains `test`, so they can never truncate your
development data.

### Live QA against the running app

With `npm run dev` and `npm run worker` running:

```bash
npm run qa:smoke         # 40 end-to-end HTTP checks: auth, validation, idempotency, isolation, CSRF, worker, admin retry
npm run qa:two-workers   # start a 2nd `npm run worker` first: 12 orders, each claimed exactly once
```

Results of the last full run, and a manual click-through checklist for every screen, are in
[docs/QA.md](docs/QA.md).

---

## API

All errors share one shape: `{ "error": { "code": "...", "message": "...", "details": {...}? } }`.
State-changing requests must come from the app's own origin (CSRF check).

| Method | Path                                                  | Who            | Notes                                                                                                                                                                                                                              |
| ------ | ----------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/auth/login`                                     | anyone         | `{ email, password }`, sets an httpOnly session cookie; rate-limited                                                                                                                                                               |
| `POST` | `/api/auth/logout`                                    | signed in      | revokes the session server-side                                                                                                                                                                                                    |
| `GET`  | `/api/me`                                             | signed in      | current user                                                                                                                                                                                                                       |
| `GET`  | `/api/orders?status=&provider=&page=&pageSize=`       | customer       | own orders only                                                                                                                                                                                                                    |
| `POST` | `/api/orders`                                         | customer       | body `{ domain, provider: "google"\|"microsoft", mailboxCount: 1..50 }`, **header `Idempotency-Key`** (8–255 chars). `201` created, `200` + `Idempotent-Replayed: true` on replay, `409` if the key was used with a different body |
| `GET`  | `/api/orders/:id`                                     | owner or admin | mailboxes + audit log; another customer's order → `404`                                                                                                                                                                            |
| `GET`  | `/api/admin/orders?status=&provider=&page=&pageSize=` | admin          | all orders; customers get `403`                                                                                                                                                                                                    |
| `POST` | `/api/admin/orders/:id/retry`                         | admin          | `FAILED → PENDING`; any other status → `409 INVALID_TRANSITION`                                                                                                                                                                    |

---

## Project layout

```
src/
  app/                 pages + thin route handlers (no business logic)
  components/          UI (ui/ primitives, orders/, shell/, auth/)
  server/
    domain/            state machine, errors, actor, request hash (pure)
    services/          use cases: validation, authorization, DTOs
    repositories/      the only place that touches Prisma / SQL
    providers/         MailboxProvider strategy + mock Google / Microsoft
    worker/            claim → provision → finalize, lease, reaper
    http/              route() wrapper, error envelope, CSRF, session helpers
    validation/        zod schemas
  proxy.ts             login redirect + per-request CSP nonce
worker/index.ts        worker process entry (npm run worker)
prisma/                schema, migrations (with CHECK constraints + audit trigger), seed
tests/unit, tests/integration
```

## Useful commands

| Command                  | What it does                                  |
| ------------------------ | --------------------------------------------- |
| `npm run db:seed`        | Re-seed demo data (safe to run again)         |
| `npm run db:reset`       | Drop, re-migrate and re-seed the dev database |
| `docker compose down -v` | Stop Postgres **and delete its data**         |

## Configuration

Everything is in `.env` (see [.env.example](.env.example)), validated with zod at startup:

- provider failure rate and latency (`PROVIDER_*`);
- worker poll interval, concurrency and lease length (`WORKER_*`);
- session lifetime (`SESSION_TTL_HOURS`);
- the app origin used for the CSRF check (`APP_URL`). If you serve the app on another host or port, change `APP_URL`.

---

## Known limitations

- **Rate limiting is in memory**, per app process. Several app instances would need a shared store (Redis or Postgres).
- **`X-Forwarded-For` is trusted** when deriving the client IP for rate limiting. Behind a real proxy,
  configure which hops to trust.
- **The mock providers' idempotency map lives in the worker's memory.** A real provider would dedupe on
  our idempotency key (the mailbox id) server-side; the worker already sends it on every call.
- **The worker polls** the database (default every 2 s) instead of using `LISTEN/NOTIFY`.
- **The UI polls** with `router.refresh()` every few seconds while an order is in progress, rather than
  using server-sent events.
- **Retry is manual** (admin only). There is no automatic backoff, and no order cancellation.
- **No sign-up or user management.** Users come from the seed.
- **The audit log stores the actor**, but there is no separate security log for logins.
- **No browser E2E tests** (Playwright). The business rules are covered by unit and integration tests and by
  the live HTTP checks in `npm run qa:smoke`. Every page was also checked for correct role access and
  CSP nonces. The screens themselves are covered by the manual checklist in [docs/QA.md](docs/QA.md).
- **Migrations were written for PostgreSQL** (CHECK constraints, trigger, `SKIP LOCKED`) and are not portable to other databases.
- If Postgres already had a data volume from an older setup, the test database might not exist. Run
  `docker compose down -v && docker compose up -d` to recreate it.

## Unfinished

All features in the brief are implemented, and the brief's priority list (order creation and state
machine → provider and worker → admin list with retry and audit log → customer views → tests) was built
in that order. Still open:

- **Demo video.** The link at the top is a placeholder. The recording script is in [docs/QA.md §4](docs/QA.md#4-demo-video-script-23-min).
- **Browser E2E tests** (see Known limitations).
- **The `docker compose` path was not run on the development machine,** which had no Docker. It is
  exercised in CI with the same `postgres:16` image, and the full QA run used a local PostgreSQL 16 with
  identical settings.

---

## Brief → where it is

| Requirement in the brief                                          | Where                                                                                                 |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Login, two roles (customer sees own, admin sees all)              | `src/server/services/auth.service.ts`, scoping in `order.service.ts`                                  |
| Create order (domain, google/microsoft, 1–50), idempotent         | `order.schema.ts`, `createOrder` + unique `(user_id, idempotency_key)`                                |
| Status flow, retry `FAILED → PENDING`, invalid rejected           | `src/server/domain/order-state-machine.ts`, `orderRepo.transition`                                    |
| Every transition audited                                          | `order_audit_logs`, written in the same transaction as the transition (append-only trigger)           |
| Worker + provider abstraction (mocks, latency, ~20% fail)         | `src/server/providers/*`, `src/server/worker/*`, `worker/index.ts`                                    |
| Running the worker twice never processes an order twice           | `FOR UPDATE SKIP LOCKED` + lease in `worker.repo.ts`; tested in `worker.test.ts` and `qa:two-workers` |
| Screens: customer list, create, detail with mailboxes + audit     | `src/app/(app)/orders/**`                                                                             |
| Admin list with status/provider filters, pagination, retry        | `src/app/(app)/admin/orders/**`                                                                       |
| zod validation, consistent error responses                        | `src/server/validation/*`, `src/server/http/route.ts`                                                 |
| Strict TS, Prisma, migrations, seed, docker-compose, .env.example | `tsconfig.json`, `prisma/`, `docker-compose.yml`, `.env.example`                                      |
| Layered code                                                      | `src/app` → `services` → `repositories` (enforced by ESLint)                                          |
| State-machine unit tests, order-creation integration test         | `tests/unit/order-state-machine.test.ts`, `tests/integration/order.service.test.ts`                   |
| ARCHITECTURE.md, CLAUDE.md, AI_WORKLOG.md                         | `docs/ARCHITECTURE.md`, `CLAUDE.md`, `docs/AI_WORKLOG.md`                                             |
