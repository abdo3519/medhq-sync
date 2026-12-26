# MedHQ UI

A calm, local-first dashboard for the MedHQ planner — the Notion **Study Task Planner** stays the source of truth, Nextcloud **Tasks.org** stays the execution layer, and this UI is the comfortable place in between for your phone and laptop.

- **Zero dependencies** — one Node HTTP server (`server.js`), one optional stdio MCP server (`mcp-server.js`) + static `public/` files (vanilla JS, inline SVG icons, no CDN, no build step).
- **Secrets never reach the browser** — the Notion token, GitHub token and Nextcloud credentials live only in `~/.config/opencode/medhq-ui.json` (chmod 600) or server-side environment variables.
- **Binds to `127.0.0.1:8787` only** by default.
- **Light daylight ledger design** — flat white cards on a light canvas, cobalt for tasks/primary actions, teal for minutes; no gradients, glass, glows or decorative animation.

<p>
  <img src="docs/screenshot-mobile.png" width="260" alt="MedHQ UI on mobile — Week 5">
  <img src="docs/screenshot-progress.png" width="720" alt="MedHQ UI on desktop — Progress">
</p>

## Quick start

```bash
# 1. Create the config (see config.example.json for every field, or .env.example for the env-var alternative)
mkdir -p ~/.config/opencode
cat > ~/.config/opencode/medhq-ui.json <<'EOF'
{
  "notionToken": "ntn_…",
  "plannerDb": "429293f7-0187-817e-87fa-c165ce8b1038",
  "statsDb": "42b293f7-0187-8126-841e-d0d37dedf625",
  "week1Start": "2026-11-28",
  "targetTasks": 15,
  "targetMin": 600,
  "github": {
    "token": "gho_…",
    "repo": "abdo3519/medhq-sync",
    "workflow": "medhq-sync.yml",
    "ref": "main"
  },
  "nextcloud": {
    "baseUrl": "https://your.nextcloud.example",
    "loginUser": "you@example.com",
    "appPassword": "xxxxx-xxxxx-xxxxx-xxxxx-xxxxx",
    "davUser": "your-dav-user"
  }
}
EOF
chmod 600 ~/.config/opencode/medhq-ui.json

# 2. Run it (Node 18+)
cd medhq-ui
node server.js
# ➜ http://127.0.0.1:8787
```

`github.token` is optional — it enables the **Sync now** button and run status in the header. If omitted, the server falls back to the token saved by `gh auth login` in `~/.config/gh/hosts.yml`. `nextcloud` is optional too — it's only used as a fallback for the "last synced" status if the GitHub API isn't reachable.

Environment variables (`NOTION_TOKEN`, `NOTION_DB`, `STATS_DB`, `WEEK1_START`, `WEEK_TARGET_TASKS`, `WEEK_TARGET_MIN`, `GH_TOKEN`, `GH_REPO`, `NC_BASE`, `NC_USER`, `NC_PASS`, `NC_DAV_USER`, `HOST`, `PORT`, `MEDHQ_CONFIG`) override the file.

## What it does

### This week
- **Week header**: `Week N`, whether it is current/past/upcoming, date range, days left, tasks assigned, and two linear meters (tasks done / minutes logged against the weekly target).
- Saturday → Friday **day strip** (Africa/Cairo) — tap a day to filter, tap again to clear. Dots show done vs. pending tasks; each day has a task count label.
- Tasks grouped by **subject** with colour dots, per-subject progress and counts.
- **Carried over** group: unfinished tasks from earlier weeks, collapsed by default.
- One-tap **Done** toggle. Marking Done sets `Done on` to today; un-marking clears it. Tasks.org catches up on the next sync (≤ 5 minutes).
- **Log time** chip on every task: quick `+15m / +30m / +45m / +60m` chips or type the exact total. Minutes count toward the week only once the task is Done — same rule the sync engine uses for the Weekly Stats database.
- Filter **All / To do / Done**, search tasks (matches name or subject), and a desktop side rail with subject focus.
- **New task** action in the toolbar (and at the top of Progress): name, subject, due date, optional priority. Saved to Notion and triggers a sync dispatch so it appears in Tasks.org right away. No delete button on purpose — deleting a Notion row would make the engine re-adopt the Nextcloud task.

### Progress
- Three stat cards: tasks done this week, time logged this week, overall planner completion across all weeks.
- **Weekly trend** chart (tasks or minutes) with a dashed target line per week; tap a bar or a week card to jump straight to that week.
- **Week by week** cards ordered current → past (newest first) → upcoming (soonest first), with overall %, task and time bars, and **editable targets** (tasks + minutes). Targets save inline to the Weekly Stats database and the engine recalculates Progress % on its next run.
- Weeks are computed from `week1Start` exactly like `sync.js`; stats aggregate `Done on` per week.

### Sync chip
Header button (top right) showing the last GitHub Actions run. Click it to dispatch `.github/workflows/medhq-sync.yml` on demand and watch it go from queued → in progress → synced.

