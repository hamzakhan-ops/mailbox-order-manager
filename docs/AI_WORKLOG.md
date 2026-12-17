# AI Worklog

How this project was built with Claude Code: planning, key prompts, where Claude was wrong,
what was changed by hand, and time per phase.

## 1. Planning approach

1. Gave Claude Code the task PDF and asked for a plan **before any code** (plan mode, read-only).
2. Claude inspected the machine first (Node 24, git, gh available; **no Docker, no Postgres**) and
   asked three blocking questions instead of assuming:
   - how to get Postgres → _install Docker Desktop_ so the reviewer's `docker compose` path is tested;
   - whether I write core pieces by hand → _yes_, the state-machine transition table and the worker claim query;
   - git flow → _one branch + PR per task, merged after checks_.
3. The approved plan splits the work into 12 tasks, each with its own branch and PR, ordered by the
   brief's priority list (order creation + state machine → provider + worker → admin → customer views → tests).
4. Security was made an explicit, testable requirement up front (scoped queries, 404 for foreign orders,
   hashed session tokens, Origin check, rate-limited login) rather than something bolted on later.

## 2. Key prompts

_(filled in as the work progresses)_

## 3. Where Claude Code was wrong and how it was fixed

_Only real incidents from this session._

### 3.1 Installed a Prisma release candidate without noticing (task 1)

- **What happened:** Claude ran `npm install -D prisma` without a version. npm's `latest` dist-tag for
  `prisma` points at `8.0.0-rc.43`, while `@prisma/client` resolved to `7.10.1`. A mismatched CLI and client
  generate a broken client.
- **How it was caught:** reviewing `npm ls prisma @prisma/client` after install, before writing any schema.
- **Fix:** pinned exact versions (`prisma`, `@prisma/client`, `@prisma/adapter-pg` all `7.10.1`, `-E`).
- **Lesson → CLAUDE.md rule:** pin exact versions for code generators and check `npm ls` after every install.

### 3.2 Assumed the Next.js it knows (task 1)

- **What happened:** the scaffold generated Next.js 16.5 with `cacheComponents: true`. Under that flag,
  reading `cookies()` outside `<Suspense>` is a build error, and every page here reads the session.
  Claude's default patterns (read the session at the top of a layout) would have failed the build.
- **How it was caught:** the scaffold's `AGENTS.md` says the APIs differ from training data, so the bundled
  docs (`node_modules/next/dist/docs/app/guides/authentication-with-cache-components.md`) were read first.
- **Fix / decision:** Cache Components disabled on purpose (per-user, live data), documented in ARCHITECTURE.md.
  Also `middleware.ts` is now `proxy.ts` in Next 16.

### 3.3 A worker test that assumed concurrent calls arrive in order (task 6)

- **What happened:** the lifecycle test asserted that provider calls arrived in address order
  (`mailbox-01`, `-02`, `-03`). The worker provisions mailboxes with concurrency 3, and each call starts
  only after its own `startMailbox` DB write returns, so the order is not deterministic. It passed locally by luck
  and failed in CI.
- **How it was caught:** CI on PR #6 (the integration job runs against a real Postgres service).
- **Fix:** compare the set of provisioned addresses (sorted), not the call order. The worker code was right;
  the test encoded an assumption the design deliberately does not make.

### 3.4 Logging and timer bugs in the first worker draft (task 6)

- **What happened:** the first draft logged errors with `JSON.stringify`, which prints `{}` for an `Error`
  (no enumerable fields), and the poll loop's `sleep()` added an `abort` listener on every iteration without
  removing it, so a long-running worker would pile up listeners.
- **How it was caught:** reading the draft before running it.
- **Fix:** a JSON replacer that serializes `Error` as `{ name, message }`; the abort listener is registered
  with `{ once: true }` and removed when the timer fires.

## 4. Changed by hand

_(filled in as the work progresses)_

## 5. Time per phase

| Phase    | Start      | Time |
| -------- | ---------- | ---- |
| Planning | 2026-12-17 |      |
