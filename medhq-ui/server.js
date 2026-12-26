#!/usr/bin/env node
"use strict";

/*
 * MedHQ UI — local dashboard for the MedHQ Notion ⇄ Nextcloud Tasks system.
 *
 * Zero dependencies. The browser never sees a token: this server talks to
 * Notion (read/write), reads the sync state from Nextcloud, and can trigger
 * the GitHub Actions sync workflow.
 *
 * Config resolution (first hit wins):
 *   1. Environment variables
 *   2. JSON config file: $MEDHQ_CONFIG or ~/.config/opencode/medhq-ui.json
 *      { notionToken, plannerDb, statsDb, week1Start, targetTasks, targetMin,
 *        port, host, github: { token, repo, workflow, ref },
 *        nextcloud: { baseUrl, loginUser, appPassword, davUser } }
 *   3. GitHub CLI token at ~/.config/gh/hosts.yml (for the Sync button)
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");

const VERSION = "1.0.0";
const PUBLIC_DIR = path.join(__dirname, "public");
const SUBJECTS = ["Pediatrics", "Ophthalmology", "Other Medical Subjects", "Hospital Duties", "Personal"];
const PRIORITIES = ["High", "Medium", "Low"];
const STATUSES = ["Not started", "In progress", "Done"];

// ---------- config ----------
function readGhCliToken() {
  try {
    const y = fs.readFileSync(path.join(os.homedir(), ".config", "gh", "hosts.yml"), "utf8");
    const m = y.match(/oauth_token:\s*(\S+)/);
    return m ? m[1] : "";
  } catch { return ""; }
}

function loadConfig() {
  const file = process.env.MEDHQ_CONFIG || path.join(os.homedir(), ".config", "opencode", "medhq-ui.json");
  let cfg = {};
  let source = "environment";
  try {
    if (fs.existsSync(file)) {
      cfg = JSON.parse(fs.readFileSync(file, "utf8")) || {};
      source = file;
    }
  } catch (e) {
    console.warn(`[config] could not read ${file}: ${e.message}`);
  }
  const gh = cfg.github || {};
  return {
    source,
    host: process.env.HOST || cfg.host || "127.0.0.1",
    port: Number(process.env.PORT || cfg.port || 8787),
    notionToken: process.env.NOTION_TOKEN || cfg.notionToken || "",
    plannerDb: process.env.NOTION_DB || cfg.plannerDb || "",
    statsDb: process.env.STATS_DB || cfg.statsDb || "",
    week1Start: process.env.WEEK1_START || cfg.week1Start || "2026-11-28",
    targetTasks: Number(process.env.WEEK_TARGET_TASKS || cfg.targetTasks || 15),
    targetMin: Number(process.env.WEEK_TARGET_MIN || cfg.targetMin || 600),
    github: {
      token: process.env.GH_TOKEN || gh.token || readGhCliToken(),
      repo: process.env.GH_REPO || gh.repo || "",
      workflow: gh.workflow || "medhq-sync.yml",
      ref: gh.ref || "main",
    },
    nextcloud: cfg.nextcloud || null,
  };
}

const cfg = loadConfig();

// ---------- week math (mirrors sync.js) ----------
const TZ = "Africa/Cairo";
function cairoToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function cairoHour() {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hour12: false }).format(new Date())) % 24;
}
function addDays(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10);
}
function weekIndex(iso, week1Start) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const [ey, em, ed] = week1Start.split("-").map(Number);
  const diff = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(ey, em - 1, ed)) / 86400000);
  return diff < 0 ? 1 : Math.floor(diff / 7) + 1;
}

// ---------- errors ----------
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------- notion ----------
async function notion(method, endpoint, body) {
  let res;
  try {
    res = await fetch(`https://api.notion.com/v1/${endpoint}`, {
      method,
      headers: {
        "Authorization": `Bearer ${cfg.notionToken}`,
        "Notion-Version": "2022-06-28",
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    throw new HttpError(502, `Could not reach Notion (${e.name === "TimeoutError" ? "timeout" : e.message})`);
  }
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  if (!res.ok) {
    const msg = (json && json.message) || text.slice(0, 160) || `HTTP ${res.status}`;
    if (res.status === 401) throw new HttpError(502, "Notion rejected the integration token (401). Check NOTION_TOKEN.");
    if (res.status === 404) throw new HttpError(502, `Notion database or page not found (404). ${msg}`);
    throw new HttpError(502, `Notion ${res.status}: ${msg}`);
  }
  return json;
}

async function readAll(dbId) {
  const rows = [];
  let cursor;
  for (let i = 0; i < 20; i++) {
    const body = { page_size: 100 };
    if (cursor) body.start_cursor = cursor;
    const data = await notion("POST", `databases/${dbId}/query`, body);
    for (const page of data.results || []) {
      if (page.archived || page.in_trash) continue;
      rows.push(page);
    }
    if (!data.has_more || !data.next_cursor) break;
    cursor = data.next_cursor;
  }
  return rows;
}

const richText = (rt) => Array.isArray(rt) ? rt.map(t => t.plain_text || "").join("") : "";

function mapTask(page) {
  const p = page.properties || {};
  return {
    id: page.id,
    name: richText(p["Task name"]?.title),
    status: p.Status?.status?.name || "Not started",
    subject: p.Subject?.select?.name || null,
    priority: p.Priority?.select?.name || null,
    due: p.Due?.date?.start || null,
    doneOn: p["Done on"]?.date?.start || null,
    time: p["Time (min)"]?.number || 0,
    week: p["Week"]?.number ?? null,
    uid: richText(p["CalDAV UID"]?.rich_text) || null,
  };
}

function mapStat(page) {
  const p = page.properties || {};
  const m = richText(p.Week?.title).match(/\d+/);
  return {
    id: page.id,
    week: m ? Number(m[0]) : null,
    period: richText(p.Period?.rich_text),
    tasksDone: p["Tasks done"]?.number ?? null,
    timeMin: p["Time (min)"]?.number ?? null,
    targetTasks: p["Target tasks"]?.number ?? null,
    targetMin: p["Target min"]?.number ?? null,
  };
}

// ---------- sync status ----------
function ghHeaders(token) {
  return {
    "Authorization": `Bearer ${token}`,
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "medhq-ui",
  };
}

async function fetchSyncStatus() {
  const out = { configured: false, canTrigger: false, status: null, conclusion: null, lastRun: null, url: null, source: null, error: null };
  const { token, repo, workflow } = cfg.github;
  if (token && repo) {
    out.canTrigger = true;
    try {
      const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}/runs?per_page=1`, {
        headers: ghHeaders(token), signal: AbortSignal.timeout(8000),
      });
      if (r.ok) {
        const j = await r.json();
        const run = (j.workflow_runs || [])[0];
        if (run) {
          out.configured = true;
          out.source = "github";
          out.status = run.status;
          out.conclusion = run.conclusion;
          out.lastRun = run.updated_at || run.created_at || null;
          out.url = run.html_url || null;
        }
      } else if (r.status === 401 || r.status === 403) {
        out.error = `GitHub API auth failed (${r.status})`;
        out.canTrigger = r.status !== 401;
      }
    } catch { /* status is best-effort */ }
  }
  // Fallback: last run timestamp saved by the sync engine in Nextcloud
  const nc = cfg.nextcloud;
  if (!out.lastRun && nc && nc.baseUrl && nc.loginUser && nc.appPassword) {
    try {
      const auth = "Basic " + Buffer.from(`${nc.loginUser}:${nc.appPassword}`).toString("base64");
      const r = await fetch(`${nc.baseUrl}/remote.php/dav/files/${nc.davUser || ""}/MedHQ/state.json`, {
        headers: { Authorization: auth }, signal: AbortSignal.timeout(8000),
      });
      if (r.ok) {
        const s = await r.json();
        if (s.lastRun) {
          out.configured = true;
          out.source = "nextcloud";
          out.lastRun = s.lastRun;
          out.status = "completed";
          out.conclusion = s.lastError ? "failure" : "success";
        }
      }
    } catch { /* best-effort */ }
  }
  return out;
}

