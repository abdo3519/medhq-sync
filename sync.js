// MedHQ Sync — Notion Study Task Planner <-> Nextcloud Tasks (CalDAV VTODO)
// Runs on GitHub Actions cron. State is persisted in Nextcloud WebDAV (state.json).
// Zero dependencies (Node 18+ global fetch).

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
const NOTION_VERSION = "2022-06-28";
const MAX_ACTIONS = 25;

const NC_USER = process.env.NC_USER;
const NC_PASS = process.env.NC_PASS;
const NOTION_TOKEN = process.env.NOTION_TOKEN;

const ncAuth = "Basic " + Buffer.from(`${NC_USER}:${NC_PASS}`).toString("base64");
const log = [];
let actions = 0;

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
        archived: !!page.archived,
      });
    }
    if (!data.has_more || !data.next_cursor) break;
    cursor = data.next_cursor;
  }
  return rows.filter(r => !r.archived);
}

function notionProps({ name, subject, done, uid, due }) {
  const props = {
    "Task name": { title: [{ text: { content: name || "(untitled task)" } }] },
    "Status": { status: { name: done ? "Done" : "Not started" } },
  };
  if (subject) props["Subject"] = { select: { name: subject } };
  if (uid) props["CalDAV UID"] = { rich_text: [{ text: { content: uid } }] };
  const d = dateOnly(due);
  if (d) props["Due"] = { date: { start: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` } };
  return props;
}

async function createNotionPage(t) {
  if (actions >= MAX_ACTIONS) return null;
  actions++;
  const page = await notionFetch("https://api.notion.com/v1/pages", {
    method: "POST",
    body: JSON.stringify({ parent: { database_id: NOTION_DB }, properties: notionProps({ name: t.summary, subject: t.list, done: t.status === "COMPLETED", uid: t.uid, due: t.due }) }),
  });
  log.push(`Created Notion page: ${t.summary || "(untitled)"} [${t.list}]`);
  return { id: page.id, name: t.summary || "(untitled task)", status: t.status === "COMPLETED" ? "Done" : "Not started", subject: t.list, uid: t.uid, due: t.due || null };
}

async function setNotionStatus(row, done) {
  if (actions >= MAX_ACTIONS) return;
  actions++;
  await notionFetch(`https://api.notion.com/v1/pages/${row.id}`, {
    method: "PATCH",
    body: JSON.stringify({ properties: { "Status": { status: { name: done ? "Done" : "Not started" } } } }),
  });
  log.push(`Notion -> ${done ? "Done" : "Not started"}: ${row.name}`);
  row.status = done ? "Done" : "Not started";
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

async function createVtodoFromRow(row) {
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
    await notionFetch(`https://api.notion.com/v1/pages/${row.id}`, { method: "PATCH", body: JSON.stringify({ properties: { "CalDAV UID": { rich_text: [{ text: { content: uid } }] } } }) });
    row.uid = uid;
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
    await fetch(NC_STATE_DIR, { method: "MKCOL", headers: { "Authorization": ncAuth } }); // 405 if exists — fine
    await fetch(NC_STATE_URL, { method: "PUT", headers: { "Authorization": ncAuth, "Content-Type": "application/json" }, body: JSON.stringify(state) });
  } catch (e) {
    log.push(`State save warn: ${String(e).slice(0, 80)}`);
  }
}

// ---------- main ----------
(async () => {
  const missing = [
    ["NC_BASE", NC_BASE], ["NC_DAV_USER", NC_DAV_USER], ["NOTION_DB", NOTION_DB],
    ["NC_USER", NC_USER], ["NC_PASS", NC_PASS], ["NOTION_TOKEN", NOTION_TOKEN],
  ].filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    console.log(`Missing secrets (${missing.join(", ")}) — skipping run.`);
    return;
  }
  const state = await loadState();
  const prev = state.pairs || {};
  const pairs = {};
  try {
    const [ncTasks, rows] = await Promise.all([readNC(), readNotion()]);
    const byUid = new Map(), byTitle = new Map();
    for (const r of rows) { if (r.uid) byUid.set(r.uid, r); else if (r.name) byTitle.set(norm(r.name), r); }

    // 1) Adoption: NC tasks missing in Notion
    for (const t of ncTasks) {
      const matched = byUid.get(t.uid) || (t.summary ? byTitle.get(norm(t.summary)) : null);
      if (matched) continue;
      const made = await createNotionPage(t);
      if (made) pairs[t.uid] = { nd: made.status === "Done", cd: t.status === "COMPLETED" };
    }
    // 2) Adoption: Notion rows (with Subject) missing in NC
    for (const r of rows) {
      if (!r.subject || !LISTS[r.subject]) continue;
      const t = r.uid ? ncTasks.find(x => x.uid === r.uid) : null;
      const titleHit = !r.uid && r.name ? ncTasks.find(x => norm(x.summary) === norm(r.name)) : null;
      if (t || titleHit) continue;
      await createVtodoFromRow(r);
      if (r.uid) pairs[r.uid] = { nd: r.status === "Done", cd: r.status === "Done" };
    }
    // 3) Sync matched pairs with change detection (NC wins on conflict)
    for (const t of ncTasks) {
      const r = byUid.get(t.uid) || (t.summary ? byTitle.get(norm(t.summary)) : null);
      if (!r) continue;
      const cd = t.status === "COMPLETED";
      const nd = r.status === "Done";
      const p = prev[t.uid];
      if (p && p.cd !== cd) {
        if (nd !== cd) await setNotionStatus(r, cd);
      } else if (p && p.nd !== nd) {
        if (nd !== cd) await setVtodoComplete(t, nd);
      } else if (!p && nd !== cd) {
        if (cd) await setNotionStatus(r, true);
        else await setVtodoComplete(t, true);
      }
      pairs[t.uid] = { nd: r.status === "Done", cd: t.status === "COMPLETED" };
    }
    await saveState({ pairs, lastRun: new Date().toISOString(), counts: { nc: ncTasks.length, notion: rows.length, actions } });
    console.log(`OK — NC: ${ncTasks.length} tasks, Notion: ${rows.length} rows, actions: ${actions}`);
    if (log.length) console.log(log.join("\n"));
    else console.log("Everything already in sync.");
  } catch (e) {
    await saveState({ pairs, lastError: String(e).slice(0, 200), lastRun: new Date().toISOString() });
    console.error("SYNC ERROR:", String(e).slice(0, 300));
    process.exit(1);
  }
})();
