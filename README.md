# ZetaLens

Local-first, offline-capable mental math trainer and performance analyzer built with Vite, React, strict TypeScript, IndexedDB, and Workbox PWA caching.

**Live app:** https://tanmay-bagadia.github.io/zetamac-plugin/

## Features

- **Classic Zetamac:** Exact bounds (`2–100` addition/subtraction inverse, `2–12 × 2–100` multiplication/division inverse), zero-latency auto-advance, configurable duration presets and custom bounds.
- **Quant Sprint & 80-in-8:** Mixed `2×2` multiplication, near-squares, clean decimals (`.25`, `.5`, `.75`, `.125`, 1–2 dp), friendly fractions, and missing-operand problems. Optional 4-choice mode (`1`–`4`) and `+1 / −1` net scoring for 80-in-8.
- **Adaptive Drills & Analytics:** Non-stationary UCB1 and Thompson sampling over a sliding 30-attempt window per pattern (single source of truth in IndexedDB), seconds-lost attribution, operation/factor heatmaps, and 30s pace/fatigue splits.
- **Keystroke Telemetry & Coach:** Exact BigInt `Rational` arithmetic (zero float evaluation), `thinkMs` vs `typeMs` splits, peak-before-shrink wrong-attempt detection, and operand-specific multi-method mental math strategies (with chained inversion for missing-operand problems).
- **Offline & Portable:** Works offline as an installable PWA with bundled IBM Plex Sans & Mono fonts, versioned JSON backup/import, and Markdown session report export.

## Local Development

```bash
npm install
npm run dev
```

## Checks & Production Build

```bash
npm run typecheck
npm run test
npm run build
```

For subpath hosting matching GitHub Pages:

```bash
VITE_BASE_PATH=/zetamac-plugin/ npm run build
VITE_BASE_PATH=/zetamac-plugin/ npm run preview
```

See [ARCHITECTURE.md](ARCHITECTURE.md) and [DESIGN.md](DESIGN.md) for module boundaries, telemetry invariants, and visual tokens.
