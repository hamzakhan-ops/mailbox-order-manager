# QA notes

How the app was tested and how to test it yourself: the automated checks, a manual click-through
checklist for every screen, and the results of the last full run.

## 1. Test layers

| Layer                 | Command                    | Needs                             | What it proves                                                                      |
| --------------------- | -------------------------- | --------------------------------- | ----------------------------------------------------------------------------------- |
| Unit                  | `npm run test:unit`        | nothing                           | State machine (all 16 pairs), validation, error envelope, CSRF, rate limiter        |
| Integration           | `npm run test:integration` | Postgres (`docker compose up -d`) | Idempotent create under concurrency, isolation, auth, DB constraints, worker safety |
| Live API smoke        | `npm run qa:smoke`         | app + worker running, seeded DB   | 40 end-to-end checks over HTTP against the real app (list below)                    |
| Live two-worker check | `npm run qa:two-workers`   | app + **two** workers running     | Two worker processes never process the same order twice                             |
| Manual UI walkthrough | section 3                  | app + worker running              | Screens, live updates, filters, retry, error states                                 |

CI runs lint, format check, typecheck, migrations, seed (twice), unit + integration tests and a
production build on every pull request.

## 2. Results of the last full run

Run on **2026-12-18**, Windows 10, Node 24, PostgreSQL 16, `main` after PR #10, with the default `.env`
(20% provider failure rate).

| Check                                               | Result                                                                           |
| --------------------------------------------------- | -------------------------------------------------------------------------------- |
| `npm run db:setup` (migrations + seed)              | ✅ 1 migration applied, 3 users and 14 orders seeded (41 s)                      |
| `npm test` (unit + integration)                     | ✅ 11 files, **118 tests passed**                                                |
| `npm run qa:smoke`                                  | ✅ **40 / 40 checks passed**                                                     |
| `npm run qa:two-workers`                            | ✅ 12 / 12 orders finished, 0 orders claimed twice, 6 + 6 split across 2 workers |
| Every screen renders for the right role             | ✅ 200 for the owner/admin, 404 for others, 307 → `/login` without a session     |
| CSP: every `<script>` carries the per-request nonce | ✅ 0 scripts without nonce on all 9 pages checked                                |

> Postgres for this run came from a local PostgreSQL 16 build (the machine had no Docker yet) with the
> same user, password, port and databases as `docker-compose.yml`. The Docker path itself is exercised in
> CI, which uses the same `postgres:16` image.

### `qa:smoke` checks

