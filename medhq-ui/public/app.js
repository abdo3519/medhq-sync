/* MedHQ UI — vanilla JS, no dependencies */
"use strict";

const ICONS = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  chart: '<path d="M5 20v-8M12 20V5M19 20v-9"/><path d="M3 20h18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"/>',
  alert: '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17.2v.1"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  book: '<path d="M4 19.5V5a2 2 0 0 1 2-2h14v18H6.5A2.5 2.5 0 0 1 4 19.5Z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>',
  hospital: '<path d="M4 21V8l8-5 8 5v13"/><path d="M9 21v-6h6v6"/><path d="M12 8v4M10 10h4"/>',
  heart: '<path d="M20.8 4.6a5.4 5.4 0 0 0-7.6 0L12 5.8l-1.2-1.2a5.4 5.4 0 1 0-7.6 7.6L12 21l8.8-8.8a5.4 5.4 0 0 0 0-7.6Z"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.2a4.2 4.2 0 0 0 7 0"/><path d="M9 9.5h.01M15 9.5h.01" stroke-width="2.6"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8v.1"/>',
};
const icon = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ""}</svg>`;

const SUBJECTS = [
  { name: "Pediatrics", short: "Pediatrics", color: "#f6c453", icon: "smile" },
  { name: "Ophthalmology", short: "Ophthalmology", color: "#58a6ff", icon: "eye" },
  { name: "Other Medical Subjects", short: "Other subjects", color: "#b18cff", icon: "book" },
  { name: "Hospital Duties", short: "Hospital", color: "#ff9d5c", icon: "hospital" },
  { name: "Personal", short: "Personal", color: "#f77fbe", icon: "heart" },
];
const SUBJECT_MAP = Object.fromEntries(SUBJECTS.map((s) => [s.name, s]));

// ---------- tiny helpers ----------
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isoToDate = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (iso, n) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10); };
const dayDiff = (fromIso, toIso) => Math.round((isoToDate(toIso) - isoToDate(fromIso)) / 86400000);
const fmtMonthDay = (iso) => isoToDate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const fmtWeekday = (iso) => isoToDate(iso).toLocaleDateString("en-US", { weekday: "short" });
const fmtWeekdayLong = (iso) => isoToDate(iso).toLocaleDateString("en-US", { weekday: "long" });
const fmtLong = (iso) => isoToDate(iso).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
const fmtRange = (a, b) => `${fmtMonthDay(a)} – ${fmtMonthDay(b)}`;
function fmtMin(m) {
  m = Math.round(m || 0);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}
function compactMin(m) { m = Math.round(m || 0); if (m < 60) return `${m}m`; const h = m / 60; return `${Number.isInteger(h) ? h : h.toFixed(1)}h`; }
function subjectOf(t) { return t.subject && SUBJECT_MAP[t.subject] ? t.subject : "Personal"; }

// ---------- state ----------
const state = {
  loading: true,
  error: null,
  data: null,
  tab: "week",
  week: null,
  day: null,
  filter: "all",
  search: "",
  showOverdue: false,
  timeEdit: null,
  modal: null,
  syncing: false,
  chartMetric: "tasks",
  animateRings: true,
  lastFetch: 0,
};

// ---------- api ----------
async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Can't reach the MedHQ server. Is it still running?");
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `Request failed (${res.status})`);
  return j;
}

// ---------- toast ----------
function toast(msg, type = "ok") {
  const root = document.getElementById("toasts");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  const ic = type === "error" ? "alert" : type === "info" ? "refresh" : "check";
  el.innerHTML = `<span class="toast-ic">${icon(ic)}</span><span>${esc(msg)}</span>`;
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => { el.classList.remove("show"); setTimeout(() => el.remove(), 280); }, 3800);
  while (root.children.length > 3) root.firstElementChild.remove();
}

// ---------- week math (mirrors server / sync.js) ----------
function weekIndexFor(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso) || !state.data) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const [ey, em, ed] = state.data.week1Start.split("-").map(Number);
  const diff = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(ey, em - 1, ed)) / 86400000);
  return diff < 0 ? 1 : Math.floor(diff / 7) + 1;
}
function weekOfTask(t) {
  if (typeof t.week === "number" && t.week > 0) return t.week;
  if (t.due) return weekIndexFor(t.due) || state.data.currentWeek;
  return state.data.currentWeek;
}
function weekBounds(n) {
  const start = addDays(state.data.week1Start, (n - 1) * 7);
  return { start, end: addDays(start, 6) };
}
function computeMaxWeek() {
  const d = state.data;
  let max = d.currentWeek;
  for (const t of d.tasks) { const w = weekOfTask(t); if (w > max) max = w; }
  for (const s of d.stats) if (s.week > max) max = s.week;
  return max;
}
function computeWeeks() {
  const d = state.data;
  const maxWeek = computeMaxWeek();
  const byStat = new Map(d.stats.filter((s) => s.week).map((s) => [s.week, s]));
  const out = [];
  for (let n = 1; n <= maxWeek; n++) {
    const { start, end } = weekBounds(n);
    const stat = byStat.get(n) || null;
    const targetTasks = stat?.targetTasks ?? d.defaults.targetTasks;
    const targetMin = stat?.targetMin ?? d.defaults.targetMin;
    const doneTasks = d.tasks.filter((t) => t.status === "Done" && t.doneOn && weekIndexFor(t.doneOn) === n);
    const done = doneTasks.length;
    const mins = doneTasks.reduce((s, t) => s + (Number(t.time) || 0), 0);
    const totalTasks = d.tasks.filter((t) => weekOfTask(t) === n).length;
    out.push({ n, start, end, statId: stat?.id || null, targetTasks, targetMin, done, mins, totalTasks });
  }
  return out;
}

// ---------- chrome (header sync chip + tabs) ----------
function timeAgo(iso) {
  const t = new Date(iso).getTime();
  if (!t) return "";
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
function renderChrome() {
  document.querySelectorAll(".top-tab[data-tabval], .tab-btn[data-tabval]").forEach((b) => {
    const active = b.dataset.tabval === state.tab;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  });
  const chip = document.getElementById("syncChip");
  if (!chip) return;
  const s = state.data?.sync;
  if (!s || (!s.configured && !s.canTrigger)) { chip.hidden = true; return; }
  chip.hidden = false;
  const activeRun = s.status === "in_progress" || s.status === "queued";
  const busy = state.syncing || activeRun;
  let cls = "idle", label = "Sync";
  if (busy) { cls = "busy"; label = "Syncing…"; }
  else if (s.conclusion === "success") { cls = "ok"; label = s.lastRun ? `Synced ${timeAgo(s.lastRun)}` : "Synced"; }
  else if (s.conclusion === "failure") { cls = "fail"; label = "Sync failed"; }
  else if (s.lastRun) { label = `Synced ${timeAgo(s.lastRun)}`; }
  const canClick = !!s.canTrigger && !busy;
  chip.className = `sync-chip ${cls}`;
  chip.disabled = !canClick;
  chip.title = canClick ? "Run the Notion ↔ Tasks.org sync now" : (s.error || (busy ? "Sync in progress" : "Sync trigger isn't configured"));
  chip.setAttribute("aria-label", canClick ? `${label} — click to sync now` : label);
  chip.innerHTML = `<span class="sdot"></span><span class="stxt">${esc(label)}</span>${icon("refresh")}`;
}

// ---------- week view pieces ----------
function ringHTML(label, value, target, ratio, gid) {
  const R = 50, C = 2 * Math.PI * R;
  const off = C * (1 - Math.max(0, Math.min(1, ratio)));
  const pct = target > 0 ? Math.round((100 * value) / target) : 0;
  return `<div class="ring-wrap" title="${label}: ${value} of ${target} (${pct}%)">
    <div class="ring">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#2fe3a5"/><stop offset="100%" stop-color="#38bdf8"/></linearGradient></defs>
        <circle class="ring-track" cx="60" cy="60" r="${R}"/>
        <circle class="ring-prog" cx="60" cy="60" r="${R}" stroke="url(#${gid})" data-ring data-circ="${C.toFixed(2)}" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${off.toFixed(2)}"/>
      </svg>
      <div class="ring-center"><b>${value}</b><span>of ${target}</span></div>
    </div>
    <div class="ring-label">${label}</div>
  </div>`;
}

function dayStripHTML(sel) {
  const d = state.data;
  const { start } = weekBounds(sel);
  const tasks = d.tasks.filter((t) => weekOfTask(t) === sel);
  return Array.from({ length: 7 }, (_, i) => {
    const iso = addDays(start, i);
    const dayTasks = tasks.filter((t) => t.due === iso);
    const done = dayTasks.filter((t) => t.status === "Done").length;
    const pending = dayTasks.length - done;
    const dots = [];
    for (let k = 0; k < Math.min(done, 3); k++) dots.push('<i class="ddot done"></i>');
    for (let k = 0; k < Math.min(pending, 3 - dots.length); k++) dots.push('<i class="ddot"></i>');
    const isToday = iso === d.today;
    const selected = state.day === iso;
    return `<button type="button" class="day ${isToday ? "today" : ""} ${selected ? "sel" : ""}" data-action="day" data-day="${iso}" aria-pressed="${selected}" title="${fmtLong(iso)} · ${dayTasks.length} task${dayTasks.length === 1 ? "" : "s"}">
      <span class="dow">${fmtWeekday(iso)}</span>
      <span class="dnum">${isoToDate(iso).getDate()}</span>
      <span class="ddots">${dots.join("")}</span>
    </button>`;
  }).join("");
}

function dueChipHTML(t, done) {
  if (!t.due) return "";
  if (!done && weekOfTask(t) < state.data.currentWeek) {
    return `<span class="chip due">${icon("calendar")}${fmtMonthDay(t.due)}</span>`;
  }
  const diff = dayDiff(state.data.today, t.due);
  let label, cls = "due";
  if (diff === 0) label = "Today";
  else if (diff === 1) label = "Tomorrow";
  else if (diff === -1) { label = done ? "Yesterday" : "Overdue · Yesterday"; if (!done) cls += " overdue"; }
  else if (diff < -1) { label = (done ? "" : "Overdue · ") + fmtMonthDay(t.due); if (!done) cls += " overdue"; }
  else if (diff <= 6) label = fmtWeekdayLong(t.due);
  else label = fmtMonthDay(t.due);
  return `<span class="chip ${cls}">${icon("calendar")}${label}</span>`;
}

function timeEditorHTML(t) {
  return `<div class="time-editor" data-editor="${t.id}">
    <div class="te-top">
      <span class="te-title">${icon("clock")} Time spent on this task</span>
      <span class="te-total">${t.time > 0 ? fmtMin(t.time) : "0m"}</span>
    </div>
    <div class="te-row">
      <div class="te-quick">
        ${[15, 30, 45, 60].map((n) => `<button type="button" class="te-chip" data-action="time-add" data-id="${t.id}" data-add="${n}">+${n}m</button>`).join("")}
      </div>
      <div class="te-set">
        <input type="number" inputmode="numeric" min="0" max="1440" step="5" value="${t.time || 0}" data-time-input="${t.id}" aria-label="Minutes spent">
        <span class="te-unit">min</span>
        <button type="button" class="btn-sm primary" data-action="time-set" data-id="${t.id}">Save</button>
      </div>
    </div>
    <div class="te-foot">
      <span>Tap to add, or type the total. Counts toward weekly minutes once the task is done.</span>
      <button type="button" class="link-btn" data-action="time-close">Done</button>
    </div>
  </div>`;
}

function taskRowHTML(t) {
  const done = t.status === "Done";
  const subj = SUBJECT_MAP[subjectOf(t)];
  const prio = t.priority ? `<span class="chip prio ${t.priority.toLowerCase()}">${esc(t.priority)}</span>` : "";
  const prog = t.status === "In progress" ? '<span class="chip progress">In progress</span>' : "";
  const doneOn = done && t.doneOn ? `<span class="chip doneon">${icon("check")}Done ${fmtMonthDay(t.doneOn)}</span>` : "";
  const editing = state.timeEdit === t.id;
  return `<div class="task ${done ? "done" : ""} ${t.saving ? "saving" : ""}" data-id="${t.id}">
    <button type="button" class="check" role="checkbox" aria-checked="${done}" aria-label="${done ? "Mark as not done" : "Mark as done"}: ${esc(t.name)}" data-action="toggle" data-id="${t.id}" ${t.saving ? "disabled" : ""}>${icon("check")}</button>
    <div class="task-body">
      <div class="task-title">${esc(t.name || "(untitled)")}</div>
      <div class="task-meta">${prog}${prio}${dueChipHTML(t, done)}${doneOn}</div>
    </div>
    <button type="button" class="time-chip ${t.time > 0 ? "has" : ""} ${editing ? "active" : ""}" data-action="time-edit" data-id="${t.id}" aria-expanded="${editing}" aria-label="Log time for ${esc(t.name)}">
      ${icon("clock")}<span>${t.time > 0 ? fmtMin(t.time) : "Log time"}</span>
    </button>
  </div>
  ${editing ? timeEditorHTML(t) : ""}`;
}

function emptyState(iconName, title, text, actionHtml = "") {
  return `<div class="empty">
    <div class="empty-ic">${icon(iconName)}</div>
    <h3>${esc(title)}</h3>
    <p>${text}</p>
    ${actionHtml}
  </div>`;
}

// sorted by due date ascending (no due last), stable by name
function sortByDue(list) {
  return [...list].sort((a, b) => {
    const da = a.due || "9999-99-99", db = b.due || "9999-99-99";
    if (da !== db) return da < db ? -1 : 1;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });
}

function renderTaskList() {
  const d = state.data;
  const sel = state.week;
  const q = state.search.trim().toLowerCase();
  const scope = d.tasks.filter((t) => weekOfTask(t) === sel);
  const matches = (t) => !q || (t.name || "").toLowerCase().includes(q) || (t.subject || "").toLowerCase().includes(q);

  const list = scope.filter((t) => {
    if (state.filter === "todo" && t.status === "Done") return false;
    if (state.filter === "done" && t.status !== "Done") return false;
    if (state.day && t.due !== state.day) return false;
    return matches(t);
  });

  let overdue = [];
  if (sel === d.currentWeek && !state.day && state.filter !== "done") {
    overdue = d.tasks.filter((t) => t.status !== "Done" && t.due && t.due < d.today && weekOfTask(t) < d.currentWeek && matches(t));
  }

  let html = "";
  if (overdue.length) {
    const expanded = state.showOverdue || !!q;
    html += `<section class="group overdue ${expanded ? "open" : ""}">
      <button type="button" class="overdue-head" data-action="toggle-overdue" aria-expanded="${expanded}">
        <span class="group-icon">${icon("alert")}</span>
        <span class="overdue-txt"><b>Carried over</b><small>${overdue.length} unfinished task${overdue.length === 1 ? "" : "s"} from earlier weeks</small></span>
        <span class="chev">${icon("chevron")}</span>
      </button>
      ${expanded ? `<div class="group-tasks">${sortByDue(overdue).map(taskRowHTML).join("")}</div>` : ""}
    </section>`;
  }

  for (const s of SUBJECTS) {
    const all = scope.filter((t) => subjectOf(t) === s.name && (!state.day || t.due === state.day));
    const groupList = list.filter((t) => subjectOf(t) === s.name);
    if (!groupList.length) continue;
    const done = all.filter((t) => t.status === "Done").length;
    const pct = all.length ? Math.round((100 * done) / all.length) : 0;
    html += `<section class="group" style="--c:${s.color}">
      <header class="group-head">
        <span class="group-icon">${icon(s.icon)}</span>
        <h2 class="group-name">${esc(s.name)}</h2>
        <span class="group-bar" aria-hidden="true"><span style="width:${pct}%"></span></span>
        <span class="group-count"><b>${done}</b>/${all.length}</span>
      </header>
      <div class="group-tasks">${sortByDue(groupList).map(taskRowHTML).join("")}</div>
    </section>`;
  }

  if (!html) {
    if (q) html = emptyState("search", "No matches", `Nothing matches “${esc(state.search)}” in this view.`, `<button type="button" class="ghost-btn" data-action="search-clear">Clear search</button>`);
    else if (state.day) html = emptyState("calendar", "Free day", `No tasks due on ${esc(fmtLong(state.day))}.`, `<button type="button" class="ghost-btn" data-action="clear-day">Show the whole week</button>`);
    else if (state.filter === "done") html = emptyState("check", "Nothing checked off yet", `Completed tasks for Week ${sel} will show up here.`);
    else if (state.filter === "todo") html = emptyState("spark", "All clear", "Every task in this view is done. Beautiful.");
    else html = emptyState("spark", "A blank page", `Week ${sel} has no tasks yet. Add one and it'll show up in Tasks.org too.`, `<button type="button" class="btn-primary sm" data-action="add-open">${icon("plus")} New task</button>`);
  }
  return html;
}

