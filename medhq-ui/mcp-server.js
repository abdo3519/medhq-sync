#!/usr/bin/env node
"use strict";

/*
 * MedHQ MCP server — stdio transport, zero dependencies.
 *
 * Exposes the MedHQ Notion planner and weekly stats as MCP tools. It reuses the
 * same validation and Notion handlers as the web dashboard (server.js), so the
 * two interfaces cannot drift apart. Credentials stay server-side.
 *
 * Usage:
 *   node mcp-server.js
 *
 * Config: same as server.js (MEDHQ_CONFIG or ~/.config/opencode/medhq-ui.json,
 * or environment variables).
 */

const readline = require("readline");
const medhq = require("./server.js");

const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05", "2024-10-07"];
const SERVER_INFO = { name: "medhq", version: medhq.VERSION };

const isoDate = (description) => ({
  type: "string",
  pattern: "^\\d{4}-\\d{2}-\\d{2}$",
  description,
});
const int = (description, min, max) => ({
  type: "integer",
  minimum: min,
  maximum: max,
  description,
});
const obj = (properties = {}, required = []) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

const TOOLS = [
  {
    name: "get_overview",
    description:
      "Get the MedHQ study overview: Cairo date and current week, per-week totals, weekly targets and progress, and sync status. Optionally include the selected week's tasks.",
    inputSchema: obj({
      week: int("Week number to summarise. Defaults to the current Cairo week."),
      includeTasks: { type: "boolean", description: "Include the selected week's task list (default false)" },
    }),
    annotations: { title: "MedHQ overview", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "list_tasks",
    description:
      "List or search MedHQ tasks from the Notion Study Task Planner. Filters combine with AND. Returns tasks sorted by due date, priority, then name.",
    inputSchema: obj({
      id: { type: "string", description: "Exact Notion page id of one task" },
      week: int("Week number the task is assigned to"),
      status: { type: "string", enum: medhq.STATUSES },
      subject: { type: "string", enum: medhq.SUBJECTS },
      priority: { type: "string", enum: medhq.PRIORITIES },
      search: { type: "string", description: "Case-insensitive text match on task name or subject" },
      dueFrom: isoDate("Only tasks due on or after this date (YYYY-MM-DD)"),
      dueTo: isoDate("Only tasks due on or before this date (YYYY-MM-DD)"),
      limit: int("Maximum tasks to return (default 50, max 500)"),
    }),
    annotations: { title: "List MedHQ tasks", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "create_task",
    description:
      "Create a task in the Notion Study Task Planner. Week is derived from the due date (Saturday-start weeks). Run trigger_sync afterwards to push it to Tasks.org immediately.",
    inputSchema: obj(
      {
        name: { type: "string", minLength: 1, maxLength: 200, description: "Task name" },
        subject: { type: "string", enum: medhq.SUBJECTS },
        due: isoDate("Due date (YYYY-MM-DD). Defaults to today in Africa/Cairo."),
        priority: { type: "string", enum: medhq.PRIORITIES },
      },
      ["name", "subject"]
    ),
    annotations: { title: "Create task", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: "update_task",
    description:
      "Update fields on one MedHQ task. Setting status to Done records today's Cairo date in Done on; any other status clears Done on. Minutes only count toward a week when the task is Done. There is no delete tool.",
    inputSchema: obj(
      {
        id: { type: "string", minLength: 32, maxLength: 36, description: "Notion page id of the task" },
        name: { type: "string", minLength: 1, maxLength: 200 },
        status: { type: "string", enum: medhq.STATUSES },
        time: int("Minutes spent, 0–1440", 0, 1440),
        subject: { type: "string", enum: medhq.SUBJECTS },
        priority: { type: ["string", "null"], enum: [...medhq.PRIORITIES, null], description: "Priority, or null to clear" },
        due: { ...isoDate("Due date (YYYY-MM-DD), or null to clear"), type: ["string", "null"] },
      },
      ["id"]
    ),
    annotations: { title: "Update task", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "set_week_targets",
    description:
      "Set the task and/or minutes target for a week in the Notion Weekly Stats database. Identify the week by week number or by stats page id.",
    inputSchema: obj({
      week: int("Week number to update"),
      statId: { type: "string", minLength: 32, maxLength: 36, description: "Weekly Stats page id" },
      targetTasks: int("Target tasks for the week, 0–999", 0, 999),
      targetMin: int("Target minutes for the week, 0–100000", 0, 100000),
    }),
    annotations: { title: "Set weekly targets", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "trigger_sync",
    description:
      "Dispatch the MedHQ GitHub Actions sync workflow now, mirroring Notion changes to Nextcloud/Tasks.org. Without this, the scheduled run picks changes up within about 5 minutes.",
    inputSchema: obj(),
    annotations: { title: "Trigger MedHQ sync", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
];

// ---------- validation helpers ----------
class ArgError extends Error {}
const bad = (msg) => { throw new ArgError(msg); };

function checkArgs(args) {
  if (args == null) return {};
  if (typeof args !== "object" || Array.isArray(args)) bad("Tool arguments must be a JSON object");
  return args;
}
function allowOnly(args, allowed) {
  const extra = Object.keys(args).filter((k) => !allowed.includes(k));
  if (extra.length) bad(`Unknown argument(s): ${extra.join(", ")}`);
}
function checkInt(value, name, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) bad(`${name} must be a whole number between ${min} and ${max}`);
}
function checkString(value, name, max = 200, { allowEmpty = false } = {}) {
  if (typeof value !== "string") bad(`${name} must be a string`);
  const s = value.trim();
  if (!allowEmpty && !s) bad(`${name} cannot be empty`);
  if (s.length > max) bad(`${name} is too long (max ${max} characters)`);
  return s;
}
function checkEnum(value, name, values) {
  if (typeof value !== "string" || !values.includes(value)) bad(`${name} must be one of: ${values.join(", ")}`);
  return value;
}
function checkIso(value, name) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) bad(`${name} must be YYYY-MM-DD`);
  const d = new Date(`${value}T00:00:00Z`);
  if (isNaN(d) || d.toISOString().slice(0, 10) !== value) bad(`${name} is not a valid calendar date`);
  return value;
}
function requireConfigured({ stats = false } = {}) {
  if (!medhq.cfg.notionToken || !medhq.cfg.plannerDb || (stats && !medhq.cfg.statsDb)) {
    throw new medhq.HttpError(503, "MedHQ is not configured: set NOTION_TOKEN, NOTION_DB and STATS_DB (or use ~/.config/opencode/medhq-ui.json).");
  }
}

// ---------- domain helpers (mirror public/app.js week math) ----------
const byDueThenPriority = (a, b) => {
  if (a.due !== b.due) {
    if (!a.due) return 1;
    if (!b.due) return -1;
    return a.due < b.due ? -1 : 1;
  }
  const rank = { High: 0, Medium: 1, Low: 2 };
  const d = (rank[a.priority] ?? 3) - (rank[b.priority] ?? 3);
  if (d) return d;
  return a.name.localeCompare(b.name);
};

function weekOfTask(task, week1Start, currentWeek) {
  if (typeof task.week === "number" && task.week > 0) return task.week;
  if (task.due) return medhq.weekIndex(task.due, week1Start) || currentWeek;
  return currentWeek;
}

function summarizeWeek(n, data) {
  const start = medhq.addDays(data.week1Start, (n - 1) * 7);
  const end = medhq.addDays(start, 6);
  const stat = data.stats.find((s) => s.week === n) || null;
  const targetTasks = stat?.targetTasks ?? data.defaults.targetTasks;
  const targetMin = stat?.targetMin ?? data.defaults.targetMin;
  const assigned = data.tasks.filter((t) => weekOfTask(t, data.week1Start, data.currentWeek) === n);
  const completed = data.tasks.filter((t) => t.status === "Done" && t.doneOn && medhq.weekIndex(t.doneOn, data.week1Start) === n);
  const minutesLogged = completed.reduce((sum, t) => sum + (Number(t.time) || 0), 0);
  const pct = (v, target) => (target > 0 ? Math.round((100 * v) / target) : 0);
  return {
    week: n,
    start,
    end,
    statId: stat?.id || null,
    tasksAssigned: assigned.length,
    tasksCompleted: completed.length,
    tasksRemaining: assigned.filter((t) => t.status !== "Done").length,
    minutesLogged,
    targetTasks,
    targetMin,
    tasksPercent: pct(completed.length, targetTasks),
    minutesPercent: pct(minutesLogged, targetMin),
  };
}

// ---------- tool handlers ----------
async function getOverview(args) {
  allowOnly(args, ["week", "includeTasks"]);
  if (args.week !== undefined) checkInt(args.week, "week", 1, 999);
  if (args.includeTasks !== undefined && typeof args.includeTasks !== "boolean") bad("includeTasks must be a boolean");
  requireConfigured();
  const data = await medhq.buildOverview();
  const n = args.week ?? data.currentWeek;
  let maxWeek = Math.max(data.currentWeek, n);
  for (const t of data.tasks) maxWeek = Math.max(maxWeek, weekOfTask(t, data.week1Start, data.currentWeek));
  for (const s of data.stats) maxWeek = Math.max(maxWeek, s.week);
  const weeks = [];
  for (let i = 1; i <= maxWeek; i++) weeks.push(summarizeWeek(i, data));
  const out = {
    today: data.today,
    currentWeek: data.currentWeek,
    week1Start: data.week1Start,
    defaults: data.defaults,
    week: weeks.find((w) => w.week === n) || summarizeWeek(n, data),
    weeks,
    sync: data.sync,
  };
  if (args.includeTasks) {
    out.tasks = data.tasks
      .filter((t) => weekOfTask(t, data.week1Start, data.currentWeek) === n)
      .sort(byDueThenPriority);
  }
  return out;
}

async function listTasks(args) {
  allowOnly(args, ["id", "week", "status", "subject", "priority", "search", "dueFrom", "dueTo", "limit"]);
  if (args.id !== undefined) checkString(args.id, "id", 64);
  if (args.week !== undefined) checkInt(args.week, "week", 1, 999);
  if (args.status !== undefined) checkEnum(args.status, "status", medhq.STATUSES);
  if (args.subject !== undefined) checkEnum(args.subject, "subject", medhq.SUBJECTS);
  if (args.priority !== undefined) checkEnum(args.priority, "priority", medhq.PRIORITIES);
  const search = args.search !== undefined ? checkString(args.search, "search", 200, { allowEmpty: true }).toLowerCase() : "";
  if (args.dueFrom !== undefined) checkIso(args.dueFrom, "dueFrom");
  if (args.dueTo !== undefined) checkIso(args.dueTo, "dueTo");
  let limit = 50;
  if (args.limit !== undefined) {
    checkInt(args.limit, "limit", 1, 500);
    limit = args.limit;
  }
  requireConfigured();
  const today = medhq.cairoToday();
  const currentWeek = medhq.weekIndex(today, medhq.cfg.week1Start) || 1;
  const rows = (await medhq.readAll(medhq.cfg.plannerDb)).map(medhq.mapTask);
  const filtered = rows.filter((t) => {
    if (args.id !== undefined && t.id !== args.id) return false;
    if (args.week !== undefined && weekOfTask(t, medhq.cfg.week1Start, currentWeek) !== args.week) return false;
    if (args.status !== undefined && t.status !== args.status) return false;
    if (args.subject !== undefined && t.subject !== args.subject) return false;
    if (args.priority !== undefined && t.priority !== args.priority) return false;
    if (args.dueFrom !== undefined && (!t.due || t.due < args.dueFrom)) return false;
    if (args.dueTo !== undefined && (!t.due || t.due > args.dueTo)) return false;
    if (search && !(`${t.name} ${t.subject || ""}`.toLowerCase().includes(search))) return false;
    return true;
  }).sort(byDueThenPriority);
  return { total: filtered.length, returned: Math.min(filtered.length, limit), tasks: filtered.slice(0, limit) };
}

async function createTask(args) {
  allowOnly(args, ["name", "subject", "due", "priority"]);
  const payload = {
    name: checkString(args.name, "name", 200),
    subject: checkEnum(args.subject, "subject", medhq.SUBJECTS),
  };
  if (args.due !== undefined) payload.due = checkIso(args.due, "due");
  if (args.priority !== undefined) payload.priority = checkEnum(args.priority, "priority", medhq.PRIORITIES);
  requireConfigured();
  const task = await medhq.createTask(payload);
  return { ok: true, task, syncHint: "Run trigger_sync to push this task to Tasks.org now; otherwise the next scheduled sync picks it up." };
}

async function updateTask(args) {
  allowOnly(args, ["id", "name", "status", "time", "subject", "priority", "due"]);
  const id = checkString(args.id, "id", 36);
  const payload = {};
  if (args.name !== undefined) payload.name = checkString(args.name, "name", 200);
  if (args.status !== undefined) payload.status = checkEnum(args.status, "status", medhq.STATUSES);
  if (args.time !== undefined) {
    checkInt(args.time, "time", 0, 1440);
    payload.time = args.time;
  }
  if (args.subject !== undefined) payload.subject = checkEnum(args.subject, "subject", medhq.SUBJECTS);
  if (args.priority !== undefined) {
    if (args.priority !== null) checkEnum(args.priority, "priority", medhq.PRIORITIES);
    payload.priority = args.priority;
  }
  if (args.due !== undefined) {
    if (args.due !== null) checkIso(args.due, "due");
    payload.due = args.due;
  }
  if (!Object.keys(payload).length) bad("Provide at least one field to update besides id");
  requireConfigured();
  const task = await medhq.updateTask(id, payload);
  return { ok: true, task };
}

async function setWeekTargets(args) {
  allowOnly(args, ["week", "statId", "targetTasks", "targetMin"]);
  if (args.week === undefined && args.statId === undefined) bad("Provide week or statId");
  if (args.week !== undefined) checkInt(args.week, "week", 1, 999);
  if (args.statId !== undefined) checkString(args.statId, "statId", 36);
  const patch = {};
  if (args.targetTasks !== undefined) {
    checkInt(args.targetTasks, "targetTasks", 0, 999);
    patch.targetTasks = args.targetTasks;
  }
  if (args.targetMin !== undefined) {
    checkInt(args.targetMin, "targetMin", 0, 100000);
    patch.targetMin = args.targetMin;
  }
  if (!Object.keys(patch).length) bad("Provide targetTasks and/or targetMin");
  requireConfigured({ stats: true });

  let statId = args.statId;
  if (!statId) {
    const stats = (await medhq.readAll(medhq.cfg.statsDb)).map(medhq.mapStat);
    const match = stats.find((s) => s.week === args.week);
    if (!match) throw new medhq.HttpError(404, `No Weekly Stats row exists for Week ${args.week}`);
    statId = match.id;
  }
  const stat = await medhq.updateStat(statId, patch);
  return { ok: true, stat };
}

async function triggerSync() {
  const result = await medhq.triggerSync();
  return { ...result, message: "Sync workflow dispatched. It usually finishes within a minute." };
}

const HANDLERS = {
  get_overview: getOverview,
  list_tasks: listTasks,
  create_task: createTask,
  update_task: updateTask,
  set_week_targets: setWeekTargets,
  trigger_sync: triggerSync,
};

async function callTool(name, rawArgs) {
  const handler = HANDLERS[name];
  if (!handler) return null;
  try {
    const data = await handler(checkArgs(rawArgs));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  } catch (e) {
    const expected = e instanceof ArgError || e instanceof medhq.HttpError;
    const message = expected ? e.message : `MedHQ tool failed: ${e.message}`;
    if (!expected) console.error("[medhq-mcp] unexpected error:", e);
    return { content: [{ type: "text", text: message }], isError: true };
  }
}

// ---------- JSON-RPC dispatch ----------
function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}
function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

async function handleMessage(msg) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    if (msg && msg.id !== undefined) return rpcError(msg.id, -32600, "Invalid Request");
    return null;
  }
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;
  if (isNotification) return null; // notifications/initialized, notifications/cancelled, etc.

  switch (method) {
    case "initialize": {
      const requested = params && typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          "MedHQ tools read and update the Notion Study Task Planner and Weekly Stats databases. Changes reach Nextcloud/Tasks.org on the next sync (about 5 minutes) or immediately via trigger_sync. Destructive deletion is not exposed.",
      });
    }
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: TOOLS });
    case "tools/call": {
      const name = params && params.name;
      if (typeof name !== "string" || !name) return rpcError(id, -32602, "Missing tool name");
      if (!HANDLERS[name]) return rpcError(id, -32602, `Unknown tool: ${name}`);
      const result = await callTool(name, params.arguments);
      return rpcResult(id, result);
    }
    default:
      return rpcError(id, -32601, `Method not found: ${method}`);
  }
}

function start() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let chain = Promise.resolve();
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    chain = chain.then(async () => {
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        process.stdout.write(JSON.stringify(rpcError(null, -32700, "Parse error")) + "\n");
        return;
      }
      try {
        if (Array.isArray(msg)) {
          const results = [];
          for (const item of msg) {
            const r = await handleMessage(item);
            if (r) results.push(r);
          }
          if (results.length) process.stdout.write(JSON.stringify(results) + "\n");
        } else {
          const r = await handleMessage(msg);
          if (r) process.stdout.write(JSON.stringify(r) + "\n");
        }
      } catch (e) {
        console.error("[medhq-mcp] fatal handler error:", e);
        if (msg && msg.id !== undefined && msg.id !== null) {
          process.stdout.write(JSON.stringify(rpcError(msg.id, -32603, "Internal error")) + "\n");
        }
      }
    });
  });
  rl.on("close", () => {
    chain.finally(() => process.exit(0));
  });
}

if (require.main === module) {
  start();
}

module.exports = { TOOLS, HANDLERS, handleMessage, PROTOCOL_VERSIONS };
