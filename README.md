# medhq-sync

Two-way sync between a **Notion task database** and **Nextcloud Tasks** (CalDAV / VTODO) — built for studying with [Tasks.org](https://tasks.org) + DAVx⁵ on Android, works for any Notion ⇄ Nextcloud task setup.

## What it does

- ✅ **Two-way completion sync** — check a task off in Nextcloud/Tasks.org → Notion flips to Done; mark Done in Notion → it checks off in Tasks.org
- ➕ **Adoption both ways** — new tasks on either side appear on the other (title, due date, subject/list)
- 📅 **Weekly cycle** — weeks run Sat→Fri; on Saturday 00:00 the engine spawns the new week's task set automatically and stamps every task with its week number
- 📊 **Weekly stats** — tasks done + minutes logged per week, with editable targets and a Progress % meter
- ⏱ **Time tracking** — a `Time (min)` field per task, rolled up into weekly totals
- 💻 **Web dashboard** — a zero-dependency local UI ([`medhq-ui/`](medhq-ui/README.md)) for your phone and laptop in a flat daylight-ledger style: week view, day strip, subject groups, one-tap done, time chips, progress chart and inline-editable targets
- 🧰 **MCP server** — optional zero-dependency stdio server ([`medhq-ui/mcp-server.js`](medhq-ui/mcp-server.js)) with tools to read the overview, list/create/update tasks, set weekly targets and trigger a sync

Runs every 5 minutes on GitHub Actions (free for public repos), fully headless — no phone, server, or app required.

## Stack

- `sync.js` — the engine (Node 18+, zero dependencies)
- `.github/workflows/medhq-sync.yml` — the scheduler
- `medhq-ui/` — optional local web dashboard + stdio MCP server (Node 18+, zero dependencies)
- Runtime state — `state.json` in your Nextcloud WebDAV (survives restarts, no git noise)

## Web dashboard

<p>
  <img src="medhq-ui/docs/screenshot-mobile.png" width="240" alt="MedHQ UI on mobile — Week 5">
  <img src="medhq-ui/docs/screenshot-progress.png" width="620" alt="MedHQ UI on desktop — Progress">
</p>

```bash
cd medhq-ui
node server.js   # ➜ http://127.0.0.1:8787

# Optional: expose the same planner to an MCP client over stdio
node mcp-server.js
```

Configure it once in `~/.config/opencode/medhq-ui.json` (chmod 600) — credentials stay server-side and never enter this repo. The MCP server reads the same config and exposes `get_overview`, `list_tasks`, `create_task`, `update_task`, `set_week_targets` and `trigger_sync` (no delete tool). Full guide, MCP client config and screenshots: **[medhq-ui/README.md](medhq-ui/README.md)**.

## Setup

Secrets, required databases, and rebuild instructions: **[SETUP.md](SETUP.md)**

Credentials live only in encrypted GitHub Actions secrets — nothing personal is stored in this repo.

## Design notes

- Completion conflicts resolve in favor of **Nextcloud** (the daily driver); everything converges — no ping-pong
- Matching is by hidden CalDAV UID (stored on the Notion page), with title fallback
- Deletions and renames after creation are intentionally not synced (see SETUP.md)