// ---------- api handlers ----------
async function buildOverview() {
  if (!cfg.notionToken || !cfg.plannerDb || !cfg.statsDb) {
    throw new HttpError(503, "Not configured: set NOTION_TOKEN, NOTION_DB and STATS_DB (or use ~/.config/opencode/medhq-ui.json).");
  }
  const today = cairoToday();
  const currentWeek = weekIndex(today, cfg.week1Start) || 1;
  const [tasksRaw, statsRaw, sync] = await Promise.all([
    readAll(cfg.plannerDb),
    readAll(cfg.statsDb).catch(() => []),
    fetchSyncStatus().catch(() => null),
  ]);
  return {
    version: VERSION,
    now: new Date().toISOString(),
    today,
    cairoHour: cairoHour(),
    currentWeek,
    week1Start: cfg.week1Start,
    defaults: { targetTasks: cfg.targetTasks, targetMin: cfg.targetMin },
    tasks: tasksRaw.map(mapTask),
    stats: statsRaw.map(mapStat).filter(s => s.week),
    sync,
  };
}

function isIsoDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}
function intInRange(v, min, max) {
  return typeof v === "number" && Number.isFinite(v) && Number.isInteger(v) && v >= min && v <= max;
}
function requireObj(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Body must be a JSON object");
  return body;
}

