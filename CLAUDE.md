# CLAUDE.md — Mailbox Order Manager

Guidance for Claude Code when working in this repository.

@AGENTS.md — Next.js 16 ships breaking changes; read `node_modules/next/dist/docs/` before using a Next API.

## What this is

Internal tool for selling pre-warmed Google / Microsoft mailboxes. Customers create orders,
a background worker provisions mailboxes through a provider abstraction, admins monitor and
retry failed orders. Next.js App Router + strict TypeScript + PostgreSQL (Prisma).

## Commands

- `docker compose up -d` — start Postgres (port 5432)
- `npm run dev` — Next.js app on http://localhost:3000
- `npm run worker` — background provisioning worker (separate process)
- `npm run db:migrate` / `npm run db:seed` / `npm run db:reset`
- `npm test` (all) · `npm run test:unit` · `npm run test:integration` (needs Postgres)
- `npm run typecheck` · `npm run lint`

## Architecture rules (non-negotiable)

1. **Layers:** `app/` (routes, pages, components) → `server/services` → `server/repositories` → Prisma.
   - Route handlers only: authenticate, parse/validate input, call one service, map the result.
   - Components never import Prisma or repositories. Server components call services.
   - Prisma is imported **only** in `src/server/repositories/**`, `src/server/db.ts`, `prisma/seed.ts`, and tests.
2. **State changes go through the state machine** (`src/server/domain/order-state-machine.ts`).
   Never write `status` directly; use the repository's compare-and-set transition, which also writes the audit log in the same transaction.
3. **Authorization lives in services**, not only in the UI or the proxy. Customer reads are always scoped
   by `userId`; a foreign order returns `NotFoundError` (404), never 403.
4. **Errors:** throw `AppError` subclasses from `src/server/domain/errors.ts`; the HTTP wrapper maps
   them to `{ error: { code, message, details? } }`. Never leak stack traces or Prisma messages.
5. **Validation:** every external input (body, query, params, headers, env) passes through a zod schema in `src/server/validation`.
6. **Worker safety:** orders are claimed with `FOR UPDATE SKIP LOCKED` + compare-and-set; provider calls happen
   outside DB transactions; mailboxes already `ACTIVE` are never re-provisioned.

## Conventions

- Strict TS: no `any`, no non-null `!` unless justified in a comment.
- Files: kebab-case. Services export plain functions grouped per module.
- Tests: unit tests in `tests/unit`, DB tests in `tests/integration` (real Postgres, `DATABASE_URL_TEST`).
- Commits: small and conventional (`feat:`, `fix:`, `chore:`, `test:`, `docs:`). One branch + PR per task.
- Never commit `.env` or the task PDF.
- Pin exact versions for code generators (`prisma`, `@prisma/*`) and check `npm ls` after installing.

## Review checklist before each PR

- [ ] No business logic in `route.ts` or components
- [ ] Every query that returns customer data is scoped by actor
- [ ] Typecheck, lint and tests pass
- [ ] AI_WORKLOG.md updated if Claude got something wrong
