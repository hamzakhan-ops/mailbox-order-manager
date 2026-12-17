# AI Worklog

How this project was built with Claude Code: planning, key prompts, where Claude was wrong,
what was changed by hand, and time per phase.

## 1. Planning approach

1. Gave Claude Code the task PDF and asked for a plan **before any code** (plan mode, read-only).
2. Claude inspected the machine first (Node 24, git, gh available; **no Docker, no Postgres**) and
   asked three blocking questions instead of assuming:
   - how to get Postgres → *install Docker Desktop* so the reviewer's `docker compose` path is tested;
   - whether I write core pieces by hand → *yes*, the state-machine transition table and the worker claim query;
   - git flow → *one branch + PR per task, merged after checks*.
3. The approved plan splits the work into 12 tasks, each with its own branch and PR, ordered by the
   brief's priority list (order creation + state machine → provider + worker → admin → customer views → tests).
4. Security was made an explicit, testable requirement up front (scoped queries, 404 for foreign orders,
   hashed session tokens, Origin check, rate-limited login) rather than something bolted on later.

## 2. Key prompts

_(filled in as the work progresses)_

## 3. Where Claude Code was wrong and how it was fixed

_(filled in as the work progresses; only real incidents from this session)_

## 4. Changed by hand

_(filled in as the work progresses)_

## 5. Time per phase

| Phase | Start | Time |
|-------|-------|------|
| Planning | 2026-12-17 | |
