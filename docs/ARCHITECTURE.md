# Architecture

Mailbox Order Manager is a Next.js 16 (App Router) app with a separate background worker
process, both on one PostgreSQL database. This document names each design pattern used,
where it lives, why it was chosen, and one alternative that was rejected.

```
 Browser ──► proxy.ts (CSP nonce, optimistic login redirect)
    │
    ├─► Pages (server components) ─┐
    │                              ├─► Services ──► Repositories ──► PostgreSQL
    └─► Route handlers (/api/*) ───┘   (rules,      (Prisma, SQL)       ▲
                                        authz)                          │
 Worker process (npm run worker) ──► OrderProcessor ──► workerRepo ─────┘
                                          │
                                          └─► MailboxProvider (Strategy) ─► Google / Microsoft mocks
```

## Layers and where things live

| Layer          | Path                                    | Responsibility                                                          | May import                       |
| -------------- | --------------------------------------- | ----------------------------------------------------------------------- | -------------------------------- |
| Routes & pages | `src/app/**`                            | Authenticate, pass raw input to **one** service call, render / `json()` | services, `server/http`          |
| HTTP adapter   | `src/server/http/`                      | Error envelope, CSRF check, cookies, actor guards                       | services, domain                 |
| Services       | `src/server/services/`                  | Validation, authorization, business rules, DTO mapping                  | repositories, domain, validation |
| Domain         | `src/server/domain/`                    | Pure rules: state machine, errors, request hash                         | nothing stateful                 |
| Repositories   | `src/server/repositories/`              | All SQL / Prisma, transactions, concurrency control                     | `server/db`                      |
| Providers      | `src/server/providers/`                 | Mailbox provider strategies                                             | domain types                     |
| Worker         | `src/server/worker/`, `worker/index.ts` | Claim / provision / finalize loop                                       | repositories, providers          |

The layering is **enforced**, not just a convention: ESLint (`eslint.config.mjs`) fails the build if
anything outside `src/server/repositories` imports the database client.

---

## Patterns

### 1. Layered architecture with a service layer

- **Where:** `src/server/services/order.service.ts`, `auth.service.ts`. Route handlers such as
  `src/app/api/orders/route.ts` are 3–5 lines.
- **Why:** the brief forbids business logic in route handlers and components. More importantly, pages and
  the JSON API call the **same** service functions, so validation, idempotency and authorization have one
  implementation and can't drift apart.
- **Rejected:** Server Actions as the primary mutation path. They would put a second entry point next
  to the API that has to repeat CSRF, validation and error mapping, and the brief asks for consistent error
  responses, which a JSON API gives naturally.

### 2. Repository

- **Where:** `src/server/repositories/{order,worker,session,user}.repo.ts`, `transaction.ts`.
- **Why:** concurrency control (compare-and-set, `FOR UPDATE SKIP LOCKED`, lease guards) is SQL-level
  detail. Keeping it in one place makes the safety arguments reviewable and keeps services free of Prisma
  types. Repositories also choose which columns leave the database (`orderSummarySelect`,
  `orderDetailSelect`), so internal fields like `request_hash` and the lease are never selected for API responses.
- **Rejected:** a generic `BaseRepository<T>` with CRUD methods. The interesting operations
  (`createIfAbsent`, `transition`, `claimNext`) are not CRUD, and a generic layer would just add indirection.

### 3. State machine (transition table)

- **Where:** `src/server/domain/order-state-machine.ts`.
- **Why:** the brief requires invalid transitions to be rejected. A pure table (`PENDING → PROVISIONING`,
  `PROVISIONING → ACTIVE | FAILED`, `FAILED → PENDING`) is trivially unit-testable (all 16 pairs are tested)
  and is the single source of truth. `orderRepo.transition()` is the **only** code that writes `status`: it
  asserts the table, performs a compare-and-set `UPDATE … WHERE status = :from`, and inserts the audit row in
  the same transaction. That gives three guarantees: an invalid move throws `InvalidTransitionError` (409),
  a lost race throws instead of overwriting, and the audit log can never diverge from the real history.
  Who may make a move (customer / admin / worker) is an authorization rule and lives in the services.
- **Rejected:** XState. Four states and four edges don't justify a statechart runtime, and the hard part
  here is persistence under concurrency, which XState does not address.

### 4. Optimistic concurrency (compare-and-set) plus row locks where it matters

- **Where:** `orderRepo.transition()` (CAS on status); `retryOrder` uses `SELECT … FOR UPDATE`
  (`orderRepo.lockStatus`) before resetting mailboxes.