function renderToolbar(sel) {
  const d = state.data;
  const scope = d.tasks.filter((t) => weekOfTask(t) === sel && (!state.day || t.due === state.day));
  const done = scope.filter((t) => t.status === "Done").length;
  const counts = { all: scope.length, todo: scope.length - done, done };
  const f = state.filter;
  return `<div class="toolbar">
      <div class="seg" role="tablist" aria-label="Filter tasks">
        ${[["all", "All"], ["todo", "To do"], ["done", "Done"]].map(([k, l]) => `<button type="button" class="seg-btn ${f === k ? "active" : ""}" data-action="filter" data-filter="${k}" aria-pressed="${f === k}">${l}<span class="seg-count">${counts[k]}</span></button>`).join("")}
      </div>
      <label class="search">
        ${icon("search")}
        <input id="searchInput" type="search" placeholder="Search tasks…" value="${esc(state.search)}" autocomplete="off" spellcheck="false" aria-label="Search tasks">
        <span id="searchClear">${state.search ? `<button type="button" class="search-clear" data-action="search-clear" aria-label="Clear search">${icon("x")}</button>` : ""}</span>
      </label>
      <button type="button" class="btn-primary sm add-inline" data-action="add-open">${icon("plus")} New task</button>
    </div>
    ${state.day ? `<div class="day-note">Showing <b>${esc(fmtLong(state.day))}</b> only <button type="button" class="link-btn" data-action="clear-day">Clear day filter</button></div>` : ""}`;
}

