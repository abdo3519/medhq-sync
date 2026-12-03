// MedHQ Sync — Notion Study Task Planner <-> Nextcloud Tasks (CalDAV VTODO)
// Runs on GitHub Actions cron. State is persisted in Nextcloud WebDAV (state.json).
// Weekly cycle: stamps tasks with Week + Done-on, aggregates Weekly Stats,
// and on Saturday 00:00 (Africa/Cairo) spawns the new week's task set.

const NC_BASE = process.env.NC_BASE;
const NC_DAV_USER = process.env.NC_DAV_USER;
const NC_CAL_HOME = `${NC_BASE}/remote.php/dav/calendars/${NC_DAV_USER}`;
const NC_STATE_URL = `${NC_BASE}/remote.php/dav/files/${NC_DAV_USER}/MedHQ/state.json`;
const NC_STATE_DIR = `${NC_BASE}/remote.php/dav/files/${NC_DAV_USER}/MedHQ/`;
const LISTS = {
  "Pediatrics": "pediatrics",
  "Ophthalmology": "ophthalmology",
  "Other Medical Subjects": "other-medical-subjects",
  "Hospital Duties": "hospital-duties",
  "Personal": "personal",
};
const NOTION_DB = process.env.NOTION_DB;
const STATS_DB = process.env.STATS_DB;
const NOTION_VERSION = "2022-06-28";
const MAX_ACTIONS = 80;

const NC_USER = process.env.NC_USER;
const NC_PASS = process.env.NC_PASS;
const NOTION_TOKEN = process.env.NOTION_TOKEN;

const ncAuth = "Basic " + Buffer.from(`${NC_USER}:${NC_PASS}`).toString("base64");
const log = [];
let actions = 0;

// ---------- weekly cycle ----------
const TZ = "Africa/Cairo";
const WEEK1_START = "2026-11-28"; // Saturday — start of Week 1

function cairoToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function addDays(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10);
}
function weekIndex(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const [ey, em, ed] = WEEK1_START.split("-").map(Number);
  const diff = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(ey, em - 1, ed)) / 86400000);
  return diff < 0 ? 1 : Math.floor(diff / 7) + 1;
}
const weekStart = (n) => addDays(WEEK1_START, (n - 1) * 7);
const weekEnd = (n) => addDays(WEEK1_START, (n - 1) * 7 + 6);

// Weekly template: [dayOffsetFromSaturday, list, title] — mirrors the weekly plan
const WEEK_TEMPLATE = [
  [0, "Hospital Duties", "Hospital day — full attendance and note one interesting case"],
  [0, "Other Medical Subjects", "ENT — 30–45 min recall (only if energy allows)"],
  [0, "Personal", "Gym — 60–90 min session"],
  [1, "Pediatrics", "Pediatrics — one defined topic: learn + 10 MCQs"],
  [1, "Pediatrics", "Pediatrics — review one clinical case from the unit"],
  [1, "Personal", "MMA 5:00–6:30 PM — catch the bus"],
  [2, "Pediatrics", "Pediatrics — finish and consolidate the week's topic"],
  [2, "Other Medical Subjects", "Obstetrics — one short lecture or quiz set"],
  [2, "Personal", "MMA 7:00–8:30 PM"],
  [3, "Ophthalmology", "Ophthalmology — learn one new topic"],
  [3, "Ophthalmology", "Ophthalmology — 20–30 min MCQs + error log"],
  [3, "Personal", "Gym — 60–90 min session"],
  [4, "Ophthalmology", "Ophthalmology — second topic or weak area"],
  [4, "Ophthalmology", "Ophthalmology — recall Tuesday's topic without notes"],
  [4, "Personal", "MMA 7:00–8:30 PM"],
  [5, "Other Medical Subjects", "ENT — study one lecture and write a 5-line recall"],
  [5, "Other Medical Subjects", "Obstetrics — one lecture or quiz set"],
  [5, "Personal", "Gym — 60–90 min session"],
  [6, "Ophthalmology", "Ophthalmology — weekly recall + 20 MCQs with error log"],
  [6, "Personal", "Friday weekly reset — review progress and plan next week"],
  [6, "Personal", "Mosque meeting after Isha"],
];