- **Why:** CAS makes every transition safe without holding locks. The retry path locks because it does two
  writes (reset failed mailboxes, then transition) that must see the same status. Tested: two simultaneous
  retries produce exactly one `FAILED → PENDING` audit row.
- **Rejected:** a `version` column with application-level retries. The status itself is the natural
  version here, so a separate counter adds nothing.

### 5. Idempotency key with request fingerprint

- **Where:** `createOrder` in `order.service.ts`, `orderRepo.createIfAbsent`, unique index
  `orders(user_id, idempotency_key)`, `hashOrderRequest` in `src/server/domain/order-request.ts`, and the form
  in `create-order-form.tsx`.
- **Why:** `POST /api/orders` requires an `Idempotency-Key` header.
  - Same key + same normalized body → the original order (`200`, `Idempotent-Replayed: true`).
  - Same key + different body → `409 IDEMPOTENCY_KEY_REUSED`.
  - Concurrent duplicates are settled by the **unique index**, not by read-then-insert: the loser catches the
    unique violation and reads the winner's row. Tested with 10 parallel identical requests → 1 order.
  - Keys are scoped per customer, so one customer can't probe another's keys.
  - The form keeps one key per payload: a double click reuses it, and an edit makes a new one.
- **Rejected:** dedupe by `(customer, domain, provider)` within a time window. That blocks legitimate
  repeat orders and still races without a unique constraint.

### 6. Strategy + Registry (provider abstraction)

- **Where:** `src/server/providers/mailbox-provider.ts` (interface), `mock-provider.ts`
  (Google Workspace / Microsoft 365 profiles), `registry.ts`.
- **Why:** the worker only knows `MailboxProvider.provisionMailbox()`. Adding a provider, or swapping a mock
  for the real Admin SDK / Graph client, is one class plus one registry line, with no changes to the worker.
  Latency, failure rate, randomness and `sleep` are injected, so tests are deterministic and fast. Calls
  carry the **mailbox id as an idempotency key**, which is what makes crash recovery and retries safe.
- **Rejected:** `switch (order.provider)` inside the worker. It works for two providers, but couples
  provider quirks to the orchestration logic and makes the worker impossible to test without the mocks' timing.

### 7. Database-backed queue + competing workers with leases

- **Where:** `src/server/repositories/worker.repo.ts`, `src/server/worker/order-processor.ts`,
  `src/server/worker/worker.ts`, `worker/index.ts`.
