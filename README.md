# ZetaLens

Local-first, offline-capable mental math trainer, keystroke telemetry analyzer, and quant interview benchmark suite built with Vite, React, strict TypeScript, IndexedDB, and Workbox PWA caching.

- **Live App:** https://tanmay-bagadia.github.io/zetalens/ *(standalone PWA, installable offline)*
- **Releases:** https://github.com/Tanmay-Bagadia/zetalens/releases

## Training Modes

- **Classic Zetamac (Default):** Exact default bounds (`2–100` addition/subtraction inverse, `2–12 × 2–100` multiplication/division inverse), zero-latency auto-advance (no `Enter` required), duration presets (`30s`–`300s`), and collapsible custom ranges. Question 1 appears only after the clock starts.
- **Quant Sprint (`120s`):** Auto-advancing mix of `2×2` multiplication, near-squares, clean decimals (`.25`, `.5`, `.75`, `.125`, 1–2 dp), friendly fractions (denominators `2, 3, 4, 5, 6, 8, 10, 12`), and missing-operand equations (`66 × ? = 138.6`). Accepts canonical equivalents (`.5`, `0.5`, `1/2`).
- **80-in-8 Simulation (`8:00`):** 80 questions, defaults to Optiver-style **4-choice** (`1`–`4` or tap) with a `Typed` toggle (`Enter` to commit + empty-input guard), `+1` correct / `−1` wrong, no skipping or going back.
- **Adaptive & Deliberate Drills:** Non-stationary UCB1 and Thompson sampling over a sliding 30-attempt window per pattern (single source of truth in IndexedDB so deletes/imports never desync and mastered skills decay), targeted pattern drills, `Replay slowest`, and untimed **Deliberate Mode** with on-demand method hints (`H`) and `End & save`.

## Analytics & Interview Benchmarks

Open **Analytics** to switch between three clean views:

- **Overview:** Readiness strip across `Classic (120s)`, `Quant Sprint (120s)`, and `80-in-8 (Net)`, plain-English key takeaways, a simplified Slowest Patterns table in seconds, and collapsible `Adaptive settings` (`UCB1` / `Thompson`, `Window`, and `Drill share`).
- **Benchmarks:** Score tiers (`Building` to `Elite`) highlighting your personal best, plus an 8-firm interview reference matrix covering **Optiver**, **Jane Street**, **IMC Trading**, **Flow Traders**, **Citadel / Citadel Securities**, **SIG (Susquehanna)**, **Akuna Capital**, and **DRW / HRT**.
- **Heatmaps:** Operation and factor latency grids (`Multiplication`, `Division`, `Subtraction`, `Addition`, `Quant`) formatted in seconds with click-to-drill cells and distinct `Miss` shading for unsolved cells.

### Quick Score Reference

| Category | Ready / Pass | Strong (Top Firms) | Elite |
| --- | --- | --- | --- |
| Classic Zetamac (`120s`) | `55+` | `70–84` | `85+` |
| 80-in-8 (`8:00`, `+1/−1` net) | `55+` | `65–72` | `73–80` |
| Quant Sprint (`120s` mixed) | `28+` | `38–47` | `48+` |

*Benchmarks are candidate-reported reference ranges, not official firm cutoffs. No trading firm sees your Zetamac score; past ~75–80 on Classic 120s, prioritize 80-in-8 accuracy, expected value, and probability prep.*

## Keystroke Telemetry & Mental Math Coach

- **Exact Arithmetic:** `src/engine/` is 100% pure TypeScript backed by BigInt reduced rationals (`src/engine/rational.ts`) with zero IEEE-754 float evaluation. Tuning constants live in `src/engine/config.ts`.
- **Empirical Personal Stats:** Zero preloaded data or hardcoded millisecond guesses—personal targets (`P25` of clean solves), stall detection (`1.8×` personal median), and heatmap shading (ratio to your personal target) calibrate strictly from your own sessions.
- **Per-Question Telemetry:** Records `totalMs`, write-once `thinkMs` vs `typeMs` split, peak-before-shrink wrong attempts (e.g., typing `148`, backspacing, finishing `144`), stall flags, and timeouts on the unfinished problem at `t = 0`.
- **Multi-Method Coach:** Click any row in a session report to open the slide-over Methods drawer with 2–3 operand-specific strategies ranked by cognitive cost (distributive split, round & compensate, difference of squares, halving & doubling, add-up/shift-base subtraction, anchor chunking, fraction/decimal shortcuts, and chained missing-operand inversion). Star your preferred method per pattern.
- **Offline & Portable:** Bundled IBM Plex Sans & Mono fonts, Workbox service worker precaching, versioned JSON backup/import, and Markdown session report export.

## Keyboard Shortcuts

| Context | Key | Action |
| --- | --- | --- |
| `Play` (`IDLE`) | `Space` / `Enter` | Start session and reveal Question 1 |
| `Play` (`RUNNING`) | `Tab` | Quick-restart a fresh sprint (when answer input is active) |
| `Play` (`RUNNING`) | `Esc` | Exit active run back to setup (or close Methods drawer) |
| `Play` (`IDLE` / `FINISHED`) | `Alt+R` | Reset back to setup (preserves native `Tab` focus traversal) |
| `Play` (`Deliberate`) | `H` | Toggle method hint |
| `80-in-8` (4-choice) | `1`–`4` | Commit choice immediately |
| Global | `Alt+1` / `Alt+2` / `Alt+3` | Switch between `Play`, `Analytics`, and `History` |

## Local Development & Verification

```bash
npm install
npm run dev
```

Run checks and production build:

```bash
npm run typecheck
npm run test
npm run build
```

Preview the exact GitHub Pages subpath build locally:

```bash
VITE_BASE_PATH=/zetalens/ npm run build
VITE_BASE_PATH=/zetalens/ npm run preview
```

See [ARCHITECTURE.md](ARCHITECTURE.md) and [DESIGN.md](DESIGN.md) for module boundaries, telemetry invariants, and design tokens.