function renderRail(wi) {
  const d = state.data;
  const tasks = d.tasks.filter((t) => weekOfTask(t) === wi.n);
  const rows = SUBJECTS.map((s) => {
    const list = tasks.filter((t) => subjectOf(t) === s.name);
    const done = list.filter((t) => t.status === "Done").length;
    const pct = list.length ? Math.round((100 * done) / list.length) : 0;
    return `<div class="rail-row" style="--c:${s.color}">
      <span class="rail-dot"></span>
      <div class="rail-info">
        <div class="rail-top"><span>${esc(s.name)}</span><span class="rail-count">${done}/${list.length}</span></div>
        <div class="rail-bar"><span style="width:${pct}%"></span></div>
      </div>
    </div>`;
  }).join("");
  return `<div class="card rail-card">
      <div class="card-head"><div><h3>Subject focus</h3><p class="card-sub">Week ${wi.n} · tasks completed</p></div></div>
      <div class="rail-rows">${rows}</div>
    </div>
    <div class="card rail-card">
      <div class="card-head"><div><h3>Week targets</h3><p class="card-sub">Yours to adjust in Progress</p></div></div>
      <div class="target-stat"><span>${icon("target")}</span><div><b>${wi.done} / ${wi.targetTasks}</b><small>tasks done</small></div></div>
      <div class="target-stat"><span>${icon("clock")}</span><div><b>${wi.mins} / ${wi.targetMin}</b><small>minutes logged</small></div></div>
      <button type="button" class="ghost-btn wide" data-action="tab" data-tabval="progress">View weekly progress ${icon("arrow")}</button>
    </div>`;
}

