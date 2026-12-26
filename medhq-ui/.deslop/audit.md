# De-slop audit — MedHQ UI

Run date: 2026-12-26. Mode: Screen/Flow (Week + Progress + New task sheet are one small app). Direction: de-slop an existing screen. Because the request was to apply the skill directly, the skill's Stop questions (1–5) were not answered live; decisions are recorded as provisional in `profile.md` and `taste.md`. The outside look WAS run with fresh subagents that saw only screenshots.

## Before: signals found in the old UI (commit b480549)

1. **Dark neon "Study OS" theme** — `public/styles.css` used `#070d19` canvas, blue/purple radial `.aurora` blobs, gradient text (`.grad`), gradient buttons, glow shadows, and almost every surface with `backdrop-filter`/gradient borders.
2. **Circular rings** — `ringHTML()` built gradient-stroked SVG rings (`gT`/`gM`) for tasks and minutes; `.ring`/`.ring-wrap`/`.ring-label` in CSS, with uppercase labels.
3. **Uppercase micro-labels** — `.eyebrow`, `.brand-sub` (`Study OS`), `.ring-label`, `.day .dow`, `.badge-live` all used `text-transform: uppercase` with 0.1–0.18em tracking.
4. **Greeting and cheerleading copy** — hero rendered `Good morning/afternoon/evening.` and lines like "pick one and begin", "Outstanding", "Beautiful.", "Week N recap/ahead"; `<title>` was `MedHQ — Study OS`.
5. **Icon tiles** — stat cards had `.stat-ic` tinted squares; empty "all clear" used a sparkle icon; subject choices used subject icons inside choices.
6. **Pills for everything** — `border-radius: 999px` on chips, tabs, search, day tiles, toast, time chips and button pills.
7. **Decorative motion** — `pulse`, `ping` and shimmer/pulse loops on sync dot, preview dot, saving checkbox, skeleton; `animateRings` count-up on load.
8. **Floating action button** — `.fab` fixed bottom-right on mobile covered task rows (confirmed in mobile screenshots); desktop duplicated add action.
9. **Duplicate data/actions** — side rail repeated "Week targets" numbers already in hero and linked to Progress while the top tab already did; modal repeated sync explanation in subtitle and footnote; modal had a fake drag handle.
10. **Implementation detail in copy** — "every number comes straight from your Notion stats", "save to the Notion Weekly Stats database", "Notion ↔ Tasks.org" in plain UI labels.

## After: fixes applied

| Signal | Fix |
| --- | --- |
| Dark neon/glass theme | Replaced with flat daylight ledger: `#f2f5f8` canvas, white `#fff` cards with `#dce3ea` borders, solid cobalt `#1d4ed8` (tasks/actions) and deep teal `#0f6b63` (minutes). No gradients, no `backdrop-filter`, no glows. |
| Rings | Replaced with linear meters in the hero (`meterHTML`) and bars in week cards; target tick moved with 15% headroom above the peak. |
| Uppercase micro-labels | All labels sentence case; no `text-transform: uppercase` anywhere. |
| Filler copy | Hero is factual `Week 5`, state text, range/days/assigned count. Empty states and titles are factual. Title is `MedHQ · Study planner`. |
| Icon tiles/sparkles | Removed stat icon tiles, subject icons and sparkle glyph; subject colour is a flat dot. Own 24px SVG set kept for functional icons only. |
| Pills | Pills removed for ordinary labels; chips are plain inline metadata or 6–8px controls; `current` is plain text. |
| Decorative motion | Removed ring count-up, pulse, ping and shimmer; static skeleton; spinner only for an active sync; transitions limited to real state changes. |
| FAB overlap | Removed FAB markup/CSS. Mobile toolbar row 1 has filters + New task; search is row 2. Desktop keeps toolbar/page-head button. Bottom padding reduced with no hidden content. |
| Duplicates | Removed second side-rail card ("Week targets" + repeated progress link). Modal kept one sync sentence in the header and dropped the footer repeat; drag handle removed; priority choices arranged 2×2 on desktop. |
| Vendor detail | "Targets save automatically"; "Auto-saved"; "Available after next sync"; stat sub is "Across N weeks"; modal says "Saved to Notion, then mirrored to Tasks.org." (one place). |

## Second check (after implementation)

- No gradients, `backdrop-filter`, uppercase text-transform, or pulse/ping/shimmer in `public/styles.css` / `public/app.js` / `public/index.html`.
- 0 rings, 0 stat icon tiles, 0 FAB elements in the rendered DOM.
- All text contrast pairs checked AA+ (ink `#132033` 15:1, ink-2 `#43536a` 7.2:1, ink-3 `#5b6b7f` ~5:1 on canvas, accent `#1d4ed8` ~6.7:1 on white, teal `#0f6b63` ~6.4:1 on white).
- Radii on scale; shadow only floating modal/toast; mobile/desktop no horizontal overflow; week and progress states covered.

## Outside look (fresh subagents, no context, screenshots only)

Three independent reviewers saw small blurred + sharp mobile/desktop screenshots of This week, Progress and the New task sheet. Findings acted on without adding product features:

1. **FAB covered the third task on mobile** (This week reviewer) → removed FAB, moved New task into the toolbar; added bottom padding for tab bar only.
2. **Competing denominators (`41 assigned` vs `0 / 15`)** → meter values read `0 / 15 target` and `0m / 10h target`; hero sub keeps `41 tasks assigned`.
3. **Repeated target card / repeated action on desktop** → removed the second rail card; desktop uses the top Progress tab.
4. **Modal priority choices looked ragged on desktop; modal copy repeated sync note; fake drag handle** → 2×2 priority grid, single sync line in header, drag handle removed.
5. **Chart target tick clipped at top / dead space; chart bars too thin on desktop** → added 15% scale headroom and widened track max-width to 44px.
6. **Implementation-detail copy in Progress** → "Target changes save automatically", "Auto-saved", "Available after next sync", simplified planner-completed sub to "Across N weeks".

Not changed (would add product decisions/new function, needs user approval): hiding old chart weeks on mobile, reworking the counting model, removing week-by-week bars, changing the carried-over interaction. Recorded for a future pass.

## Verification

- `node --check public/app.js` and `node --check mcp-server.js` pass.
- CDP smoke run against live data (Week 5, 181 tasks, 11 weeks, 41 current-week tasks): 38 checks pass, 0 fail, 0 JS errors; screenshots refreshed in `docs/`.
- API validation suite from the prior pass unaffected; server restarted with new `HttpError` export; MCP unit test 16/16 and live MCP read/same-value write/trigger_sync 5/5 passed.
