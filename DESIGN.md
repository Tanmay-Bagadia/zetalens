# ZetaLens Design System

ZetaLens is a Swiss quantitative arithmetic notebook paired with a Monkeytype-caliber focus surface. Every visual element earns its place by reducing distraction during a run or making post-run diagnostics scannable at a glance.

## First-Pass Design Review & Refinement

- **Subject & audience:** Competitive mental math learners and quant trading candidates practicing fast arithmetic under clock pressure.
- **Avoided generic tells:** No marketing hero, no sidebar shell, no boxed KPI card walls, no purple/neon gradients, no glassmorphism, no floating blobs, no emoji icons, no rainbow or 3D charts, no tracked ALL-CAPS eyebrow labels, no middle-dot meta strings (`A · B · C`), no `WORD — fragment` headers, and no decorative `→` appended to buttons.
- **Refinement made against the brief:** The brief specifies exact Warm Paper (`#F7F5F0`), Matte Charcoal (`#111214`), Forest Green (`#1F6E4A`), Terracotta (`#B83B2A`), and Muted Amber (`#B07D1A`). Checking WCAG contrast showed that `#B07D1A` on `#F7F5F0` is `3.33:1` and raw `#1F6E4A` / `#B83B2A` on `#111214` are `3.02:1` / `3.30:1`. Light mode keeps the brief's exact hexes for fills/borders/indicators with `#8A6010` (`5.12:1`) for small amber text; dark mode pairs matching accessible text tints (`#4BAE7E`, `#E06D5D`, `#D8A344`, all `>= 5.8:1`) with the exact brief hues reserved for hairline indicator ticks and swatches.
- **Single memorable element:** The centered equation and borderless hairline input floating in calm Warm Paper or Matte Charcoal whitespace once Focus Mode engages. Everything around it stays quiet.

## Color Tokens (`src/styles/tokens.css`)

| Token | Light (Default) | Dark | Purpose |
| --- | --- | --- | --- |
| `--bg` | `#F7F5F0` | `#111214` | Primary Warm Paper / Matte Charcoal canvas |
| `--surface` | `#FFFFFF` | `#181A1E` | Tables, Methods drawer, popover surfaces |
| `--surface-subtle` | `#F1EFE9` | `#1F2227` | Active pill fill, row hover, table header tint |
| `--ink` | `#111214` | `#F2F0EB` | Primary text, equations, active nav (`17.2:1` / `16.5:1`) |
| `--ink-muted` | `#5A5D66` | `#8E929B` | Secondary labels, timer caption, hints (`6.0:1` / `6.0:1`) |
| `--hairline` | `rgba(17, 18, 20, 0.10)` | `rgba(255, 255, 255, 0.09)` | `1px solid` rules, borders, dividers |
| `--hairline-strong` | `rgba(17, 18, 20, 0.22)` | `rgba(255, 255, 255, 0.20)` | Focused input baseline, active controls |
| `--good` | `#1F6E4A` | `#1F6E4A` | Indicator dot/bar for faster than par / correct |
| `--good-text` | `#1F6E4A` (`5.69:1`) | `#4BAE7E` (`6.83:1`) | Readable text for negative delta vs par / correct |
| `--bad` | `#B83B2A` | `#B83B2A` | Indicator dot/bar for stall / mistake / wrong |
| `--bad-text` | `#B83B2A` (`5.21:1`) | `#E06D5D` (`5.81:1`) | Readable text for stalls, mistakes, timeouts |
| `--warn` | `#B07D1A` | `#B07D1A` | Indicator dot/bar for caution / near threshold |
| `--warn-text` | `#8A6010` (`5.12:1`) | `#D8A344` (`8.25:1`) | Readable text for caution badges / slight slowdowns |

- Zero drop shadows on layout containers; drawer elevation uses a crisp `1px solid var(--hairline-strong)` left edge plus a subtle neutral scrim (`rgba(17, 18, 20, 0.28)` light / `rgba(0, 0, 0, 0.52)` dark).
- Heatmap scale uses 5 monochrome-to-accent translucent washes only (`transparent` for no data, neutral tint near par, escalating subtle terracotta wash above par, subtle forest tint faster than par) with exact tabular ms in every cell.