function renderWeekView() {
  const d = state.data;
  const weeks = computeWeeks();
  const maxWeek = weeks.length;
  const sel = Math.min(Math.max(1, state.week || d.currentWeek), maxWeek);
  state.week = sel;
  const wi = weeks.find((w) => w.n === sel) || weeks[0];
  const isCurrent = sel === d.currentWeek;
  const bounds = weekBounds(sel);
  const daysLeft = Math.max(0, 6 - Math.max(0, dayDiff(bounds.start, d.today)));

  let heroTitle, heroSub;
  if (isCurrent) {
    const hr = d.cairoHour ?? 9;
    const word = hr < 12 ? "morning" : hr < 17 ? "afternoon" : "evening";
    heroTitle = `Good <span class="grad">${word}</span>.`;
    if (wi.targetTasks > 0 && wi.done >= wi.targetTasks) heroSub = `Week ${sel} target cleared — ${wi.done} of ${wi.targetTasks} tasks done. Outstanding.`;
    else if (wi.done > 0) heroSub = `${wi.done} of ${wi.targetTasks} tasks done${wi.mins > 0 ? ` · ${fmtMin(wi.mins)} logged` : ""} · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left this week.`;
    else heroSub = `${daysLeft} day${daysLeft === 1 ? "" : "s"} left in Week ${sel}. ${wi.totalTasks} task${wi.totalTasks === 1 ? "" : "s"} on your board — pick one and begin.`;
  } else if (sel < d.currentWeek) {
    heroTitle = `Week ${sel} <span class="grad">recap</span>.`;
    heroSub = `${fmtRange(bounds.start, bounds.end)} · ${wi.done} of ${wi.targetTasks} tasks done · ${fmtMin(wi.mins)} logged.`;
  } else {
    heroTitle = `Week ${sel} <span class="grad">ahead</span>.`;
    heroSub = `${fmtRange(bounds.start, bounds.end)} · ${wi.totalTasks} task${wi.totalTasks === 1 ? "" : "s"} planned · target ${wi.targetTasks} tasks.`;
  }

  const ringT = wi.targetTasks > 0 ? Math.min(1, wi.done / wi.targetTasks) : 0;
  const ringM = wi.targetMin > 0 ? Math.min(1, wi.mins / wi.targetMin) : 0;

  return `<section class="hero">
      <div class="hero-top">
        <div class="hero-copy">
          <div class="eyebrow">
            <span class="pulse"></span> Week ${sel} <span class="sep">·</span> ${fmtRange(bounds.start, bounds.end)}
            ${isCurrent ? '<span class="badge-live">this week</span>' : '<button type="button" class="link-btn" data-action="goto-current">↩ back to this week</button>'}
          </div>
          <h1>${heroTitle}</h1>
          <p class="hero-sub">${esc(heroSub)}</p>
        </div>
        <div class="rings">
          ${ringHTML("Tasks", wi.done, wi.targetTasks, ringT, "gT")}
          ${ringHTML("Minutes", wi.mins, wi.targetMin, ringM, "gM")}
        </div>
      </div>
      <div class="days" role="group" aria-label="Days of the week">${dayStripHTML(sel)}</div>
    </section>
    <div class="layout">
      <div class="col-main">
        ${renderToolbar(sel)}
        <div id="task-list">${renderTaskList()}</div>
      </div>
      <aside class="rail">${renderRail(wi)}</aside>
    </div>
    <button type="button" class="fab" data-action="add-open" aria-label="New task">${icon("plus")}<span>New task</span></button>`;
}

function renderSkeleton() {
  return `<section class="hero sk" aria-hidden="true">
      <div class="sk-line w35"></div>
      <div class="sk-line w65 big"></div>
      <div class="sk-line w50"></div>
    </section>
    <div class="sk-card tall" aria-hidden="true"></div>`;
}