## MCP server

`mcp-server.js` exposes the same planner to MCP clients over stdio (JSON-RPC, zero dependencies). It reuses the validation and handlers exported by `server.js`, so the web UI and MCP tools enforce the same rules and read the same config file / environment variables.

| Tool | Kind | Purpose |
| --- | --- | --- |
| `get_overview` | read | Cairo date and current week, per-week totals, targets, progress and sync status. Optional `week` and `includeTasks`. |
| `list_tasks` | read | List or search tasks with filters: `id`, `week`, `status`, `subject`, `priority`, `search`, `dueFrom`, `dueTo`, `limit`. |
| `create_task` | write | Create a task in Notion (`name`, `subject`, optional `due`, `priority`). Week is derived from the due date. |
| `update_task` | write | Update one task (`name`, `status`, `time`, `subject`, `priority`, `due`). Setting Done stamps today's Cairo date. |
| `set_week_targets` | write | Set `targetTasks` and/or `targetMin` for a week (by `week` or `statId`). |
| `trigger_sync` | action | Dispatch the GitHub Actions sync workflow now. Requires the GitHub config. |

There is no delete tool. Writes go to Notion first; run `trigger_sync` to mirror them to Tasks.org immediately, or wait for the next scheduled sync (about 5 minutes).

Start it directly for a stdio client:

```bash
node medhq-ui/mcp-server.js
```

Generic MCP client config:

```json
{
  "mcpServers": {
    "medhq": {
      "command": "node",
      "args": ["/absolute/path/to/medhq-ui/mcp-server.js"]
    }
  }
}
```

OpenCode (`~/.config/opencode/opencode.json`):

```json
{
  "mcp": {
    "servers": {
      "medhq": {
        "type": "local",
        "command": ["node", "/absolute/path/to/medhq-ui/mcp-server.js"],
        "environment": { "HOME": "/home/you" },
        "disabled": false
      }
    }
  }
}
```

Put any needed env vars (for example `NOTION_TOKEN`, `NOTION_DB`, `STATS_DB`, `GH_TOKEN`, or `MEDHQ_CONFIG`) in the client's `environment` block if the server won't inherit them from `~/.config/opencode/medhq-ui.json`. The command/args paths must be absolute for GUI clients.

## API (server-side, same origin)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness + whether config is present (no secrets) |
| `GET` | `/api/overview` | Tasks, stats, today (Cairo), week math, sync status |
| `POST` | `/api/tasks` | Create task `{ name, subject, due?, priority? }` |
| `PATCH` | `/api/tasks/:id` | Update `name`, `status`, `time` (0–1440 int min), `subject`, `priority`, `due` |
| `PATCH` | `/api/stats/:id` | Update `targetTasks` (0–999) and/or `targetMin` (0–100000) |
| `POST` | `/api/sync` | `workflow_dispatch` the sync workflow |

Every write is validated server-side (field allow-lists, integer ranges, ISO dates, Notion status/select values) before touching the Notion API. The server only writes to Notion; the Actions engine mirrors changes to Nextcloud.

## Files

```
medhq-ui/
├── server.js              # zero-dependency HTTP server + Notion/GitHub client + validation
├── mcp-server.js          # optional zero-dependency stdio MCP server (reuses server.js)
├── package.json
├── config.example.json    # JSON shape for ~/.config/opencode/medhq-ui.json (placeholders)
├── .env.example           # equivalent environment variables (placeholders)
├── public/
│   ├── index.html         # app shell
│   ├── styles.css         # daylight ledger UI, mobile-first, responsive
│   ├── app.js             # state, rendering, interactions (no framework)
│   ├── manifest.webmanifest
│   └── icon.svg
├── .deslop/               # design taste, recipes and audit notes
└── docs/                  # screenshots (optional)
```

## Design notes

The UI follows the project notes in [`.deslop/`](.deslop/): a flat daylight ledger instead of a dark "AI dashboard". Light cool-grey canvas, white hairline-bordered cards, one solid accent per metric (cobalt `#1d4ed8` for tasks/actions, deep teal `#0f6b63` for minutes), muted subject colours, sentence-case labels, linear meters and plain status text. There are no gradients, glows, frosted glass, shimmer loops or decorative icon tiles. Animation is limited to real state changes (sheet open, sync spinner, metric bars).

## Security notes

- Never put real tokens in `.env.example`, the repo, or `public/`. The only credential store is `~/.config/opencode/medhq-ui.json` (600) or server-side env vars.
- The server refuses path traversal and serves a strict CSP (`connect-src 'self'`, no external scripts/fonts). `X-Frame-Options: DENY` prevents clickjacking against the local dashboard.
- Bind stays on loopback (`127.0.0.1`). If you ever expose it to your LAN, put it behind a reverse proxy with auth — the UI has no login of its own.
- Static files are sent with `Cache-Control: no-cache` so edits show up immediately.
- The MCP server is stdio-only: it opens no port and talks only to the configured Notion/GitHub APIs.