async function createTask(body) {
  requireObj(body);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) throw new HttpError(400, "Task name is required");
  if (name.length > 200) throw new HttpError(400, "Task name is too long (max 200 characters)");
  const subject = body.subject;
  if (!SUBJECTS.includes(subject)) throw new HttpError(400, `Subject must be one of: ${SUBJECTS.join(", ")}`);
  const due = body.due == null || body.due === "" ? cairoToday() : body.due;
  if (!isIsoDate(due)) throw new HttpError(400, "Due date must be YYYY-MM-DD");
  const priority = body.priority == null || body.priority === "" ? null : body.priority;
  if (priority !== null && !PRIORITIES.includes(priority)) throw new HttpError(400, `Priority must be one of: ${PRIORITIES.join(", ")}`);

  const week = weekIndex(due, cfg.week1Start) || weekIndex(cairoToday(), cfg.week1Start) || 1;
  const props = {
    "Task name": { title: [{ text: { content: name } }] },
    "Status": { status: { name: "Not started" } },
    "Subject": { select: { name: subject } },
    "Due": { date: { start: due } },
    "Week": { number: week },
  };
  if (priority) props["Priority"] = { select: { name: priority } };
  const page = await notion("POST", "pages", { parent: { database_id: cfg.plannerDb }, properties: props });
  return mapTask(page);
}

async function updateTask(id, body) {
  if (!/^[0-9a-f-]{32,36}$/i.test(id)) throw new HttpError(400, "Invalid task id");
  requireObj(body);
  const allowed = ["name", "status", "time", "subject", "priority", "due"];
  const keys = Object.keys(body);
  if (!keys.length) throw new HttpError(400, "No fields to update");
  const unknown = keys.filter(k => !allowed.includes(k));
  if (unknown.length) throw new HttpError(400, `Unsupported field(s): ${unknown.join(", ")}`);

  const props = {};
  if ("name" in body) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) throw new HttpError(400, "Task name cannot be empty");
    if (name.length > 200) throw new HttpError(400, "Task name is too long (max 200 characters)");
    props["Task name"] = { title: [{ text: { content: name } }] };
  }
  if ("status" in body) {
    if (!STATUSES.includes(body.status)) throw new HttpError(400, `Status must be one of: ${STATUSES.join(", ")}`);
    props["Status"] = { status: { name: body.status } };
    if (body.status === "Done") props["Done on"] = { date: { start: cairoToday() } };
    else props["Done on"] = { date: null };
  }
  if ("time" in body) {
    const t = body.time;
    if (!intInRange(t, 0, 1440)) throw new HttpError(400, "Time must be a whole number of minutes between 0 and 1440");
    props["Time (min)"] = { number: t };
  }
  if ("subject" in body) {
    if (!SUBJECTS.includes(body.subject)) throw new HttpError(400, `Subject must be one of: ${SUBJECTS.join(", ")}`);
    props["Subject"] = { select: { name: body.subject } };
  }
  if ("priority" in body) {
    if (body.priority === null || body.priority === "") props["Priority"] = { select: null };
    else if (!PRIORITIES.includes(body.priority)) throw new HttpError(400, `Priority must be one of: ${PRIORITIES.join(", ")}`);
    else props["Priority"] = { select: { name: body.priority } };
  }
  if ("due" in body) {
    if (body.due === null || body.due === "") {
      props["Due"] = { date: null };
    } else {
      if (!isIsoDate(body.due)) throw new HttpError(400, "Due date must be YYYY-MM-DD");
      props["Due"] = { date: { start: body.due } };
      props["Week"] = { number: weekIndex(body.due, cfg.week1Start) || 1 };
    }
  }
  const page = await notion("PATCH", `pages/${id}`, { properties: props });
  return mapTask(page);
}

async function updateStat(id, body) {
  if (!/^[0-9a-f-]{32,36}$/i.test(id)) throw new HttpError(400, "Invalid stats id");
  requireObj(body);
  const keys = Object.keys(body);
  if (!keys.length) throw new HttpError(400, "No fields to update");
  const unknown = keys.filter(k => !["targetTasks", "targetMin"].includes(k));
  if (unknown.length) throw new HttpError(400, `Unsupported field(s): ${unknown.join(", ")}`);
  const props = {};
  if ("targetTasks" in body) {
    if (!intInRange(body.targetTasks, 0, 999)) throw new HttpError(400, "Target tasks must be a whole number between 0 and 999");
    props["Target tasks"] = { number: body.targetTasks };
  }
  if ("targetMin" in body) {
    if (!intInRange(body.targetMin, 0, 100000)) throw new HttpError(400, "Target minutes must be a whole number between 0 and 100000");
    props["Target min"] = { number: body.targetMin };
  }
  const page = await notion("PATCH", `pages/${id}`, { properties: props });
  return mapStat(page);
}