function renderErrorView() {
  return `<section class="card error-card">
      <div class="error-icon">${icon("alert")}</div>
      <h2>Can't load your planner</h2>
      <p class="error-msg">${esc(state.error || "Unknown error")}</p>
      <button type="button" class="btn-primary" data-action="retry">${icon("refresh")} Try again</button>
      <div class="setup-hint">
        <b>Checklist</b>
        <p>The UI reads credentials from <code>~/.config/opencode/medhq-ui.json</code> or environment variables (<code>NOTION_TOKEN</code>, <code>NOTION_DB</code>, <code>STATS_DB</code>). Make sure the server is running and the Notion integration is shared with the page.</p>
      </div>
    </section>`;
}

// ---------- progress view ----------
function weekPercents(w) {
  const tp = w.targetTasks > 0 ? Math.min(1.5, w.done / w.targetTasks) : null;
  const mp = w.targetMin > 0 ? Math.min(1.5, w.mins / w.targetMin) : null;
  let overall = 0;
  if (tp != null && mp != null) overall = (Math.min(1, tp) + Math.min(1, mp)) / 2;
  else if (tp != null) overall = Math.min(1, tp);
  else if (mp != null) overall = Math.min(1, mp);
  return {
    tasks: tp == null ? 0 : Math.min(100, Math.round(tp * 100)),
    mins: mp == null ? 0 : Math.min(100, Math.round(mp * 100)),
    overall: Math.round(overall * 100),
  };
}

function renderChart(weeks) {
  const metric = state.chartMetric;
  const valOf = (w) => (metric === "tasks" ? w.done : w.mins);
  const tgtOf = (w) => (metric === "tasks" ? w.targetTasks : w.targetMin);
  const max = Math.max(1, ...weeks.map(valOf), ...weeks.map(tgtOf));
  const cols = weeks.map((w) => {
    const v = valOf(w), t = tgtOf(w);
    const pct = Math.min(100, (100 * v) / max);
    const fillPct = v > 0 ? Math.max(pct, 4) : 0;
    const tPct = t > 0 ? Math.min(100, (100 * t) / max) : null;
    const valText = metric === "tasks" ? String(v) : compactMin(v);
    const tip = `Week ${w.n}: ${metric === "tasks" ? `${v} of ${t} tasks` : `${fmtMin(v)} of ${fmtMin(t)}`} (${fmtRange(w.start, w.end)})`;
    const active = w.n === state.data.currentWeek;
    return `<button type="button" class="chart-col ${active ? "active" : ""}" data-action="week-open" data-week="${w.n}" title="${esc(tip)}" aria-label="${esc(tip)} — open week">
      <span class="chart-track">
        ${tPct != null ? `<span class="chart-target" style="bottom:${tPct.toFixed(1)}%"></span>` : ""}
        ${v > 0 ? `<span class="chart-fill" style="height:calc(${fillPct.toFixed(1)}% - 4px)"></span>` : ""}
        <span class="chart-val ${v > 0 ? "" : "zero"}" style="bottom:${v > 0 ? `calc(${pct.toFixed(1)}% + 4px)` : "2px"}">${valText}</span>
      </span>
      <span class="chart-lab">W${w.n}</span>
    </button>`;
  }).join("");
  return `<div class="chart-cols" role="group" aria-label="Weekly ${metric} chart">${cols}</div>
    <div class="chart-legend">
      <span><i class="lg-dot"></i> ${metric === "tasks" ? "Tasks done" : "Minutes logged"}</span>
      <span><i class="lg-tick"></i> Target</span>
      <span class="spacer"></span>
      <div class="seg small" role="tablist" aria-label="Chart metric">
        <button type="button" class="seg-btn ${metric === "tasks" ? "active" : ""}" role="tab" aria-selected="${metric === "tasks"}" data-action="chart-metric" data-metric="tasks">Tasks</button>
        <button type="button" class="seg-btn ${metric === "minutes" ? "active" : ""}" role="tab" aria-selected="${metric === "minutes"}" data-action="chart-metric" data-metric="minutes">Minutes</button>
      </div>
    </div>`;
}

function renderWeekCard(w, currentWeek) {
  const p = weekPercents(w);
  const hasStat = !!w.statId;
  const isCurrent = w.n === currentWeek;
  const dis = hasStat ? "" : "disabled";
  return `<article class="week-card ${isCurrent ? "current" : ""}">
    <div class="wc-head">
      <div class="wc-title">
        <h4>Week ${w.n}</h4>
        ${isCurrent ? '<span class="badge-live">current</span>' : ""}
        <span class="wc-range">${fmtRange(w.start, w.end)}</span>
      </div>
      <button type="button" class="link-btn" data-action="week-open" data-week="${w.n}">Open ${icon("arrow")}</button>
    </div>
    <div class="wc-progress">
      <div class="wp-pct"><b>${p.overall}%</b><span>overall</span></div>
      <div class="wp-bars">
        <div class="wp-row">
          <span class="wp-lab">Tasks</span>
          <span class="bar" role="img" aria-label="${p.tasks}% of task target"><i style="width:${p.tasks}%"></i></span>
          <span class="wp-val">${w.done} / ${w.targetTasks}</span>
        </div>
        <div class="wp-row">
          <span class="wp-lab">Time</span>
          <span class="bar cy" role="img" aria-label="${p.mins}% of minutes target"><i style="width:${p.mins}%"></i></span>
          <span class="wp-val">${fmtMin(w.mins)} / ${fmtMin(w.targetMin)}</span>
        </div>
      </div>
    </div>
    <div class="wc-targets">
      <span class="wc-tlabel">Targets</span>
      <label class="t-input">${icon("check")} Tasks
        <input type="number" inputmode="numeric" min="0" max="999" step="1" value="${w.targetTasks}" data-target="tasks" data-stat-id="${w.statId || ""}" ${dis} aria-label="Week ${w.n} task target">
      </label>
      <label class="t-input">${icon("clock")} Minutes
        <input type="number" inputmode="numeric" min="0" max="100000" step="10" value="${w.targetMin}" data-target="minutes" data-stat-id="${w.statId || ""}" ${dis} aria-label="Week ${w.n} minutes target">
      </label>
      <span class="wc-hint">${hasStat ? "Auto-saves to Notion" : "Stats row appears after next sync"}</span>
    </div>
  </article>`;
}

