import type { Question, Rational } from '../types';

export interface MethodStep {
  readonly label: string;
  readonly expression: string;
  /** Exact left side value for invariant check: eq(checkLeft, checkRight) must be true. */
  readonly checkLeft: Rational;
  /** Exact right side value for invariant check: eq(checkLeft, checkRight) must be true. */
  readonly checkRight: Rational;
  /** Running or intermediate exact result; the final step's result must equal q.answer. */
  readonly result: Rational;
}

export interface MethodExplanation {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly cognitiveCost: number; // Lower = recommended
  readonly steps: readonly MethodStep[];
  readonly finalAnswer: Rational;
  readonly patternKey: string;
  readonly signature: string; // Deduplication key
}

export interface MethodPlugin {
  readonly id: string;
  readonly name: string;
  applies(q: Question): boolean;
  build(q: Question): MethodExplanation | null;
}

export function step(
  label: string,
  expression: string,
  checkLeft: Rational,
  checkRight: Rational,
  result: Rational,
): MethodStep {
  return { label, expression, checkLeft, checkRight, result };
}