async function triggerSync() {
  const { token, repo, workflow, ref } = cfg.github;
  if (!token || !repo) throw new HttpError(400, "Sync trigger isn't configured. Add a GitHub token + repo to the UI config (or ~/.config/gh/hosts.yml).");
  let res;
  try {
    res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`, {
      method: "POST",
      headers: { ...ghHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify({ ref }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (e) {
    throw new HttpError(502, `Could not reach GitHub (${e.message})`);
  }
  if (res.status === 204) return { ok: true };
  const text = await res.text();
  let msg = text.slice(0, 160);
  try { const j = JSON.parse(text); msg = j.message || msg; } catch { /* ignore */ }
  throw new HttpError(502, `GitHub ${res.status}: ${msg}`);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        reject(new HttpError(413, "Request body too large"));
        req.destroy();
        return;
      }
      data += chunk;
    });
    req.on("end", () => {
      if (!data) return resolve({});
      try {
        const j = JSON.parse(data);
        if (!j || typeof j !== "object" || Array.isArray(j)) return reject(new HttpError(400, "JSON body must be an object"));
        resolve(j);
      } catch {
        reject(new HttpError(400, "Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === "/") rel = "/index.html";
  const filePath = path.resolve(PUBLIC_DIR, "." + rel);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    return res.end("Forbidden");
  }
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not found");
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": st.size,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'",
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  const started = Date.now();
  let url;
  try { url = new URL(req.url, "http://localhost"); } catch { res.writeHead(400); return res.end(); }
  const pathname = url.pathname;
  const method = req.method || "GET";

  try {
    if (pathname === "/api/health" && method === "GET") {
      return sendJson(res, 200, {
        ok: true,
        version: VERSION,
        configured: Boolean(cfg.notionToken && cfg.plannerDb && cfg.statsDb),
        syncTrigger: Boolean(cfg.github.token && cfg.github.repo),
        statsDb: Boolean(cfg.statsDb),
      });
    }

    if (pathname === "/api/overview" && method === "GET") {
      return sendJson(res, 200, await buildOverview());
    }

    if (pathname === "/api/tasks" && method === "POST") {
      const body = await readJson(req);
      return sendJson(res, 201, { task: await createTask(body) });
    }

    let m = pathname.match(/^\/api\/tasks\/([^/]+)$/);
    if (m && method === "PATCH") {
      const body = await readJson(req);
      return sendJson(res, 200, { task: await updateTask(decodeURIComponent(m[1]), body) });
    }

    m = pathname.match(/^\/api\/stats\/([^/]+)$/);
    if (m && method === "PATCH") {
      const body = await readJson(req);
      return sendJson(res, 200, { stat: await updateStat(decodeURIComponent(m[1]), body) });
    }

    if (pathname === "/api/sync" && method === "POST") {
      return sendJson(res, 200, await triggerSync());
    }

    if (pathname.startsWith("/api/")) {
      throw new HttpError(404, "Unknown API endpoint");
    }

    if (method === "GET" || method === "HEAD") {
      return serveStatic(req, res, pathname);
    }

    res.writeHead(405, { "Content-Type": "text/plain" });
    res.end("Method not allowed");
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    const message = e instanceof HttpError ? e.message : "Internal server error";
    if (status >= 500 && !(e instanceof HttpError)) console.error(`[error] ${method} ${pathname}:`, e);
    if (!res.headersSent) sendJson(res, status, { error: message });
    else res.end();
  } finally {
    if (pathname.startsWith("/api/")) {
      const ms = Date.now() - started;
      if (ms > 1500) console.log(`[api] ${method} ${pathname} -> ${res.statusCode} (${ms}ms)`);
    }
  }
});

if (require.main === module) {
  server.listen(cfg.port, cfg.host, () => {
    console.log(`\n  MedHQ UI v${VERSION}`);
    console.log(`  ➜ http://${cfg.host === "0.0.0.0" ? "127.0.0.1" : cfg.host}:${cfg.port}`);
    console.log(`  config: ${cfg.source}`);
    console.log(`  notion: ${cfg.notionToken && cfg.plannerDb ? "ready" : "MISSING"} · stats: ${cfg.statsDb ? "ready" : "MISSING"} · sync button: ${cfg.github.token && cfg.github.repo ? "ready" : "off"}\n`);
  });
  server.on("error", (e) => {
    if (e.code === "EADDRINUSE") console.error(`Port ${cfg.port} is already in use. Set PORT to another value.`);
    else console.error(e);
    process.exit(1);
  });
}

module.exports = {
  VERSION,
  HttpError,
  SUBJECTS,
  PRIORITIES,
  STATUSES,
  cfg,
  weekIndex,
  addDays,
  cairoToday,
  readAll,
  mapTask,
  mapStat,
  buildOverview,
  createTask,
  updateTask,
  updateStat,
  triggerSync,
};