function renderProgressView() {
  const d = state.data;
  const weeks = computeWeeks();
  const current = weeks.find((w) => w.n === d.currentWeek) || weeks[weeks.length - 1];
  const p = weekPercents(current);
  const totalDone = d.tasks.filter((t) => t.status === "Done").length;
  const totalMins = d.tasks.filter((t) => t.status === "Done").reduce((s, t) => s + (Number(t.time) || 0), 0);
  const bounds = weekBounds(current.n);
  const daysLeft = Math.max(0, 6 - Math.max(0, dayDiff(bounds.start, d.today)));
  // Current week first, then past weeks (newest first), then future weeks (soonest first)
  const curN = d.currentWeek;
  const weekOrder = [
    ...weeks.filter((w) => w.n === curN),
    ...weeks.filter((w) => w.n < curN).sort((a, b) => b.n - a.n),
    ...weeks.filter((w) => w.n > curN).sort((a, b) => a.n - b.n),
  ];

  return `<div class="page-head">
      <div>
        <h2>Progress</h2>
        <p>Week ${d.currentWeek} · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left · every number comes straight from your Notion stats.</p>
      </div>
      <button type="button" class="btn-primary sm add-inline" data-action="add-open">${icon("plus")} New task</button>
    </div>
    <div class="stack">
      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-ic">${icon("check")}</div>
          <div class="stat-val">${current.done}<small> / ${current.targetTasks}</small></div>
          <div class="stat-lab">Tasks done · Week ${current.n}</div>
          <div class="stat-sub">${p.tasks}% of the weekly target</div>
        </div>
        <div class="stat-card">
          <div class="stat-ic cy">${icon("clock")}</div>
          <div class="stat-val">${compactMin(current.mins)}<small> / ${compactMin(current.targetMin)}</small></div>
          <div class="stat-lab">Time logged · Week ${current.n}</div>
          <div class="stat-sub">${p.mins}% of the minutes target</div>
        </div>
        <div class="stat-card">
          <div class="stat-ic pu">${icon("chart")}</div>
          <div class="stat-val">${totalDone}<small> / ${d.tasks.length}</small></div>
          <div class="stat-lab">Planner completed</div>
          <div class="stat-sub">${fmtMin(totalMins)} logged all-time · ${weeks.length} week${weeks.length === 1 ? "" : "s"}</div>
        </div>
      </div>

      <section class="card chart-card">
        <div class="card-head">
          <div>
            <h3>Weekly trend</h3>
            <p class="card-sub">${state.chartMetric === "tasks" ? "Tasks completed per week" : "Minutes logged on completed tasks"} vs. target</p>
          </div>
        </div>
        ${renderChart(weeks)}
      </section>

      <section class="card">
        <div class="card-head">
          <div>
            <h3>Week by week</h3>
            <p class="card-sub">Edit targets inline — they save to the Weekly Stats database</p>
          </div>
        </div>
        <div class="weeks-list" style="margin-top:16px">
          ${weekOrder.map((w) => renderWeekCard(w, d.currentWeek)).join("")}
        </div>
      </section>

      <div class="note-card">
        ${icon("info")}
        <div><b>How this stays in sync.</b> Checking a task here updates Notion; the sync engine mirrors it to Tasks.org within ~5 minutes. Minutes count toward a week only when that task is marked done. Weeks run Saturday → Friday (Africa/Cairo), and the next week's tasks spawn automatically every Saturday.</div>
      </div>
    </div>`;
}

// ---------- add-task sheet ----------
function modalHTML() {
  const draft = state.draft;
  const subjChoices = SUBJECTS.map((s) => {
    const active = draft.subject === s.name;
    return `<button type="button" class="choice ${active ? "active" : ""}" style="--c:${s.color}" data-action="choose" data-group="subject" data-value="${esc(s.name)}" aria-pressed="${active}">${icon(s.icon)}${esc(s.short)}</button>`;
  }).join("");
  const prioChoices = [["", "None"], ["High", "High"], ["Medium", "Medium"], ["Low", "Low"]].map(([v, l]) => {
    const active = (draft.priority || "") === v;
    return `<button type="button" class="choice prio ${v.toLowerCase()} ${active ? "active" : ""}" ${v ? "" : 'style="--c:#8ea2c4"'} data-action="choose" data-group="priority" data-value="${v}" aria-pressed="${active}">${v ? '<span class="prio-dot"></span>' : ""}${l}</button>`;
  }).join("");
  return `<div class="modal-backdrop" data-action="modal-backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
      <div class="modal-grab" aria-hidden="true"></div>
      <div class="modal-head">
        <div>
          <h3 id="modalTitle">New task</h3>
          <p>Saved to Notion, then mirrored to Tasks.org automatically.</p>
        </div>
        <button type="button" class="icon-btn" data-action="modal-close" aria-label="Close">${icon("x")}</button>
      </div>
      <form id="addForm" novalidate>
        <label class="field">
          <span class="field-label">Task name</span>
          <input name="name" type="text" maxlength="200" placeholder="e.g. Review pediatric milestones" autocomplete="off" required>
        </label>
        <div class="field">
          <span class="field-label">Subject</span>
          <div class="choices" data-group="subject">${subjChoices}</div>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Due date</span>
            <input name="due" type="date" value="${esc(draft.due)}" required>
          </label>
          <div class="field">
            <span class="field-label">Priority <small>optional</small></span>
            <div class="choices" data-group="priority">${prioChoices}</div>
          </div>
        </div>
        <p class="form-error" id="formError" hidden></p>
        <div class="modal-actions">
          <button type="button" class="ghost-btn" data-action="modal-close">Cancel</button>
          <button type="submit" class="btn-primary">${icon("plus")} Add task</button>
        </div>
        <p class="form-hint">${icon("info")} Appears in Tasks.org after the next sync (triggered right away).</p>
      </form>
    </div>
  </div>`;
}

function renderOverlay() {
  const root = document.getElementById("overlay");
  if (!root) return;
  if (!state.modal) {
    root.innerHTML = "";
    document.body.classList.remove("modal-open");
    return;
  }
  document.body.classList.add("modal-open");
  root.innerHTML = modalHTML();
}