## Typography Scale

- **UI sans:** `"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` (weights `400`, `500`, `600`)
- **Data & math mono:** `"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace` (weights `400`, `500`, `600`)
- **Numeric rule:** `font-variant-numeric: tabular-nums;` applied globally to equations, timers, scores, heatmap cells, sparkline axes, and every table numeric column.
- **Glyph rule:** Always render mathematical Unicode `−` (U+2212), `×` (U+00D7), `÷` (U+00F7).
- **Casing & prose:** Sentence case throughout; prose line lengths stay below `72ch`.

| Role | Family | Size / Line-height | Weight | Tracking |
| --- | --- | --- | --- | --- |
| Live equation | Mono | `clamp(2.75rem, 6vw, 4.75rem) / 1.1` | `500` | `-0.02em` |
| Answer input | Mono | `clamp(1.75rem, 3.5vw, 2.5rem) / 1.2` | `500` | `-0.01em` |
| Live timer / score | Mono | `1.125rem / 1.2` | `500` | `0` |
| View title | Sans | `1.375rem / 1.25` | `600` | `-0.02em` |
| Section heading | Sans | `0.9375rem / 1.35` | `600` | `-0.01em` |
| Body / table cell | Sans | `0.875rem / 1.45` | `400` | `0` |
| Table numeric / cell | Mono | `0.8125rem / 1.4` | `400`–`500` | `0` |
| Caption / key hint | Sans | `0.75rem / 1.4` | `400` | `0` |

## Minimal 3-View Blueprint

Opens straight into `Play`. Top bar height is `48px` with a single `1px solid var(--hairline)` bottom rule. Icons are crisp `1.5px` stroke monochrome SVGs (`16px`).

### 1. Play (`IDLE` and `RUNNING` Focus Mode)

```text
IDLE:
┌──────────────────────────────────────────────────────────────────────┐
│ ◉ ZetaLens       Play   Weaknesses   History                  [☾]   │
├──────────────────────────────────────────────────────────────────────┤
│                                                                      │
│    [Classic]  Quant Sprint  80-in-8  Adaptive                        │
│    30s  60s  [120s]  180s  300s   Ranges ▾                           │
│                                                                      │
│                    Press Space or Enter to start                     │
│                                                                      │
│                   Alt+R restart    Esc end                           │
└──────────────────────────────────────────────────────────────────────┘

RUNNING (Zero-Chrome Focus Mode — top bar & pills fade to opacity 0):
┌──────────────────────────────────────────────────────────────────────┐
│                                                                      │
│                     1:47        24                                   │
│                                                                      │
│                         7 × 68                                       │
│                          47_                                         │
│                                                                      │
│                                                     Tab restart Esc  │
└──────────────────────────────────────────────────────────────────────┘
```

- **80-in-8:** shows `Q 14/80`, countdown `6:42`, net score `+11`; typed input uses explicit `Enter` commit; optional 4-choice mode renders 4 hairline-bordered mono tiles mapped to keys `1`–`4`.
- **Adaptive Deliberate mode:** replaces countdown with untimed elapsed counter and adds a single subtle `Show method` toggle (`H` key) that reveals step hints without leaving focus.
- **Post-Session Report (`FINISHED`, `max-width: 960px`):**
  - Single horizontal ledger strip (no stacked card boxes): Score (plus Raw / Net for 80-in-8), Median ms, `Think / Type` split bar, Stalls / Mistakes.
  - Minimalist SVG 30s pace & fatigue sparkline (`1.5px` stroke, hairline gridlines, hover tooltip with exact bucket figures).
  - Action row: `Play again`, `Replay slowest`, `Export Markdown`.
  - Sortable hairline-ruled per-question table: Question, Answer, Total, Think, Type, vs Par, Wrong tries, Status. Clicking any row opens the Methods slide-over drawer.

### 2. Weaknesses (`max-width: 1040px`)

