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

Quoted as typed (typos included), with what each one changed.

1. **Kick-off (with the PDF attached):**

   > "complete this test task perfectly design should be best and fully secured no customer or user should
   > able to use admin or another customer/user data … if something left in that document than do it from
   > your side .. first plan it i will read the plan that i will you the go ahead... First create public repo
   > for the work that pdf will not push oky create step by step task for your self than create branch
   > depend on task that you create"

   → Plan mode first, with no code until the plan was approved. Security became an explicit requirement,
   checked by tests (foreign order → 404, customer → admin API → 403) rather than a UI concern.
   `*.pdf` went into `.gitignore` before the first commit. The work was split into 12 tasks, each with
   its own branch and PR.

2. **Plan questions (answered in the AskUserQuestion dialog):** Docker Desktop for Postgres; I write 2–3 core
   pieces; PR per branch, merged after checks pass.
   → Fixed the git workflow and the order of work.
   → Because Docker wasn't installed yet, CI with a real Postgres service was **moved up to task 2**.
   That is how migrations, seed and integration tests were verified, and it caught a real bug (§3.3).
3. **"what are waiting for?"** / **"start working."**: I chose not to block the schedule on writing the two
   hand-written pieces myself (§4). Claude wrote them and I reviewed them in the PR.
4. **"make sure do not use your name as author when creating prs."** and **"if any previews pr have author
   claude than remove it you will not be the author of any pr."**
   → Claude had been adding a `Co-Authored-By: Claude` trailer to commits and a "Generated with Claude Code"
   footer to PR bodies by default. It removed the footer from PRs #1–#3 and rewrote `main` with
   `git filter-branch --msg-filter` to drop the trailers (tree verified identical, pushed with
   `--force-with-lease`). The preference was saved so later commits and PRs follow it.
5. **"readme.md?"** / **"did you complete all task ?"**: progress checks mid-build. Claude answered with
   the real task status (what was merged, what was still open) rather than "done".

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

### 3.5 Login rate limiter raced against its own `await` (task 3, found in task 11)

- **What happened:** `login()` checked the limiter, then awaited the user lookup and a cost-12 bcrypt
  compare (~250 ms), and only then recorded the failure. A burst of parallel requests all passed the
  check before any failure was counted, so "5 attempts per 15 min" did not hold for the first burst.
  The sequential test passed, because the bug only shows up under concurrency.
- **How it was caught:** the review pass (§6). A separate reviewer agent was given the code and a list of
  risk areas, but not my conclusions, so its read wasn't anchored on how I thought the code worked.
- **Fix:** the limiter's API became `tryAcquire` (check and reserve in one synchronous step, before the
  first `await`), plus `release` to refund successful logins. Without the refund, a shared office IP would
  lock itself out after 50 _successful_ logins. New integration test: 10 parallel guesses against a limit
  of 3 → exactly 3 reach bcrypt and 7 are rate-limited.
- **Lesson:** a check-then-act split across an `await` is a race even in single-threaded Node. It is the
  same bug class the order code already avoids with unique indexes and compare-and-set.

## 4. Changed by hand

What a human decided or changed, as opposed to what Claude generated:

- **The plan:** reviewed and approved before any code. The scope, the branch per task, and the security
  requirements came from my prompt.
- **Planned hand-written pieces:** the state-machine transition table
  (`src/server/domain/order-state-machine.ts`) and the worker's `FOR UPDATE SKIP LOCKED` claim
  (`src/server/repositories/worker.repo.ts`). Claude prepared the surrounding files and left these as TODOs.
  To keep to the time box I told it to go ahead ("what are waiting for?"), so **Claude wrote both**, and I
  reviewed them in PRs #4 and #6. The exhaustive 16-pair transition test and the 4-concurrent-worker test are
  what I relied on to accept them.
- **Git history:** I required that no commit or PR carry Claude attribution (§2, prompt 4). That led to the
  history rewrite on `main`.
- **Manual edits after review:** _(to be filled in by me after my own read-through. Only list real edits.)_

## 5. Time per phase

Times come from commit timestamps (each phase ends at its last commit or merge), Dec 17–18, 2026.

| #   | Phase                                                    | Window        | Time                        |
| --- | -------------------------------------------------------- | ------------- | --------------------------- |
| 0   | Planning (plan mode, questions, approval, repo creation) | … → 23:35     | _fill in_                   |
| 1   | Project setup (Next 16, strict TS, Docker, env, Vitest)  | 23:35 → 00:05 | 30 min                      |
| 2   | DB schema, migration, seed **+ CI**                      | 00:05 → 00:15 | 10 min                      |
| 3   | Auth (sessions, rate limit, proxy, CSP, error envelope)  | 00:15 → 00:24 | 9 min                       |
| 4   | Order domain (state machine, repo, idempotent service)   | 00:24 → 01:04 | 40 min ¹                    |
| 5   | Order API + integration tests                            | 01:04 → 01:08 | 4 min                       |
| 6   | Provider strategy + worker (+ CI fix, §3.3)              | 01:08 → 01:19 | 11 min                      |
| 7   | Customer UI (design system, list, create, detail)        | 01:19 → 01:31 | 12 min                      |
| 8   | Admin UI (filters, counts, pagination, retry)            | 01:31 → 01:42 | 11 min                      |
| 9   | Docs (README, ARCHITECTURE, this worklog)                | 01:42 → 01:50 | ~8 min                      |
| 10  | Review pass (security + code review, fixes)              | see §6        |                             |
|     | **Total, setup → docs**                                  | 23:35 → 01:50 | **≈ 2 h 15 min** + planning |

¹ Includes a pause waiting on the hand-written transition table decision and the attribution
history rewrite (§2, prompt 4).

## 6. Review pass

After the features were merged, the whole repo was reviewed by a separate Claude Code reviewer agent. Its
brief listed the risk areas and pointed it at CLAUDE.md:

- tenant isolation and admin access;
- session, CSRF and CSP;
- idempotency, compare-and-set and the worker lease;
- error leakage;
- architecture rules.

It was told to report only verified, concrete failure scenarios.

| Finding                                                         | Verdict                                           | Action                                         |
| --------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------- |
| Parallel login requests bypass the rate limiter                 | Confirmed by reading the code + a new test        | Fixed (§3.5)                                   |
| Logging in again leaves the previous session valid until expiry | Not exploitable (no pre-auth session), but untidy | Fixed: `login` revokes the session it replaces |

Areas the reviewer checked and found correct:

- customer queries are always scoped by `userId`, and a foreign order returns 404;
- every admin use case checks the role in the service;
- DTOs never expose the request hash, lease or password hash;
- there is no open redirect after login;
- the CSRF Origin check runs on every mutation;
- there are no direct `status` writes outside the state machine;
- the worker claim, lease and finalize steps are guarded;
- Prisma is imported only in repositories.
