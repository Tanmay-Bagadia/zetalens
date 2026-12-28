# ZetaLens Architecture

ZetaLens is a local-first, offline-capable mental math trainer and performance analyzer built with Vite, React, and strict TypeScript. All arithmetic, telemetry, analytics, adaptive scheduling, and coaching run deterministically in the browser with zero backend or paid API calls.

## Stack & Compiler Configuration

- **Runtime:** Vite + React 19 + TypeScript 5 (`strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`, `verbatimModuleSyntax: true`)
- **Storage:** IndexedDB via `idb` (~1.2 KB typed wrapper; 3 stores only — no duplicated bandit store) + full JSON backup export/import + Markdown session report export
- **Offline / PWA:** `vite-plugin-pwa` (Workbox `generateSW`, `registerType: 'autoUpdate'`, standalone manifest, precached static assets and bundled `@fontsource` fonts)
- **Testing:** Vitest (unit, invariant, architectural boundary, and 200+ problem method-plugin fuzz tests)
- **Fonts:** `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono` bundled locally so rendering stays identical offline across macOS, Windows, and Linux

## Strict Layer Boundaries

```text
src/
├── engine/              # 100% pure TypeScript — zero React, DOM, idb, or wall-clock imports
│   ├── config.ts        # Centralized statistical, bandit, cooldown, and heatmap ratio constants
│   ├── types.ts         # Core discriminated unions, telemetry, serialized DTOs
│   ├── rng.ts           # Seedable PRNG (mulberry32) + crypto-seeded default + Gamma/Normal helpers
│   ├── rational.ts      # Exact BigInt reduced rational arithmetic & canonical input matcher
│   ├── classifier.ts    # Deterministic pattern tagger + primaryTag selector
│   ├── generators.ts    # Classic Zetamac, Quant Sprint, 80-in-8, pattern-constrained generators
│   ├── sessionFsm.ts    # Pure IDLE | RUNNING | FINISHED state machine & keystroke telemetry
│   ├── analytics.ts     # Par, robust median/IQR, shifted log-normal fit, seconds lost, fatigue, heatmaps
│   ├── benchmarks.ts    # Interview score tiers, firm reference targets, plain-English diagnosis & formatting
│   ├── bandit.ts        # UCB1 & Thompson sampling scheduler + 8-problem cooldown ring buffer
│   └── methods/         # Modular mental math strategy plugins (checkLeft === checkRight invariant)
│       ├── types.ts
│       ├── registry.ts
│       ├── distributiveSplit.ts
│       ├── roundCompensate.ts
│       ├── diffOfSquares.ts
│       ├── halveDouble.ts
│       ├── placeValueAdd.ts
│       ├── addUpSubtract.ts
│       ├── shiftBaseSubtract.ts
│       ├── anchorChunkDivide.ts
│       ├── decimalFraction.ts
│       ├── missingOpInvert.ts
│       └── directFallback.ts
├── storage/             # IndexedDB schema and backup/export
│   ├── db.ts
│   └── exportImport.ts
├── hooks/               # Thin React bridges (performance.now(), keyboard, RAF timer, theme)
│   ├── useSessionController.ts
│   ├── useTheme.ts
│   └── useStore.ts
├── components/          # Focused UI components (top bar, heatmap, sparkline, methods drawer, tables)
├── views/               # 3 views only: PlayView, WeaknessesView, HistoryView
├── styles/              # tokens.css, global.css (no CSS-in-JS runtime)
├── App.tsx
└── main.tsx
```

The purity of `src/engine/` is enforced two ways: a separate TypeScript check config (`tsconfig.engine.json` with `lib: ["ES2022"]`, excluding `DOM`) and a Vitest boundary test that asserts zero imports from `react`, `react-dom`, `idb`, or browser globals anywhere under `src/engine/`.

## Exact Arithmetic (`src/engine/rational.ts`)