// ---------- helpers ----------
const clean = (s) => (s || "").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\").replace(/\\n/g, " ").trim();
const unesc = (s) => (s || "").replace(/\\([[\](){}#*`~>|!-])/g, "$1");
const norm = (s) => (s || "").toLowerCase().replace(/\s+/g, " ").trim();
const icsEsc = (s) => (s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,");
const nowUtc = () => new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const dateOnly = (s) => {
  const x = String(s || "").replace(/-/g, "").slice(0, 8);
  return /^\d{8}$/.test(x) ? x : null;
};
const isoFromCompact = (x) => /^\d{8}$/.test(x) ? `${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6, 8)}` : null;

function parseReport(xml, listName) {
  const todos = [];
  for (const chunk of xml.split("<d:response>").slice(1)) {
    const href = (chunk.match(/<d:href>([^<]+)<\/d:href>/) || [])[1];
    const icsRaw = (chunk.match(/<cal:calendar-data>([\s\S]*?)<\/cal:calendar-data>/) || [])[1];
    if (!icsRaw || !href) continue;
    const ics = icsRaw.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
    const block = ics.split("BEGIN:VTODO")[1];
    if (!block) continue;
    const todo = { list: listName, href, etag: (chunk.match(/<d:getetag>([^<]*)<\/d:getetag>/) || [])[1] || null };
    for (const line of block.split("END:VTODO")[0].split("\n")) {
      const m = line.match(/^([A-Z-]+)((?:;[^:]*)?):(.*)$/);
      if (!m) continue;
      const k = m[1], v = m[3];
      if (k === "UID") todo.uid = v.trim();
      else if (k === "SUMMARY") todo.summary = clean(v);
      else if (k === "STATUS") todo.status = v.trim().toUpperCase();
      else if (k === "DUE") { const p = (m[2] || "").toUpperCase(); todo.due = p.includes("VALUE=DATE") ? v.trim() : v.trim().slice(0, 8); }
    }
    if (todo.uid) todos.push(todo);
  }
  return todos;
}

async function readNC() {
  const all = [];
  for (const [listName, slug] of Object.entries(LISTS)) {
    const body = '<?xml version="1.0"?><cal:calendar-query xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><cal:calendar-data/></d:prop><cal:filter><cal:comp-filter name="VTODO"/></cal:filter></cal:calendar-query>';
    const res = await fetch(`${NC_CAL_HOME}/${slug}/`, { method: "REPORT", headers: { "Authorization": ncAuth, "Depth": "1", "Content-Type": "application/xml" }, body });
    if (res.ok) all.push(...parseReport(await res.text(), listName));
    else log.push(`NC read fail: ${listName} HTTP ${res.status}`);
  }
  return all;
}

// ---------- Notion REST ----------
const notionHeaders = {
  "Authorization": `Bearer ${NOTION_TOKEN}`,
  "Notion-Version": NOTION_VERSION,
  "Content-Type": "application/json",
};

async function notionFetch(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { ...notionHeaders, ...(opts.headers || {}) } });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  if (!res.ok) {
    const msg = json && json.message ? json.message : text.slice(0, 120);
    throw new Error(`Notion ${res.status} @ ${url.replace("https://api.notion.com/v1/", "")}: ${msg}`);
  }
  return json;
}

async function readNotion() {
  const rows = [];
  let cursor = undefined;
  for (let i = 0; i < 10; i++) {
    const body = JSON.stringify({ page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
    const data = await notionFetch(`https://api.notion.com/v1/databases/${NOTION_DB}/query`, { method: "POST", body });
    for (const page of data.results || []) {
      const p = page.properties || {};
      rows.push({
        id: page.id,
        name: unesc((p["Task name"]?.title || []).map(t => t.plain_text).join("")),
        status: p.Status?.status?.name || null,
        subject: p.Subject?.select?.name || null,
        uid: (p["CalDAV UID"]?.rich_text || []).map(t => t.plain_text).join("") || null,
        due: p.Due?.date?.start || null,
        doneOn: p["Done on"]?.date?.start || null,
        time: p["Time (min)"]?.number || 0,
        week: p["Week"]?.number || null,
        archived: !!page.archived,
      });
    }
    if (!data.has_more || !data.next_cursor) break;
    cursor = data.next_cursor;
  }
  return rows.filter(r => !r.archived);
}

function notionProps({ name, subject, done, uid, due, week, doneOn }) {
  const props = {
    "Task name": { title: [{ text: { content: name || "(untitled task)" } }] },
    "Status": { status: { name: done ? "Done" : "Not started" } },
    "Week": { number: week || null },
  };
  if (subject) props["Subject"] = { select: { name: subject } };
  if (uid) props["CalDAV UID"] = { rich_text: [{ text: { content: uid } }] };
  const d = dateOnly(due);
  if (d) props["Due"] = { date: { start: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` } };
  if (done && doneOn) props["Done on"] = { date: { start: doneOn } };
  return props;
}

async function createNotionPage(t, currentWeek) {
  if (actions >= MAX_ACTIONS) return null;
  actions++;
  const done = t.status === "COMPLETED";
  const dueIso = isoFromCompact(t.due);
  const week = weekIndex(dueIso) || currentWeek;
  const page = await notionFetch("https://api.notion.com/v1/pages", {
    method: "POST",
    body: JSON.stringify({ parent: { database_id: NOTION_DB }, properties: notionProps({ name: t.summary, subject: t.list, done, uid: t.uid, due: t.due, week, doneOn: done ? cairoToday() : null }) }),
  });
  log.push(`Created Notion page: ${t.summary || "(untitled)"} [${t.list}] W${week}`);
  return { id: page.id, name: t.summary || "(untitled task)", status: done ? "Done" : "Not started", subject: t.list, uid: t.uid, due: dueIso, doneOn: done ? cairoToday() : null, time: 0, week };
}

async function patchPage(row, props) {
  if (actions >= MAX_ACTIONS) return;
  actions++;
  await notionFetch(`https://api.notion.com/v1/pages/${row.id}`, { method: "PATCH", body: JSON.stringify({ properties: props }) });
}

async function setNotionStatus(row, done, currentWeek) {
  if (actions >= MAX_ACTIONS) return;
  const props = { "Status": { status: { name: done ? "Done" : "Not started" } } };
  if (done) { props["Done on"] = { date: { start: cairoToday() } }; if (!row.week) props["Week"] = { number: currentWeek }; }
  else props["Done on"] = { date: null };
  await patchPage(row, props);
  log.push(`Notion -> ${done ? "Done" : "Not started"}: ${row.name}`);
  row.status = done ? "Done" : "Not started";
  if (done) { row.doneOn = cairoToday(); if (!row.week) row.week = currentWeek; } else row.doneOn = null;
}

async function setVtodoComplete(t, done) {
  if (actions >= MAX_ACTIONS) return;
  actions++;
  const g = await fetch(`${NC_BASE}${t.href}`, { headers: { "Authorization": ncAuth } });
  if (!g.ok) { log.push(`GET fail ${t.uid} HTTP ${g.status}`); return; }
  const etag = g.headers.get("etag");
  let ics = (await g.text()).replace(/\r\n/g, "\n");
  const now = nowUtc();
  ics = ics.replace(/^STATUS:.*$/m, `STATUS:${done ? "COMPLETED" : "NEEDS-ACTION"}`).replace(/^COMPLETED:.*$\n?/gm, "");
  if (done) ics = ics.replace(/^(END:VTODO)/m, `COMPLETED:${now}\n$1`);
  ics = ics.replace(/^(LAST-MODIFIED:.*$)/m, `LAST-MODIFIED:${now}`);
  const put = await fetch(`${NC_BASE}${t.href}`, { method: "PUT", headers: { "Authorization": ncAuth, "Content-Type": "text/calendar; charset=utf-8", "If-Match": etag || "*" }, body: ics.trim() + "\r\n" });
  log.push(`${done ? "COMPLETED" : "Unchecked"} in NC: ${t.summary} (HTTP ${put.status})`);
  if (put.ok) t.status = done ? "COMPLETED" : "NEEDS-ACTION";
}

async function createVtodoFromRow(row, currentWeek) {
  if (actions >= MAX_ACTIONS) return;
  actions++;
  const slug = LISTS[row.subject];
  const uid = row.uid || `mhsync-${row.id.replace(/-/g, "").slice(-16)}@medhq`;
  const done = row.status === "Done";
  const now = nowUtc();
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MedHQ Sync//EN", "CALSCALE:GREGORIAN", "BEGIN:VTODO", `UID:${uid}`, `DTSTAMP:${now}`, `SUMMARY:${icsEsc(row.name)}`, `STATUS:${done ? "COMPLETED" : "NEEDS-ACTION"}`];
  if (done) lines.push(`COMPLETED:${now}`);
  const d = dateOnly(row.due);
  if (d) lines.push(`DUE;VALUE=DATE:${d}`);
  lines.push(`LAST-MODIFIED:${now}`, "END:VTODO", "END:VCALENDAR");
  const put = await fetch(`${NC_CAL_HOME}/${slug}/${uid}.ics`, { method: "PUT", headers: { "Authorization": ncAuth, "Content-Type": "text/calendar; charset=utf-8" }, body: lines.join("\r\n") });
  log.push(`Created NC task in ${row.subject}: ${row.name} (HTTP ${put.status})`);
  if (put.ok && !row.uid) {
    const week = row.week || weekIndex(row.due) || currentWeek;
    await patchPage(row, { "CalDAV UID": { rich_text: [{ text: { content: uid } }] }, "Week": { number: week } });
    row.uid = uid; row.week = week;
  }
}

// ---------- weekly stats ----------
const DEF_TARGET_TASKS = Number(process.env.WEEK_TARGET_TASKS) || 15;
const DEF_TARGET_MIN = Number(process.env.WEEK_TARGET_MIN) || 600;

async function upsertStats(rows, currentWeek) {
  const agg = {};
  for (const r of rows) {
    if (r.status !== "Done" || !r.doneOn) continue;
    const w = weekIndex(r.doneOn);
    if (!w) continue;
    agg[w] = agg[w] || { done: 0, mins: 0 };
    agg[w].done += 1;
    agg[w].mins += r.time || 0;
  }
  // existing stats rows (with their targets, so user edits survive)
  const existing = {};
  try {
    const data = await notionFetch(`https://api.notion.com/v1/databases/${STATS_DB}/query`, { method: "POST", body: JSON.stringify({ page_size: 100 }) });
    for (const page of data.results || []) {
      const wk = (page.properties?.["Week"]?.title || []).map(t => t.plain_text).join("").match(/\d+/);
      if (wk) existing[Number(wk[0])] = {
        id: page.id,
        tt: page.properties?.["Target tasks"]?.number,
        tm: page.properties?.["Target min"]?.number,
      };
    }
  } catch (e) { log.push(`Stats read warn: ${String(e).slice(0, 80)}`); }

  const progress = (done, target) => Math.min(999, Math.round((100 * done) / Math.max(target, 1)));

  for (let w = 1; w <= currentWeek; w++) {
    if (actions >= MAX_ACTIONS) break;
    const done = (agg[w] || {}).done || 0;
    const mins = (agg[w] || {}).mins || 0;
    const period = `${weekStart(w)} — ${weekEnd(w)}`;
    if (existing[w]) {
      const { id, tt, tm } = existing[w];
      const targetTasks = tt == null ? DEF_TARGET_TASKS : tt;
      const targetMin = tm == null ? DEF_TARGET_MIN : tm;
      const props = {
        "Tasks done": { number: done },
        "Time (min)": { number: mins },
        "Progress %": { number: progress(done, targetTasks) },
      };
      if (tt == null) props["Target tasks"] = { number: targetTasks };
      if (tm == null) props["Target min"] = { number: targetMin };
      await patchPage({ id }, props);
    } else {
      actions++;
      const page = await notionFetch("https://api.notion.com/v1/pages", {
        method: "POST",
        body: JSON.stringify({ parent: { database_id: STATS_DB }, properties: {
          "Week": { title: [{ text: { content: `Week ${w}` } }] },
          "Period": { rich_text: [{ text: { content: period } }] },
          "Tasks done": { number: done },
          "Time (min)": { number: mins },
          "Target tasks": { number: DEF_TARGET_TASKS },
          "Target min": { number: DEF_TARGET_MIN },
          "Progress %": { number: progress(done, DEF_TARGET_TASKS) },
        } }),
      });
      existing[w] = { id: page.id, tt: DEF_TARGET_TASKS, tm: DEF_TARGET_MIN };
      log.push(`Stats row created: Week ${w} (${period}) — ${done}/${DEF_TARGET_TASKS} done, ${mins}/${DEF_TARGET_MIN} min`);
    }
  }
}

// ---------- state via Nextcloud WebDAV ----------
async function loadState() {
  try {
    const res = await fetch(NC_STATE_URL, { headers: { "Authorization": ncAuth } });
    if (res.ok) return JSON.parse(await res.text());
  } catch { /* fallthrough */ }
  return { pairs: {} };
}

async function saveState(state) {
  try {
    await fetch(NC_STATE_DIR, { method: "MKCOL", headers: { "Authorization": ncAuth } });
    await fetch(NC_STATE_URL, { method: "PUT", headers: { "Authorization": ncAuth, "Content-Type": "application/json" }, body: JSON.stringify(state) });
  } catch (e) {
    log.push(`State save warn: ${String(e).slice(0, 80)}`);
  }
}

// ---------- weekly reset: spawn next week's tasks ----------
async function spawnWeekTasks(week, ncTasks) {
  let created = 0, skipped = 0;
  for (const [off, list, title] of WEEK_TEMPLATE) {
    if (actions >= MAX_ACTIONS) break;
    const due = isoFromCompact(addDays(weekStart(week), off).replace(/-/g, ""));
    const exists = ncTasks.some(t => t.list === list && t.due === due.replace(/-/g, "") && norm(t.summary) === norm(title));
    if (exists) { skipped++; continue; }
    actions++;
    const uid = `medhq-w${week}-d${off}-${Math.random().toString(36).slice(2, 8)}@medhq`;
    const now = nowUtc();
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MedHQ Sync//EN", "CALSCALE:GREGORIAN", "BEGIN:VTODO", `UID:${uid}`, `DTSTAMP:${now}`, `SUMMARY:${icsEsc(title)}`, "STATUS:NEEDS-ACTION", `DUE;VALUE=DATE:${due.replace(/-/g, "")}`, `LAST-MODIFIED:${now}`, "END:VTODO", "END:VCALENDAR"];
    const put = await fetch(`${NC_CAL_HOME}/${LISTS[list]}/${uid}.ics`, { method: "PUT", headers: { "Authorization": ncAuth, "Content-Type": "text/calendar; charset=utf-8" }, body: lines.join("\r\n") });
    if (put.ok) {
      created++;
      ncTasks.push({ uid, list, summary: title, status: "NEEDS-ACTION", due: due.replace(/-/g, ""), href: `/remote.php/dav/calendars/${NC_DAV_USER}/${LISTS[list]}/${uid}.ics` });
    } else log.push(`Spawn fail: ${title} HTTP ${put.status}`);
  }
  log.push(`WEEK ${week} RESET — spawned ${created} task(s), ${skipped} already existed.`);
  return created;
}

// ---------- main ----------
(async () => {
  const missing = [
    ["NC_BASE", NC_BASE], ["NC_DAV_USER", NC_DAV_USER], ["NOTION_DB", NOTION_DB],
    ["STATS_DB", STATS_DB], ["NC_USER", NC_USER], ["NC_PASS", NC_PASS], ["NOTION_TOKEN", NOTION_TOKEN],
  ].filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    console.log(`Missing secrets (${missing.join(", ")}) — skipping run.`);
    return;
  }
  const state = await loadState();
  const prev = state.pairs || {};
  const pairs = {};
  const todayIso = cairoToday();
  const currentWeek = weekIndex(todayIso);
  try {
    // --- weekly reset check (Saturday rollover) ---
    if (state.week == null) state.week = currentWeek;
    if (state.lastSpawnedWeek == null) state.lastSpawnedWeek = currentWeek;
    if (currentWeek > state.lastSpawnedWeek) {
      const ncPre = await readNC();
      await spawnWeekTasks(currentWeek, ncPre);
      state.lastSpawnedWeek = currentWeek;
    }
    state.week = currentWeek;

    const [ncTasks, rows] = await Promise.all([readNC(), readNotion()]);
    const byUid = new Map(), byTitle = new Map();
    for (const r of rows) { if (r.uid) byUid.set(r.uid, r); else if (r.name) byTitle.set(norm(r.name), r); }

    // 1) Adoption: NC tasks missing in Notion
    for (const t of ncTasks) {
      const matched = byUid.get(t.uid) || (t.summary ? byTitle.get(norm(t.summary)) : null);
      if (matched) continue;
      const made = await createNotionPage(t, currentWeek);
      if (made) pairs[t.uid] = { nd: made.status === "Done", cd: t.status === "COMPLETED" };
    }
    // 2) Adoption: Notion rows (with Subject) missing in NC
    for (const r of rows) {
      if (!r.subject || !LISTS[r.subject]) continue;
      const t = r.uid ? ncTasks.find(x => x.uid === r.uid) : null;
      const titleHit = !r.uid && r.name ? ncTasks.find(x => norm(x.summary) === norm(r.name)) : null;
      if (t || titleHit) continue;
      await createVtodoFromRow(r, currentWeek);
      if (r.uid) pairs[r.uid] = { nd: r.status === "Done", cd: r.status === "Done" };
    }
    // 3) Backfill stamps: Week for every row; Done-on for Done rows missing it
    for (const r of rows) {
      if (actions >= MAX_ACTIONS) break;
      const props = {};
      const w = r.week || weekIndex(r.due) || currentWeek;
      if (!r.week) props["Week"] = { number: w };
      if (r.status === "Done" && !r.doneOn) { props["Done on"] = { date: { start: todayIso } }; r.doneOn = todayIso; }
      if (Object.keys(props).length) { await patchPage(r, props); r.week = w; }
    }
    // 4) Sync matched pairs with change detection (NC wins on conflict)
    for (const t of ncTasks) {
      const r = byUid.get(t.uid) || (t.summary ? byTitle.get(norm(t.summary)) : null);
      if (!r) continue;
      const cd = t.status === "COMPLETED";
      const nd = r.status === "Done";
      const p = prev[t.uid];
      if (p && p.cd !== cd) {
        if (nd !== cd) await setNotionStatus(r, cd, currentWeek);
      } else if (p && p.nd !== nd) {
        if (nd !== cd) await setVtodoComplete(t, nd);
      } else if (!p && nd !== cd) {
        if (cd) await setNotionStatus(r, true, currentWeek);
        else await setVtodoComplete(t, true);
      }
      pairs[t.uid] = { nd: r.status === "Done", cd: t.status === "COMPLETED" };
    }
    // 5) Weekly stats
    await upsertStats(rows, currentWeek);

    await saveState({ pairs, week: currentWeek, lastSpawnedWeek: state.lastSpawnedWeek, lastRun: new Date().toISOString(), counts: { nc: ncTasks.length, notion: rows.length, actions } });
    console.log(`OK — week ${currentWeek} (${weekStart(currentWeek)} — ${weekEnd(currentWeek)}) · NC: ${ncTasks.length} tasks, Notion: ${rows.length} rows, actions: ${actions}`);
    if (log.length) console.log(log.join("\n"));
    else console.log("Everything already in sync.");
  } catch (e) {
    await saveState({ pairs, week: currentWeek, lastSpawnedWeek: state.lastSpawnedWeek, lastError: String(e).slice(0, 200), lastRun: new Date().toISOString() });
    console.error("SYNC ERROR:", String(e).slice(0, 300));
    process.exit(1);
  }
})();