```text
┌──────────────────────────────────────────────────────────────────────┐
│ ◉ ZetaLens       Play   Weaknesses   History                  [☾]   │
├──────────────────────────────────────────────────────────────────────┤
│ Weaknesses     [All modes ▾]   Bandit: [UCB1] Thompson   [Start drill]│
│                                                                      │
│ Costliest patterns (seconds lost per 120s game)                      │
│ ──────────────────────────────────────────────────────────────────── │
│ Pattern               Count   Median    Par   Lost/120s  Share  Act  │
│ Multiplication ×8        41   3,120ms 1,850ms    5.4s   ████   Drill │
│ Sub 2-borrow             28   3,680ms 2,100ms    4.9s   ███▌   Drill │
│                                                                      │
│ Operation & factor heatmap                                           │
│ [Multiplication]  Division  Subtraction  Addition  Quant             │
│ (clean hairline grid with exact median ms per cell; click to drill)  │
└──────────────────────────────────────────────────────────────────────┘
```

### 3. History (`max-width: 1040px`)

- Minimalist SVG trend sparkline with single-series toggle (`Score` | `Median ms`) and compact mode filter pills.
- Quiet top-right utility controls: `Export JSON`, `Import JSON` (plus `Seed demo data` rendered strictly in `import.meta.env.DEV`).
- Hairline session ledger: Date, Mode, Duration, Score / Net, Median, Think %, Stalls, Actions (`View`, `Markdown`, `Delete`).

### Slide-Over Methods Drawer (`420px` right panel; bottom sheet `< 768px`)

- Opens on clicking any question row (post-session or history detail).
- Header shows exact equation, exact answer, your `totalMs` (`thinkMs` + `typeMs`), and any `wrongAttempts`.
- Lists **2–3 distinct operand-specific mental strategies**, lowest cognitive cost marked `Recommended`.
- Each strategy shows clean hairline-separated steps in tabular mono and a `Star` icon toggle (`1.5px` SVG) persisted per `patternKey`.

## Keyboard Shortcuts

| Context | Key | Action |
| --- | --- | --- |
| Global | `1` / `2` / `3` (with `Alt` or `g` prefix; never collides during typing) | Switch views (`Play`, `Weaknesses`, `History`) when not typing in Play |
| Global | `Esc` | Close Methods drawer if open; otherwise abort active run |
| Play (`IDLE`) | `Space` or `Enter` (or `Start` button) | Start session and reveal Q1 (no Q1 preview in `IDLE`) |
| Play (`RUNNING`) | Digits, `.`, `-`, `/` | Zero-latency entry; auto-advances on exact match (except 80-in-8) |
| Play (`RUNNING`) | `Backspace` / `Delete` | Edits input and triggers diverged wrong-attempt telemetry capture (`firstKeystrokeMs` remains write-once) |
| Play (`80-in-8`) | `Enter` | Commit non-empty answer (`+1` / `−1`); empty input is ignored |
| Play (`80-in-8` 4-choice) | `1`–`4` | Commit corresponding choice immediately |
| Play (`Deliberate`) | `H` | Toggle method hint |
| Play (`RUNNING`, input focused) | `Tab` | Quick-restart a fresh problem set cleanly |
| Play (`IDLE` / `FINISHED`) | `Alt+R` (plus visible button) | Restart cleanly while preserving native `Tab` focus traversal |
| Drawer open | `ArrowUp` / `ArrowDown` | Step to previous/next question row in the report table |

Focus outlines remain crisp and visible on keyboard navigation (`2px solid var(--ink)` with `2px` offset); clicking buttons avoids sticky focus rings via `:focus-visible`.

## Motion & Tactile Polish

Following `emil-design-eng` discipline:

- **Easing curves:** `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`, `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)`.
- **Zero animation on hot paths:** Equation swaps, digit entry, auto-advance, and `Tab` restart transition in `0ms` so repeated keyboard actions never feel sluggish.
- **Focus mode chrome fade:** `opacity` only (`220ms var(--ease-out)` exiting into focus, `180ms` returning).
- **Press feedback:** Pressable pills/buttons use `transform: scale(0.97)` on `:active` (`120ms var(--ease-out)`).
- **Methods drawer:** `transform: translateX(0)` over `260ms var(--ease-drawer)` on open, `180ms var(--ease-out)` on close; scrim fades `180ms`.
- **Hover gating:** Hover transforms and tints are wrapped in `@media (hover: hover) and (pointer: fine)`.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` removes all spatial transforms and shortens fades to `120ms`.