- **How it guarantees "never processed twice":**
  1. **Claim:** `SELECT id FROM orders WHERE status='PENDING' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
     then a CAS `PENDING → PROVISIONING` (with audit row, `attempt + 1`, `locked_by`, `lease_expires_at`) in the
     same transaction. Concurrent workers skip each other's rows instead of blocking or double-claiming.
  2. **Lease + heartbeat:** while provisioning, the worker renews `lease_expires_at` every `lease/3`.
  3. **Guarded writes:** every mailbox update and the final transition include
     `status = 'PROVISIONING' AND locked_by = <this worker>`, so a worker that stalled past its lease can't write.
  4. **Reaper:** expired leases move `PROVISIONING → FAILED` (actor `SYSTEM`), so they surface for admin retry.
  5. **Database invariant:** a CHECK constraint makes "has a lease" ⇔ "is PROVISIONING", so no code path can
     leave a half-claimed order.
  6. Provider calls run **outside** transactions, so no row lock is held for the seconds a call takes.
  7. **Retry re-runs only FAILED mailboxes**; ACTIVE ones are never re-provisioned.
  - Tested: 4 concurrent workers over 5 orders → each order claimed once, 15 provider calls, no duplicates.
    Also tested: reaper, lost-lease writes rejected, retry provisions only the failed mailbox.
- **Rejected:** BullMQ + Redis (or pg-boss). A second system to run and keep consistent with Postgres, and
  the order row would still need its own state machine. Using the orders table as the queue means a status
  change and its enqueue are one atomic write.

### 8. Unit of work (transactions as a function)

- **Where:** `withTransaction(fn)` in `src/server/repositories/transaction.ts`.
- **Why:** services compose several repository calls atomically (`retryOrder`) without seeing Prisma.
- **Rejected:** passing a Prisma client through every service signature.

### 9. Exception mapping / error envelope (decorator around handlers)

- **Where:** `route()` in `src/server/http/route.ts`, `AppError` hierarchy in `src/server/domain/errors.ts`.
- **Why:** services throw typed errors; one wrapper maps them to `{ error: { code, message, details? } }`
  with the right status (`400` validation with per-field details, `401`, `403`, `404`, `409`, `429` +
  `Retry-After`). Anything unexpected becomes a generic `500` with no stack, SQL or Prisma text. The same
  wrapper applies the CSRF Origin check to every state-changing route, so it can't be forgotten.
- **Rejected:** `try/catch` in each handler, which is repetitive and easy to make inconsistent.

### 10. Factories for dependency injection

- **Where:** `createAuthService(deps)`, `createOrderProcessor(opts)`, `createProviderRegistry(env)`.
- **Why:** rate limiters, clocks, providers and loggers are injected, so integration tests can control time
  (session expiry), limits and provider behaviour without mocks of modules.
- **Rejected:** a DI container. Plain factories are enough at this size.

---

## Security model

- **Authentication:** opaque 256-bit session token in an `httpOnly`, `SameSite=Lax` cookie (`__Host-` +
  `Secure` in production). Only its SHA-256 is stored. Logout deletes the row.
- **Login:** the same error for unknown email and wrong password, timing-equalized with a dummy bcrypt
  compare, and rate-limited per (ip, email) and per ip.
- **Authorization lives in services**, next to the data:
  - customer reads are always filtered by `user_id`;
  - another customer's order (or a malformed id) is **404, not 403**, so ids can't be probed;
  - admin-only use cases (`listAllOrders`, `getStatusCounts`, `retryOrder`) check the role themselves;
  - `proxy.ts` only does an optimistic redirect and is not a security boundary.
- **Data minimization:** DTOs never include the request hash or lease. Customers see "Support team"
  rather than admin names in the audit log.
- **CSRF:** `Origin` / `Sec-Fetch-Site` check on every non-GET API call, plus `SameSite=Lax`.
- **XSS / clickjacking:** per-request nonce CSP with `strict-dynamic`, `frame-ancestors 'none'`,
  `X-Frame-Options: DENY`, `nosniff`, and `no-store` on the API.
- **Input:** zod on every body, query, param, header and env var. Unknown fields are rejected, so a client
  can't set `status` or `userId`.
- **Defence in depth in the database:** CHECK constraints (count 1–50, lowercase domain, lease ⇔ PROVISIONING)
  and an append-only trigger on `order_audit_logs`.

## Rendering strategy

Next 16 enables Cache Components in new projects. It is **disabled** here on purpose. Every page is
per-user and shows state that changes every few seconds, so all rendering is request-time. Leaving it on
would require wrapping each session read in `<Suspense>` and would introduce a cache that could serve one
user's data to another. Live updates use `router.refresh()` polling while an order is in progress.
_Rejected:_ Server-Sent Events. They need a long-lived connection per viewer plus a change feed
(LISTEN/NOTIFY). Polling every 2–3 s, only while work is in flight, is simpler and fine at this scale.

## Data model

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ orders : places
  orders ||--|{ mailboxes : contains
  orders ||--o{ order_audit_logs : records
  users ||--o{ order_audit_logs : "acts in"
  orders {
    uuid id
    uuid user_id
    varchar domain "lowercase (CHECK)"
    enum provider "GOOGLE | MICROSOFT"
    int mailbox_count "1..50 (CHECK)"
    enum status "PENDING | PROVISIONING | ACTIVE | FAILED"
    varchar idempotency_key "unique per user"
    char request_hash
    int attempt
    varchar locked_by "lease, iff PROVISIONING (CHECK)"
    timestamptz lease_expires_at
  }
  mailboxes {
    uuid id "provider idempotency key"
    varchar address
    enum status
    varchar external_id
    int attempts
  }
  order_audit_logs {
    enum from_status "null on creation"
    enum to_status
    enum actor_type "USER | WORKER | SYSTEM"
    varchar reason
    json metadata
  }
```

## Order lifecycle

```mermaid
sequenceDiagram
  participant C as Customer
  participant API as /api/orders
  participant DB as PostgreSQL
  participant W as Worker
  participant P as Provider (Strategy)
  C->>API: POST {domain, provider, count} + Idempotency-Key
  API->>DB: INSERT order + mailboxes + audit (unique user+key)
  API-->>C: 201 (or 200 replay / 409 key reuse)
  W->>DB: SELECT … FOR UPDATE SKIP LOCKED; PENDING→PROVISIONING + lease
  loop each remaining mailbox (concurrency N, lease heartbeat)
    W->>P: provisionMailbox(idempotencyKey = mailbox.id)
    P-->>W: ok(externalId) | error
    W->>DB: update mailbox (only if lease still held)
  end
  W->>DB: PROVISIONING→ACTIVE | FAILED, clear lease, audit
  Note over C,DB: Admin retry: FAILED→PENDING, resets only FAILED mailboxes
```
