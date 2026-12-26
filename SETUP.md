# SETUP — rebuild the MedHQ system from scratch

The repo contains the complete sync engine. This document contains everything else you need to run it against **your own** Notion + Nextcloud: required secrets, required structure, and how the pieces behave.

## Architecture

```
GitHub Actions (cron */5) ──► sync.js ──┬──► Nextcloud Tasks (CalDAV VTODOs, 5 lists)
                                        └──► Notion database (Study Task Planner)
                        state.json ◄────┘  (runtime memory, stored in Nextcloud WebDAV)
```

- **Nextcloud** = the task queue (what Tasks.org shows on your phone via DAVx⁵)
- **Notion** = the planner + progress archive (weeks, stats, time)
- **state.json** = the sync's memory: last-seen completion states, week counters, spawned weeks

## Required GitHub secrets

| Secret | Example / how to get it |
|---|---|
| `NOTION_TOKEN` | notion.so/profile/integrations → Internal integration → copy (`ntn_...`). Must be **connected** to the page that owns the databases |
| `NC_USER` | Your Nextcloud **login** (email works even if the DAV path uses a different username) |
| `NC_PASS` | Nextcloud → Settings → Security → **app password** |
| `NC_BASE` | `https://your.nextcloud.host` (no trailing slash) |
| `NC_DAV_USER` | The username in your DAV path — PROPFIND `/remote.php/dav/` and read `current-user-principal` |
| `NOTION_DB` | Study Task Planner database ID (from its URL) |
| `STATS_DB` | Weekly Stats database ID (from its URL) |

Optional: `WEEK_TARGET_TASKS` (default 15), `WEEK_TARGET_MIN` (default 600).

## Required Nextcloud structure

Five task lists (CalDAV calendars allowing VTODO), slugs configurable in `sync.js` → `LISTS`:

```
Pediatrics · Ophthalmology · Other Medical Subjects · Hospital Duties · Personal
```

Create via MKCALENDAR (or the Nextcloud UI). A `MedHQ/` folder in your Files is auto-created for `state.json` on first run.

## Required Notion structure

**Study Task Planner** database (one row per task):

```sql
CREATE TABLE (
  "Task name" TITLE,
  "Subject" SELECT('Pediatrics':yellow, 'Ophthalmology':blue, 'Other Medical Subjects':purple, 'Hospital Duties':orange, 'Personal':pink),
  "Status" STATUS('Not started':gray:to_do, 'In progress':blue:in_progress, 'Done':green:complete, 'Archived':gray:complete),
  "Priority" SELECT('High':red, 'Medium':yellow, 'Low':green),
  "Due" DATE,
  "CalDAV UID" RICH_TEXT,
  "Assignee" PEOPLE,
  "Done on" DATE,
  "Time (min)" NUMBER,
  "Week" NUMBER
)
```

**Weekly Stats** database (one row per week, engine-managed):

```sql
CREATE TABLE (
  "Week" TITLE,
  "Period" RICH_TEXT,
  "Tasks done" NUMBER,
  "Time (min)" NUMBER,
  "Target tasks" NUMBER,
  "Target min" NUMBER,
  "Progress %" NUMBER
)
```

> The engine creates/updates rows but never creates databases — recreate them with the DDL above (Notion MCP `create-database`, or by hand), then put their IDs in secrets.

## What the engine does on every run

1. **Reset check** — if the Cairo-calendar week advanced (weeks run **Sat → Fri**), spawns the new week's task set into Nextcloud from `WEEK_TEMPLATE` in `sync.js` (dedup-safe: existing tasks are skipped)
2. **Read both sides** — all VTODOs from the 5 lists, all planner rows
3. **Adopt** — new Nextcloud tasks become planner rows (Subject = list, Week = due's week); new planner rows with a Subject become Nextcloud tasks (due date included)
4. **Sync completions** — checked-off flows **both directions**, with change detection (Nextcloud wins if both sides changed between runs); every completion gets a `Done on` stamp
5. **Backfill** — any row missing `Week` or `Done on` gets stamped
6. **Stats** — aggregates Done rows per week (count + time) and upserts the Weekly Stats rows with **Progress %** against targets (targets are user-editable per row; engine never overwrites them once set)

## Failure modes

| Symptom | Cause | Fix |
|---|---|---|
| `Missing secrets (...)` in log | Secret not set / renamed | Set it in repo Settings → Secrets |
| `Notion 401 API token is invalid` | Token wrong or integration not connected to the page | Re-check token + page Connections |
| `NC read fail: <list> HTTP 401` | Nextcloud credentials — use the **login email**, not the DAV username | Reset `NC_USER` |
| Notion `400 Invalid request URL` | Wrong database ID in `NOTION_DB`/`STATS_DB` | Copy the ID from the database URL |
| Tasks duplicated on reset | Manual tasks dated outside the Sat–Fri week grid | Align manual task dates to the week grid; delete strays on both sides |

## Local dashboard UI (optional)

`medhq-ui/` is a zero-dependency Node dashboard that talks to Notion server-side and can trigger the sync workflow on demand, with no extra GitHub secrets required.

Create `~/.config/opencode/medhq-ui.json` (chmod 600) from `medhq-ui/config.example.json`, or export the variables listed in `medhq-ui/.env.example` (the server does not auto-load `.env` files). Then:

```bash
cd medhq-ui && node server.js   # ➜ http://127.0.0.1:8787
```

- Config file: `~/.config/opencode/medhq-ui.json` (chmod 600) with `notionToken`, `plannerDb`, `statsDb`, `week1Start`, optional `github { token, repo, workflow, ref }` and optional `nextcloud` fallback. Env vars (`NOTION_TOKEN`, `NOTION_DB`, `STATS_DB`, `GH_TOKEN`, `GH_REPO`, …) override it.
- Binds to `127.0.0.1:8787` only; the browser never receives a token.
- The UI writes to Notion only (tasks: name/status/time/subject/priority/due; stats: targets). The Actions engine mirrors those changes to Nextcloud within ~5 minutes, and the header **Sync now** button can dispatch a run immediately.
- Optional MCP server: `node medhq-ui/mcp-server.js` speaks MCP over stdio, reuses the dashboard's handlers/validation and exposes `get_overview`, `list_tasks`, `create_task`, `update_task`, `set_week_targets` and `trigger_sync` (no delete tool). Generic client config:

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

  For OpenCode, register it under `mcp.servers` in `~/.config/opencode/opencode.json` (see [`medhq-ui/README.md`](medhq-ui/README.md#mcp-server)).
- Details, API and security notes: [`medhq-ui/README.md`](medhq-ui/README.md).

## Manual run

Actions tab → **medhq-sync** → **Run workflow**. Or `gh workflow run medhq-sync.yml`.