function openAddModal() {
  const d = state.data;
  if (!d) return;
  let due = d.today;
  if (state.tab === "week" && state.week && state.week !== d.currentWeek) {
    const b = weekBounds(state.week);
    due = state.day || (d.today >= b.start && d.today <= b.end ? d.today : b.start);
  } else if (state.day) {
    due = state.day;
  }
  state.modal = { type: "add" };
  state.draft = { subject: null, priority: null, due };
  renderOverlay();
  requestAnimationFrame(() => {
    const el = document.querySelector('#addForm input[name="name"]');
    if (el) el.focus();
  });
}

function closeModal() {
  if (!state.modal) return;
  state.modal = null;
  renderOverlay();
}

async function submitAdd(form) {
  const errEl = form.querySelector("#formError");
  const fail = (msg) => { if (errEl) { errEl.textContent = msg; errEl.hidden = false; } };
  const name = form.elements.name.value.trim();
  const due = form.elements.due.value || state.data.today;
  const subject = state.draft.subject;
  const priority = state.draft.priority || null;
  if (!name) return fail("Give the task a name.");
  if (!subject) return fail("Pick a subject so it lands in the right list.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return fail("Pick a valid due date.");
  if (errEl) errEl.hidden = true;
  const btn = form.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    const { task } = await api("POST", "/api/tasks", { name, subject, due, priority });
    state.data.tasks.push(task);
    state.modal = null;
    renderOverlay();
    state.tab = "week";
    state.week = weekOfTask(task);
    state.day = null;
    state.filter = "all";
    state.search = "";
    state.timeEdit = null;
    render();
    toast("Task added — syncing to Tasks.org…");
    api("POST", "/api/sync")
      .then(() => { setTimeout(() => load(true), 5000); setTimeout(() => load(true), 16000); })
      .catch(() => { /* the 5-minute cron will pick it up */ });
  } catch (err) {
    if (btn) btn.disabled = false;
    fail(err.message);
  }
}

// ---------- mutations ----------
const findTask = (id) => state.data && state.data.tasks.find((t) => t.id === id);
const shortName = (s) => { s = String(s || "Task"); return s.length > 44 ? s.slice(0, 42).trimEnd() + "…" : s; };

async function toggleTask(id) {
  const t = findTask(id);
  if (!t || t.saving) return;
  const prev = { status: t.status, doneOn: t.doneOn };
  const nextStatus = t.status === "Done" ? "Not started" : "Done";
  t.saving = true;
  t.status = nextStatus;
  t.doneOn = nextStatus === "Done" ? state.data.today : null;
  render();
  try {
    const { task } = await api("PATCH", `/api/tasks/${encodeURIComponent(id)}`, { status: nextStatus });
    Object.assign(t, task);
    delete t.saving;
    render();
    if (nextStatus === "Done") toast(`Done — “${shortName(t.name)}”`);
  } catch (err) {
    Object.assign(t, prev);
    delete t.saving;
    render();
    toast(err.message, "error");
  }
}

async function addTime(id, delta) {
  const t = findTask(id);
  if (!t || t.timeBusy) return;
  const prev = Number(t.time) || 0;
  const next = Math.max(0, Math.min(1440, prev + delta));
  if (next === prev) return;
  t.timeBusy = true;
  t.time = next;
  render();
  try {
    const { task } = await api("PATCH", `/api/tasks/${encodeURIComponent(id)}`, { time: next });
    Object.assign(t, task);
  } catch (err) {
    t.time = prev;
    toast(err.message, "error");
  } finally {
    delete t.timeBusy;
    render();
  }
}

async function setTime(id, raw) {
  const t = findTask(id);
  if (!t) return;
  const n = Number(raw);
  if (raw === "" || !Number.isInteger(n) || n < 0 || n > 1440) {
    toast("Enter whole minutes between 0 and 1440.", "error");
    return;
  }
  if (n === (Number(t.time) || 0)) return;
  const prev = Number(t.time) || 0;
  t.time = n;
  render();
  try {
    const { task } = await api("PATCH", `/api/tasks/${encodeURIComponent(id)}`, { time: n });
    Object.assign(t, task);
    render();
    toast(`Saved ${fmtMin(n)}`);
  } catch (err) {
    t.time = prev;
    render();
    toast(err.message, "error");
  }
}

async function saveTarget(statId, field, raw) {
  const stat = state.data && state.data.stats.find((s) => s.id === statId);
  if (!stat) { render(); return; }
  const n = Number(raw);
  const isTasks = field === "targetTasks";
  const max = isTasks ? 999 : 100000;
  if (raw === "" || !Number.isInteger(n) || n < 0 || n > max) {
    toast(isTasks ? "Task target must be a whole number from 0 to 999." : "Minutes target must be a whole number from 0 to 100000.", "error");
    render();
    return;
  }
  if (n === stat[field]) return;
  const prev = stat[field];
  stat[field] = n;
  render();
  try {
    const { stat: updated } = await api("PATCH", `/api/stats/${encodeURIComponent(statId)}`, { [field]: n });
    stat[field] = updated[field];
    render();
    toast("Target saved.");
  } catch (err) {
    stat[field] = prev;
    render();
    toast(err.message, "error");
  }
}

