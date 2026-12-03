# medhq-sync

Two-way sync between a **Notion task database** and **Nextcloud Tasks** (CalDAV / VTODO) — built for studying with [Tasks.org](https://tasks.org) + DAVx⁵ on Android, works for any Notion ⇄ Nextcloud task setup.

## What it does

- ✅ **Two-way completion sync** — check a task off in Nextcloud/Tasks.org → Notion flips to Done; mark Done in Notion → it checks off in Tasks.org
- ➕ **Adoption both ways** — new tasks on either side appear on the other (title, due date, subject/list)
- 📅 **Weekly cycle** — weeks run Sat→Fri; on Saturday 00:00 the engine spawns the new week's task set automatically and stamps every task with its week number
- 📊 **Weekly stats** — tasks done + minutes logged per week, with editable targets and a Progress % meter
- ⏱ **Time tracking** — a `Time (min)` field per task, rolled up into weekly totals

Runs every 5 minutes on GitHub Actions (free for public repos), fully headless — no phone, server, or app required.

## Stack

- `sync.js` — the engine (Node 18+, zero dependencies)
- `.github/workflows/medhq-sync.yml` — the scheduler
- Runtime state — `state.json` in your Nextcloud WebDAV (survives restarts, no git noise)

## Setup

Secrets, required databases, and rebuild instructions: **[SETUP.md](SETUP.md)**

Credentials live only in encrypted GitHub Actions secrets — nothing personal is stored in this repo.

## Design notes

- Completion conflicts resolve in favor of **Nextcloud** (the daily driver); everything converges — no ping-pong
- Matching is by hidden CalDAV UID (stored on the Notion page), with title fallback
- Deletions and renames after creation are intentionally not synced (see SETUP.md)