- Backed exclusively by native `BigInt`: `{ n: bigint; d: bigint }` with normalized invariants `d > 0n` and `gcd(|n|, d) === 1n`.
- Zero IEEE-754 floating-point math is used for generation, evaluation, formatting, comparison, or step verification.
- Serialization stores `{ n: string; d: string }` so IndexedDB and JSON exports remain lossless.
- Decimal parsing (`fromDecimalString`) scales by `10n ** k` from character digits (handles `.5`, `0.5`, `0.50`, `-1.25`, `138.6`, Unicode `−`).
- Terminating decimal checks inspect prime factors of `d` (only `2` and `5`); non-terminating values format as reduced fractions (`a/b`).
- Canonical matcher (`answersEqual(raw, target)`) accepts integers, decimals with or without leading zero (`.5` === `0.5` === `0.50`), and equivalent simple fractions (`3/4`, `6/8`, `0.75`) cleanly across Quant modes, while Classic Zetamac uses exact integer matching.
- Prefix validator (`isValidAnswerPrefix(raw, acceptedForms)`) drives true mistake detection during auto-advance without false positives.

## Problem Generators & Anti-Repeat (`src/engine/generators.ts`)

All generators accept an injectable `Rng` instance and an anti-repeat cooldown ring buffer (size `8` canonical expression keys `op|lhs|rhs|kind`, gracefully shrinking only when a custom range has fewer than 8 distinct problems). Every anti-repeat sampling loop enforces a hard retry cap of `40` iterations and falls back cleanly to the last candidate (still preferring non-equal to the immediately previous expression when possible) so narrow custom ranges or single-cell drills can never hang.

1. **Classic Zetamac (default):**
   - Presets: `30s`, `60s`, `120s` (default), `180s`, `300s`, plus collapsible custom bounds and enabled operation toggles.
   - Addition: `a ∈ [2, 100]`, `b ∈ [2, 100]` → `a + b`.
   - Subtraction: sample `a, b ∈ [2, 100]`, display `(a + b) − a`, answer `b ∈ [2, 100]`.
   - Multiplication: `a ∈ [2, 12]`, `b ∈ [2, 100]`, 50% operand swap → `a × b`.
   - Division: sample `a ∈ [2, 12]`, `b ∈ [2, 100]`, display `(a × b) ÷ a`, answer `b`.
   - Auto-advances on exact match (0 ms delay, no `Enter` required).
2. **Quant Sprint (`120s`, auto-advance):**
   - Balanced pool: `2-digit × 2-digit`, near-squares / midpoint pairs (`47 × 53`), clean decimals (`.25`, `.5`, `.75`, `.125`, 1–2 dp exact terminating ops), friendly fractions (denominators `2, 3, 4, 5, 6, 8, 10, 12`), and missing-operand problems (`66 × ? = 138.6`, `? − 47 = 86`, `432 ÷ ? = 12`).
   - Built forward from exact `Rational` operands so every answer is clean and terminating (at most 2 dp or a simple reduced fraction).
3. **80-in-8 Simulation:**
   - Exactly `80` questions, `480_000 ms` (`8:00`) countdown, explicit `Enter` commit, no skipping or going back.
   - Optional 4-choice mode mapped to keys `1`–`4`; distractors are plausible numeric slips (off-by-1, off-by-10, decimal shift, sign/carry slip, neighbor multiple), verified strictly distinct by `Rational.eq`.
   - Scoring: `+1` correct / `−1` wrong; reports raw accuracy (`correct / attempted`), attempted count, and net score.
4. **Adaptive Drill:**
   - Sources: `Auto-Bandit Mix` (UCB1 or Thompson sampling over pattern arms), `Targeted Pattern Drill` (1-click from any weakness row or heatmap cell), or `Replay 20 Slowest`.
   - Styles: `Timed Sprint` (compared against personal par) or `Deliberate Method Mode` (untimed, optional step-by-step coach hint before or after answering).

## Session FSM & Keystroke Telemetry (`src/engine/sessionFsm.ts`)

Pure reducer `transition(state, event) -> { state, effects }`. Monotonic timestamps (`performance.now()`) are injected from the controller hook into every event so all timing math is deterministically testable without fake timers.

