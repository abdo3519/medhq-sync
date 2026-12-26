# Project profile — MedHQ UI

> Provisional. Filled during an autonomous de-slop pass on 2026-12-26 without a live interview because the request was to install the skill and apply it directly. Items marked *inferred* should be confirmed by the user before treating them as locked.

## Product language

English. Interface copy lives in `medhq-ui/public/` and is written in English, matching the existing dashboard and README. (*inferred*)

## Output target

The project's own code: zero-dependency Node HTTP server (`server.js`) + static vanilla JS/CSS in `medhq-ui/public/`, plus the stdio MCP server (`mcp-server.js`). No build step, no framework, no CDN, no web fonts.

## Fonts

System sans stack only: `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`. No display font or web font request. Bold (700) for page titles, week titles and metric values; semi-bold (600) for controls and labels; regular (400/500) for reading text. Numbers use `font-variant-numeric: tabular-nums`.

## Icons

Own inline SVG, 24×24 grid, 2px stroke, round caps and joins, `currentColor`. Icons are bare glyphs in the text colour where they help recognition (check, clock, calendar, search, plus, arrow, info, alert, refresh); no icon library and no tinted icon tiles. The brand mark is the one exception: a white pulse inside a solid cobalt square, used as the app identity.

## Illustration

None. Progress and state are expressed with linear meters, bars, dots and text. No decorative illustrations, blobs, sparkles or mascots.

## Starting vetoes

- Dark neon "Study OS" look, blue-purple gradient text, radial aurora blobs.
- Glassmorphism / `backdrop-filter` blur without a functional layer behind it.
- Glow shadows on every button and card; one shadow recipe only for floating layers.
- Circular SVG progress rings and gradient ring strokes.
- Icon tiles / tinted rounded squares around stat icons or subject icons.
- Uppercase eyebrow micro-labels with wide letter-spacing.
- Pill-shaped chips (`999px`) used for ordinary labels that are not state or filters.
- Generic AI icons (sparkles, wand) as empty-state or function icons.
- Filler greetings ("Good evening") and cheerleading copy in place of data.
- Fake affordances (for example a drag handle that cannot be dragged).
- Decorative looping animations (pulse, ping, shimmer) unrelated to loading.
- Floating action buttons that cover task content.
- Repeated equivalent actions or numbers on the same screen.
- Vendor/database implementation detail in ordinary user-facing copy.