| ID  | Area          | Check                                                                     |
| --- | ------------- | ------------------------------------------------------------------------- |
| A1  | Auth          | Wrong password → `401 INVALID_CREDENTIALS` error envelope                 |
| A2  | Auth          | Unknown email → the same error (no user enumeration)                      |
| A3  | Auth          | Login sets an `HttpOnly; SameSite=Lax` session cookie                     |
| A4  | Auth          | Admin login returns role `ADMIN`                                          |
| A5  | Auth          | API call without a session → `401 UNAUTHORIZED`                           |
| A6  | Auth          | Page without a session → redirect to `/login`                             |
| V1  | Validation    | Bad domain + count 0 → `400 VALIDATION_ERROR` with per-field details      |
| V2  | Validation    | Provider `yahoo`, count 51 → `400`                                        |
| V3  | Validation    | Missing `Idempotency-Key` header → `400`                                  |
| V4  | Validation    | Unknown field (`status`) in the body → `400` (client can't set status)    |
| V5  | Validation    | Empty body → `400`, no stack trace in the response                        |
| I1  | Idempotency   | First create → `201`                                                      |
| I2  | Idempotency   | Same key + same body → `200`, same order, `Idempotent-Replayed: true`     |
| I3  | Idempotency   | Same key + different body → `409 IDEMPOTENCY_KEY_REUSED`                  |
| I4  | Idempotency   | 8 identical POSTs in parallel → exactly **one** order                     |
| I5  | Authorization | Admin can't place customer orders → `403`                                 |
| S1  | Isolation     | Bob reads Alice's order via API → `404` (not 403: existence not revealed) |
| S2  | Isolation     | Bob opens Alice's order page → `404`                                      |
| S3  | Isolation     | Bob's order list contains none of Alice's orders                          |
| S4  | Authorization | Customer → admin list API → `403`                                         |
| S5  | Authorization | Customer → `/admin/orders` page → `404`                                   |
| S6  | Authorization | Customer → retry API → `403`                                              |
| S7  | CSRF          | POST with a foreign `Origin` → `403 CSRF_REJECTED`                        |
| S8  | Input         | Malformed order id → `404`                                                |
| S9  | Data exposure | Order JSON has no `requestHash`, `lockedBy`, lease or password fields     |
| S10 | Headers       | CSP with nonce, `frame-ancestors 'none'`, `nosniff`                       |
| W1  | Worker        | Every new order reaches `ACTIVE` or `FAILED`                              |
| W2  | Worker        | Order status matches its mailboxes (ACTIVE ⇔ all mailboxes active)        |
| W3  | Worker        | Each order has exactly one `PENDING → PROVISIONING` claim in its audit    |
| W4  | Worker        | Both outcomes seen: at least one `ACTIVE` and one `FAILED`                |
| W5  | Privacy       | Customer sees "Provisioning worker", not internal worker ids              |
| D1  | Admin         | Status filter returns only that status                                    |
| D2  | Admin         | Provider filter returns only that provider                                |
| D3  | Admin         | Page 1 and page 2 don't overlap                                           |
| D4  | Admin         | Admin sees orders from several customers                                  |
| D5  | State machine | Retry an `ACTIVE` order → `409 INVALID_TRANSITION`                        |
| D6  | Concurrency   | Two simultaneous retries → one `200`, one `409`                           |
| D7  | Worker        | Retried order finishes; mailboxes that were already ACTIVE are untouched  |
| D8  | Audit         | Retry is in the audit log with the admin as actor                         |
| L1  | Auth          | After logout the old cookie gets `401` (revoked server-side)              |

## 3. Manual UI checklist

Start the app and worker (README → Quick start). Tick each line; "→" is the expected result.

### Login (`/login`)

- [ ] Click a demo account card → email and password are filled in; **Sign in** works.
- [ ] Wrong password → inline error "Invalid email or password", no page reload, no hint whether the email exists.
- [ ] Customer lands on **My orders**; admin lands on the **admin console**.
- [ ] Open `http://localhost:3000/orders` in a private window → redirected to `/login`.

### Customer: create an order (`/orders/new`, as Alice)

- [ ] Submit empty → field errors under Domain and Mailboxes.
- [ ] Domain `not a domain` → "Enter a valid domain"; count `0` or `51` → range error.
- [ ] Domain `Acme-Demo.IO.` (capitals, trailing dot) → accepted and stored as `acme-demo.io`.
- [ ] Choose Google Workspace, 6 mailboxes → **Place order** → order detail page opens with status `PENDING`.
- [ ] **Double-click** Place order on a new order → still only one order in **My orders**.

### Customer: order detail (`/orders/<id>`)

- [ ] Without refreshing: status goes `PENDING → PROVISIONING → ACTIVE` or `FAILED`; mailbox tiles change one by one.
- [ ] Mailbox grid shows each address, its status, the provider id (`gws_…`/`m365_…`) when active, or the error when failed.
- [ ] Audit log shows every transition with time, actor ("Alice Carter", "Provisioning worker", or
      "Support team" for an admin, never the admin's name) and reason.
- [ ] A `FAILED` order shows the failure summary; the customer sees **no** Retry button.
- [ ] Polling stops once the order is final (no more refreshes in the Network tab).

### Customer: list (`/orders`)

- [ ] Only Alice's orders. Status badges match the detail page. Pagination works when there are > 10.
- [ ] Log in as Bob, paste one of Alice's order URLs → 404 page. Open `/admin/orders` → 404 page.

### Admin console (`/admin/orders`, as Admin)

- [ ] Status tabs show counts (All / Pending / Provisioning / Active / Failed) that add up.
- [ ] Click **Failed** → only failed orders; URL becomes `?status=failed` (shareable, survives refresh).
- [ ] Provider toggle Google / Microsoft narrows the list and the tab counts.
- [ ] Next / previous page keeps the filters.
- [ ] Each row shows customer, domain, provider, mailboxes active / total, status, created time.
- [ ] **Retry** on a failed row → row goes to `PENDING`, then is picked up by the worker.

### Admin: order detail (`/admin/orders/<id>`)

- [ ] Shows the customer's name and email, attempt number and the full audit log with actor names.
- [ ] **Retry** on a failed order → only the failed mailboxes go back to pending; active ones keep their ids.
- [ ] After retry the audit log has `FAILED → PENDING` by "Ada Admin", then a new claim and outcome.
- [ ] No Retry button on `PENDING`, `PROVISIONING` or `ACTIVE` orders.

### General

- [ ] Sign out → back to `/login`; browser Back does not show protected data.
- [ ] Browser console has no errors (especially no CSP violations) on any page.
- [ ] Narrow the window to phone width → layout stacks, tables scroll, nothing overlaps.
- [ ] Keyboard only: Tab through login and the create form; focus rings are visible.

### Tips

- See more failures: set `PROVIDER_FAILURE_RATE=0.6` in `.env`, restart the worker.
- See a stuck-worker recovery: stop the worker (Ctrl+C) **during** `PROVISIONING`, wait
  `WORKER_LEASE_MS` (30 s), start it again → the order is moved to `FAILED` with reason "lease expired"
  and can be retried.
- Start fresh: `npm run db:reset`.

## 4. Demo video script (2–3 min)

The brief asks the video to show: _customer creates an order, one success and one failure, admin sees
the audit log and retries, tests run._

1. **0:00** Login page → sign in as Alice (customer).
2. **0:15** New order: `acme.io`, Google, 3 mailboxes → watch it go live to `ACTIVE`.
3. **0:45** New order: `globex.io`, Microsoft, 10 mailboxes → likely ends `FAILED` (or set
   `PROVIDER_FAILURE_RATE=0.6` beforehand). Point at the failed mailbox tiles and the audit log.
4. **1:15** Sign out → sign in as Admin → filter **Failed** → open the order → audit log → **Retry** →
   watch only the failed mailboxes re-run → `ACTIVE`; show the new audit rows.
5. **2:00** Optional: as Bob, paste Alice's order URL → 404.
6. **2:15** Terminal: `npm test` → 118 passing (and optionally `npm run qa:smoke`).
