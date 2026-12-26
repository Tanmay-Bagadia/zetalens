export interface Rng {
  /** Returns integer-equivalent float in [0, 1) purely for index/probability selection (never for math evaluation). */
  next(): number;
  /** Returns uniform integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** Returns true with probability p in [0, 1]. */
  bool(p?: number): boolean;
  /** Picks a random item from a non-empty array. */
  pick<T>(items: readonly T[]): T;
  /** Returns a shuffled copy using Fisher-Yates. */
  shuffle<T>(items: readonly T[]): T[];
  /** Standard normal N(0, 1) via Box-Muller (used only by Thompson Sampling). */
  normal(): number;
}

function buildRng(nextFn: () => number): Rng {
  const next = nextFn;
  const int = (min: number, max: number): number => {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    return lo + Math.floor(next() * (hi - lo + 1));
  };
  const bool = (p = 0.5): boolean => next() < p;
  const pick = <T,>(items: readonly T[]): T => {
    if (items.length === 0) {
      throw new Error('Cannot pick from an empty array');
    }
    const idx = Math.floor(next() * items.length);
    const val = items[idx];
    if (val === undefined) {
      throw new Error('RNG index out of range');
    }
    return val;
  };
  const shuffle = <T,>(items: readonly T[]): T[] => {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(next() * (i + 1));
      const tmp = out[i]!;
      out[i] = out[j]!;
      out[j] = tmp;
    }
    return out;
  };
  const normal = (): number => {
    const u1 = Math.max(1e-12, next());
    const u2 = next();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  return { next, int, bool, pick, shuffle, normal };
}

/** Deterministic seedable mulberry32 PRNG for reproducible tests and fuzzing. */
export function createSeededRng(seed: number): Rng {
  let a = seed >>> 0;
  return buildRng(() => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
}

/** Runtime PRNG seeded via crypto when available. */
export function createRuntimeRng(): Rng {
  const maybeCrypto = (
    globalThis as { crypto?: { getRandomValues?: (arr: Uint32Array) => Uint32Array } }
  ).crypto;
  if (maybeCrypto && typeof maybeCrypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    maybeCrypto.getRandomValues(buf);
    return createSeededRng(buf[0] ?? 0x9e3779b9);
  }
  return createSeededRng(Date.now() ^ 0x9e3779b9);
}