- **States:** `IDLE` | `RUNNING` | `FINISHED`
- **Events:** `START`, `KEYSTROKE`, `SUBMIT`, `TICK`, `FINISH`, `ABORT`, `HINT_USED`, `RESET`
- **Timing invariants (per question):**
  - `START` transitions `IDLE → RUNNING` and generates/mounts Q1 strictly on transition (never previewed in `IDLE`, preventing free Q1 head-start or corrupted `thinkMs`).
  - `firstKeystrokeMs` is strictly **write-once** per question (set on the first non-empty keystroke and never cleared or reset even if the user backspaces the entire input).
  - `totalMs = resolvedAtMs - shownAtMs`
  - `thinkMs = (firstKeystrokeMs ?? resolvedAtMs) - shownAtMs`
  - `typeMs = resolvedAtMs - (firstKeystrokeMs ?? resolvedAtMs)`
  - Always holds: `thinkMs + typeMs === totalMs`.
- **80-in-8 empty commit guard:** `SUBMIT` ignores empty/whitespace-only input so an accidental double-`Enter` can never log a bogus `−1`.
- **True mistake detection (peak-before-shrink):**
  - Tracks every `Backspace`, `Delete`, and input clear.
  - Whenever input shrinks from `prev` to a shorter value, if `prev` is non-empty and not a valid prefix of any accepted answer form, `prev` is appended to `wrongAttempts` (deduplicating back-to-back shrinking so backspacing `148 → 14 → 1` logs `["148"]` once, while typing `148 → 14 → 149 → 14 → 144` logs `["148", "149"]`).
- **Stalls & timeouts:**
  - `stalled = totalMs > 1.8 * refMedian` where `refMedian` falls back hierarchically across personal op median → personal global median → current session median (`null` when `< 5` solves exist; zero hardcoded ms fallback).
  - When `TICK` reaches `remainingMs <= 0`, the active unfinished question is recorded with `timedOut: true`.
- **Aborted runs:** `ABORT` (`Esc` / quit early) sets `aborted: true`; aborted sessions are never persisted to long-term analytics or bandit updates.

## Pattern Classifier (`src/engine/classifier.ts`)

Every question receives `patternTags: PatternTag[]` plus a single canonical `primaryTag` for mutually-exclusive accounting:

- **Addition:** `add:no_carry`, `add:carry_10`, `add:carry_100`, `add:near_round`
- **Subtraction:** `sub:0borrow`, `sub:1borrow`, `sub:2borrow`, `sub:cross_100`, `sub:near_round`
- **Multiplication:** `mul:x2`..`mul:x12`, `mul:teen_x_single`, `mul:2x1_carry`, `mul:2x2_general`, `mul:2x2_near_sq`, `mul:x5_or_x25`
- **Division:** `div:by2`..`div:by12`, `div:1digit_q`, `div:2digit_q`, `div:3digit_num`
- **Quant:** `quant:decimal_quarter`, `quant:decimal_eighth`, `quant:decimal_1dp`, `quant:decimal_2dp`, `quant:fraction_friendly`, `quant:missing_op`, `quant:near_square`

## Analytics (`src/engine/analytics.ts`)

- **Robust Latency:** median, Q1, Q3, IQR, trimmed mean, and shifted log-normal fit `(shift τ, μ, σ)` via method-of-moments with safe fallback when `n < 8`.
- **Personal Par:** `max(250 ms, P25)` of the user's last 50 clean solves falling back hierarchically across exact pattern → operation → global clean solves (`null` / calibrating when `< 5` clean solves exist; zero hardcoded ms guesses).
- **Seconds Lost per 120s Game:** `expectedFreqPer120s × max(0, medianMs − parMs) / 1000`, using strictly empirical frequency normalized by total play duration.
- **30s Fatigue Splits:** bins questions by session elapsed time (`0–30s`, `30–60s`, ...) reporting solves/min, median `totalMs`, median `thinkMs`, error rate, and stall count.
- **Heatmaps:** `×2..×12` × operand buckets (`2–9`, `10–19`, `20–49`, `50–79`, `80–100`), `÷2..÷12` × quotient buckets, subtraction borrow depth × cross-100, addition carry depth × magnitude, and Quant category matrix.

