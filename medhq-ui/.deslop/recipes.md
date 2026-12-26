# Project recipes — MedHQ UI

The ruler for the daylight ledger built on 2026-12-26. Values match `public/styles.css`; if the CSS changes, update this file.

## Palette

```css
--bg: #f2f5f8;          /* cool light canvas */
--surface: #ffffff;     /* card, modal, bars */
--well: #f5f7fa;        /* inset, chart tracks, day tiles, time editor */
--line: #dce3ea;        /* card borders and dividers */
--line-soft: #e9eef3;   /* quiet row dividers */
--line-strong: #c3cfdb; /* inputs and secondary buttons */
--ink: #132033;         /* primary text and numbers */
--ink-2: #43536a;       /* labels, body copy */
--ink-3: #5b6b7f;       /* secondary/meta text (AA on canvas and white) */
--accent: #1d4ed8;      /* cobalt: tasks, primary actions, links */
--accent-ink: #173ea8;  /* hover/pressed primary */
--accent-soft: #eaf0ff; /* selected/active tint */
--accent-line: #b9c9f5; /* active border */
--teal: #0f6b63;        /* minutes metric and time bars */
--teal-soft: #e6f4f2;   /* active minutes tint */
--success: #166534;     /* done, synced, low priority */
--success-soft: #e9f5ee;
--danger: #b42318;      /* overdue/error/high priority */
--danger-soft: #fdf0ee;
--danger-line: #efc4bf;
--warn: #8a4b08;        /* medium priority/overdue banner */
--warn-soft: #fff8eb;
--warn-line: #e8d2a6;
```

Subject colours (muted, always paired with text or a count):

```css
Pediatrics #b45309 · Ophthalmology #1d6fb8 · Other Medical Subjects #6d4aa6 · Hospital Duties #0f766e · Personal #be185d
```

## Fonts

- Title/number: system sans, 700; numeric values `tabular-nums`.
- Text/labels/controls: system sans, 400–600.
- Sizes: page/week title `clamp(24px, 3.2vw, 32px)`; page heading `clamp(22px, 3vw, 26px)`; card heading `15px`; body `13.5–14px`; labels `12–12.5px`; meta `11.5–12px`. No uppercase conversion.

## Surfaces

One card surface (white, 1px cool-grey border, 12px radius); one well surface for insets and tracks (light grey, 4–8px radius). Shadow is reserved for layers that actually float above content: modal sheet and toasts. No shadow on ordinary cards, rows or buttons.

```css
.card {
  background: #ffffff;
  border: 1px solid #dce3ea;
  border-radius: 12px;
  padding: 18px 20px;
}
.hero {
  background: #ffffff;
  border: 1px solid #dce3ea;
  border-radius: 14px;
  padding: 20px 24px 18px;
}
```

Finish dose: **light / flat**. Depth comes from hairline borders and the canvas/white contrast. No totals gradient, no glow, no texture.

## Components

- **Top bar:** white bar with 1px bottom border; brand (solid cobalt square + pulse), text tabs on desktop, sync status button (`8px` radius, border, state dot and text), bottom tab bar on mobile.
- **Week hero:** factual `Week N` + state text (`Current week`/`Past week`/`Upcoming week`) + optional link back; one line of range/count facts; two stacked-label **linear meters** (tasks = cobalt, minutes = teal); 7 equal day tiles under it.
- **Linear meter:** label + bold `value target` line + 6px track with 6px fill. Replaces circular rings.
- **Day tile:** light well, weekday + date + up to three 4px dots (green = done, grey = pending). Active filter = solid cobalt fill, white text. Today = cobalt border.
- **Toolbar:** segmented filter (All/To do/Done with counts), search field with icon, primary **New task** button. On mobile the filter and New task share row 1 and search takes row 2; on desktop all three sit on one row.
- **Task group:** white bordered card with coloured dot, subject name, thin subject progress bar, `done/total` count; rows divided by a soft line.
- **Task row:** square 20px checkbox, title, inline metadata (priority/status/due/done-on with small icon), `Log time` bordered button. One checkbox action per row.
- **Time editor:** light well under the task row, 4 quick-add buttons, numeric total input + Save, one-line rule, Done link.
- **Carried over group:** warm-tinted bordered card with alert icon, count and chevron; expands to the same task rows.
- **Progress stat band:** one white card split into 3 cells by hairlines (mobile stacked; desktop 3 columns); no icon tiles.
- **Chart:** horizontal row of column buttons on light tracks, 1px target tick with headroom above the tallest bar, values at the bar end or bottom, legend text with a small swatch, Tasks/Minutes segmented toggle. Cobalt for tasks, teal for minutes.
- **Week card:** current/past/upcoming week summary with overall %, task/time linear bars, inline target inputs and a plain `Current` tag (no pill).
- **Modal / bottom sheet:** white sheet with header, close icon button, labelled fields, dot-prefixed subject choices, 2×2 priority grid on desktop, Cancel/Add task actions. No fake drag handle.
- **Toast:** white floating notice with state icon and left-aligned text; shadow only here and on the modal.
- **Empty/error states:** plain bordered card, one icon, short factual title and sentence, single action.

## Local rules

- Spacing scale: 4, 8, 12, 14, 16, 18, 20, 24, 32, 36 px.
- Radii: controls 6–8px, cards 12px, hero/modals 14px; inner radius smaller than outer.
- Type weight: at most two weights per screen region; hierarchy by size/weight, not colour + uppercase.
- Colour semantics: cobalt = tasks/primary/navigation; teal = minutes; semantic red/amber/green only for state; subject colours only on dots/bars.
- Copy: sentence case, factual, no exclamation marks or cheerleading. Do not expose database/vendor plumbing unless it helps the user act.
- Loading: static block skeleton (no shimmer, no pulse). Motion only for real state changes: modal entry, bar width transitions, sync spinner while a run is active, 150ms hover/focus transitions.
- Focus: 2px cobalt outline with 2px offset on all interactive controls.
- Contrast: ink/ink-2/ink-3 and all state colours are AA on canvas and white; body copy never lighter than `--ink-3`.
- No FAB. One primary add action per view (toolbar on This week, page head on Progress); the two are separate tabs so never visible together.