// ---------- click handling ----------
document.addEventListener("click", (e) => {
  const el = e.target.closest ? e.target.closest("[data-action]") : null;
  if (!el) return;
  const action = el.dataset.action;

  if (action === "modal-backdrop") { if (e.target === el) closeModal(); return; }
  if (action === "modal-close") { closeModal(); return; }
  if (action === "add-open") { openAddModal(); return; }
  if (action === "choose") {
    const group = el.dataset.group;
    const value = el.dataset.value || null;
    const wrap = el.parentElement;
    if (wrap) wrap.querySelectorAll(".choice").forEach((c) => {
      const on = c === el;
      c.classList.toggle("active", on);
      c.setAttribute("aria-pressed", on ? "true" : "false");
    });
    if (state.draft) state.draft[group] = value;
    const errEl = document.getElementById("formError");
    if (errEl) errEl.hidden = true;
    return;
  }
  if (action === "retry") { load(); return; }

  if (!state.data) return;

  if (action === "tab") {
    const tab = el.dataset.tabval;
    if (tab === state.tab) return;
    state.tab = tab;
    state.timeEdit = null;
    render();
    window.scrollTo({ top: 0 });
  } else if (action === "day") {
    state.day = state.day === el.dataset.day ? null : el.dataset.day;
    render();
  } else if (action === "clear-day") {
    state.day = null;
    render();
  } else if (action === "filter") {
    state.filter = el.dataset.filter;
    render();
  } else if (action === "search-clear") {
    state.search = "";
    render();
    const inp = document.getElementById("searchInput");
    if (inp) inp.focus();
  } else if (action === "toggle-overdue") {
    state.showOverdue = !state.showOverdue;
    render();
  } else if (action === "toggle") {
    if (el.disabled) return;
    toggleTask(el.dataset.id);
  } else if (action === "time-edit") {
    const id = el.dataset.id;
    state.timeEdit = state.timeEdit === id ? null : id;
    render();
  } else if (action === "time-close") {
    state.timeEdit = null;
    render();
  } else if (action === "time-add") {
    addTime(el.dataset.id, Number(el.dataset.add) || 0);
  } else if (action === "time-set") {
    const id = el.dataset.id;
    const inp = document.querySelector(`[data-time-input="${id}"]`);
    if (inp) setTime(id, inp.value);
  } else if (action === "goto-current") {
    state.week = state.data.currentWeek;
    state.day = null;
    state.filter = "all";
    render();
  } else if (action === "chart-metric") {
    state.chartMetric = el.dataset.metric === "minutes" ? "minutes" : "tasks";
    render();
  } else if (action === "week-open") {
    state.tab = "week";
    state.week = Number(el.dataset.week) || state.data.currentWeek;
    state.day = null;
    state.timeEdit = null;
    render();
    window.scrollTo({ top: 0 });
  }
});

// search typing — updates only the list so the input keeps focus
document.addEventListener("input", (e) => {
  const el = e.target;
  if (el && el.id === "searchInput") {
    state.search = el.value;
    const list = document.getElementById("task-list");
    if (list) list.innerHTML = renderTaskList();
    const sc = document.getElementById("searchClear");
    if (sc) sc.innerHTML = state.search ? `<button type="button" class="search-clear" data-action="search-clear" aria-label="Clear search">${icon("x")}</button>` : "";
  }
});

// target inputs
document.addEventListener("change", (e) => {
  const el = e.target;
  if (el && el.matches && el.matches("[data-target]")) {
    const statId = el.dataset.statId;
    if (!statId) { render(); return; }
    const field = el.dataset.target === "minutes" ? "targetMin" : "targetTasks";
    saveTarget(statId, field, el.value);
  }
});

// form submit
document.addEventListener("submit", (e) => {
  if (e.target && e.target.id === "addForm") {
    e.preventDefault();
    submitAdd(e.target);
  }
});

// keyboard
document.addEventListener("keydown", (e) => {
  const t = e.target;
  const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
  if (e.key === "Escape") {
    if (state.modal) { closeModal(); return; }
    if (state.timeEdit) { state.timeEdit = null; render(); return; }
    if (state.day) { state.day = null; render(); return; }
  }
  if (e.key === "Enter" && t && t.matches && t.matches("[data-time-input]")) {
    e.preventDefault();
    setTime(t.dataset.timeInput, t.value);
    return;
  }
  if (!typing && !state.modal && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (e.key === "n" || e.key === "N") {
      e.preventDefault();
      openAddModal();
    } else if (e.key === "/" && state.tab === "week") {
      const inp = document.getElementById("searchInput");
      if (inp) { e.preventDefault(); inp.focus(); }
    }
  }
});

// ---------- render / load ----------
function render() {
  renderChrome();
  const app = document.getElementById("app");
  if (app) {
    if (state.loading && !state.data) app.innerHTML = renderSkeleton();
    else if (state.error && !state.data) app.innerHTML = renderErrorView();
    else if (state.data) app.innerHTML = state.tab === "progress" ? renderProgressView() : renderWeekView();
  }
  schedulePoll();
}

let refreshTimer = null;
async function load(silent = false) {
  if (!silent) {
    state.loading = true;
    state.error = null;
    render();
  }
  try {
    const data = await api("GET", "/api/overview");
    state.data = data;
    state.loading = false;
    state.error = null;
    state.lastFetch = Date.now();
    if (state.week == null) state.week = data.currentWeek;
    if (state.week > computeMaxWeek()) state.week = data.currentWeek;
    render();
  } catch (err) {
    state.loading = false;
    if (silent && state.data) {
      console.warn("refresh failed:", err.message);
    } else {
      state.error = err.message;
      render();
    }
  }
}

// sync chip
(function bindSync() {
  const chip = document.getElementById("syncChip");
  if (!chip) return;
  chip.addEventListener("click", async () => {
    if (state.syncing) return;
    state.syncing = true;
    renderChrome();
    try {
      await api("POST", "/api/sync");
      toast("Sync triggered — Tasks.org updates in a few seconds.", "info");
      setTimeout(() => { state.syncing = false; load(true); }, 7000);
      setTimeout(() => { if (!state.modal) load(true); }, 18000);
    } catch (err) {
      state.syncing = false;
      renderChrome();
      toast(err.message, "error");
    }
  });
})();

// poll while a workflow run is active
let pollTimer = null;
function schedulePoll() {
  if (pollTimer) return;
  pollTimer = setTimeout(() => { pollTimer = null; if (!state.modal) load(true); }, 6000);
}

function init() {
  load();
  refreshTimer = setInterval(() => {
    if (state.modal || state.timeEdit || state.syncing || document.hidden) return;
    if (!state.data) return;
    const ae = document.activeElement;
    if (ae && (ae.id === "searchInput" || (ae.matches && ae.matches("[data-time-input], .field input")))) return;
    load(true);
  }, 60000);
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();