## Adaptive Bandit Scheduler (`src/engine/bandit.ts`)

Each drillable `PatternTag` is a bandit arm optimizing **expected seconds saved per minute** (excess latency above par weighted by error/stall rate and empirical mode frequency).

- **Non-stationary single source of truth:** No separate `banditState` store exists in IndexedDB. Arm statistics are derived dynamically from a **sliding window of the last 30 attempts per pattern** over `attempts`, so deletes/imports never desync and mastered patterns naturally decay in priority.
- **Policies:** `UCB1` (default, deterministic exploration bonus) and `Thompson Sampling` (Normal posterior sampling using seedable RNG).
- **Share weights:** normalized arm scores (`0–100%`) displayed directly in the `Weaknesses` Costliest Patterns table.
- **Anti-repeat:** shares the 8-problem cooldown ring buffer with `generators.ts`.

## Multi-Method Coach Plugins (`src/engine/methods/`)

Each plugin implements `{ id, name, applies(q), build(q) }`. Every returned `MethodStep` includes exact `Rational` `checkLeft`, `checkRight`, and `result` fields so automated fuzz tests assert `Rational.eq(step.checkLeft, step.checkRight)` and `Rational.eq(lastStep.result, q.answer)` across 200+ randomized problems per plugin.

`registry.ts` collects all applicable strategies, deduplicates equivalent decompositions, ranks by `cognitiveCost` ascending, marks the lowest-cost method as recommended, and surfaces the user's starred method per `patternKey` when saved.

`missingOpInvert.ts` chains directly into the arithmetic plugin registry: after rewriting a missing-operand problem (e.g., `66 × ? = 138.6` → `138.6 ÷ 66`), it constructs the inverted standard `Question` and delegates step generation to the matching arithmetic plugins (e.g., chunking `(132 + 6.6) ÷ 66 = 2.1` or decimal scaling) so users receive the full mental-math breakdown rather than only the algebraic inversion.

## IndexedDB Schema (`src/storage/db.ts`, v1)

| Store | Key Path | Indexes | Contents |
| --- | --- | --- | --- |
| `sessions` | `id` | `by_startedAt`, `by_mode` | Non-aborted session config, summary stats, fatigue splits, score / netScore |
| `attempts` | `id` | `by_sessionId`, `by_primaryTag`, `by_timestamp` | Per-question telemetry, serialized `Rational`s, `wrongAttempts`, tags (single source of truth for analytics & bandit) |
| `preferences` | `key` | — | Theme, starred methods per pattern, custom Zetamac bounds, duration, bandit policy, 80-in-8 choice flag |

`exportImport.ts` exports a versioned JSON backup (`schemaVersion: 1`) with strict shape validation before atomic merge/replace import, plus clean Markdown session reports.

## Verification Strategy (Phase 5)

1. `npm run test` (Vitest):
   - Exact `Rational` operations, terminating decimal formatting, canonical equivalence matcher, prefix validator
   - Zetamac & Quant range/integrality/non-repeat invariants
   - `sessionFsm` determinism (`thinkMs + typeMs === totalMs`, peak-before-shrink wrong attempts, timeout capture, abort exclusion)
   - `bandit` convergence toward slower/error-prone arms + 8-item cooldown ring buffer
   - Architectural purity check (no React/DOM/`idb` imports in `src/engine/`)
   - Fuzz test across 200+ randomized problems per method plugin validating every intermediate step and final answer
2. `npm run typecheck && npm run build`: zero strict TS or bundler warnings (`tsc -p tsconfig.engine.json`, `tsc --noEmit`, `vite build`).
3. Live browser verification at `1440px` and `1024px` in both Light and Dark themes covering a full session, post-session report, Methods drawer, seeded Weaknesses heatmap/bandit table, and History view.
