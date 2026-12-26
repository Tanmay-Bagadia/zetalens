import type { Question } from '../types';
import { addUpSubtractPlugin } from './addUpSubtract';
import {
  anchorChunkDividePlugin,
  halvingDividePlugin,
  overshootDividePlugin,
} from './anchorChunkDivide';
import { decimalFractionPlugin, decimalScalePlugin } from './decimalFraction';
import { diffOfSquaresPlugin } from './diffOfSquares';
import { directRecallPlugin, inverseCheckPlugin } from './directFallback';
import { distributiveSplitPlugin } from './distributiveSplit';
import { halveDoublePlugin } from './halveDouble';
import { buildMissingOpMethods } from './missingOpInvert';
import { placeValueAddPlugin, runningSumAddPlugin } from './placeValueAdd';
import { roundCompensatePlugin } from './roundCompensate';
import { placeValueSubPlugin, shiftBaseSubtractPlugin } from './shiftBaseSubtract';
import type { MethodExplanation, MethodPlugin } from './types';

export const ARITHMETIC_PLUGINS: readonly MethodPlugin[] = [
  diffOfSquaresPlugin,
  halveDoublePlugin,
  roundCompensatePlugin,
  distributiveSplitPlugin,
  placeValueAddPlugin,
  runningSumAddPlugin,
  addUpSubtractPlugin,
  shiftBaseSubtractPlugin,
  placeValueSubPlugin,
  anchorChunkDividePlugin,
  halvingDividePlugin,
  overshootDividePlugin,
  decimalFractionPlugin,
  decimalScalePlugin,
  inverseCheckPlugin,
  directRecallPlugin,
];

function dedupeAndSort(items: MethodExplanation[], limit: number): MethodExplanation[] {
  const seen = new Set<string>();
  const unique: MethodExplanation[] = [];
  const sorted = [...items].sort((a, b) => a.cognitiveCost - b.cognitiveCost);
  for (const item of sorted) {
    if (seen.has(item.signature) || seen.has(item.id)) continue;
    seen.add(item.signature);
    seen.add(item.id);
    unique.push(item);
    if (unique.length >= limit) break;
  }
  return unique;
}

export function getArithmeticMethods(q: Question, limit = 3): MethodExplanation[] {
  const results: MethodExplanation[] = [];
  for (const plugin of ARITHMETIC_PLUGINS) {
    if (!plugin.applies(q)) continue;
    const built = plugin.build(q);
    if (built !== null) {
      results.push(built);
    }
  }
  return dedupeAndSort(results, limit);
}

/**
 * Generates 2–3 distinct operand-specific mental math strategies for any Question.
 * Missing-operand problems invert cleanly and chain directly into ARITHMETIC_PLUGINS.
 */
export function getMethodsForQuestion(
  q: Question,
  starredMethodId?: string | null,
  limit = 3,
): MethodExplanation[] {
  let ranked: MethodExplanation[];
  if (q.kind === 'missing_left' || q.kind === 'missing_right') {
    const missingMethods = buildMissingOpMethods(q, (inner) => getArithmeticMethods(inner, 3));
    ranked = dedupeAndSort(missingMethods, limit);
  } else {
    ranked = getArithmeticMethods(q, limit);
  }

  // Bubble the user's starred method to the front if present among strategies
  if (starredMethodId) {
    const starIdx = ranked.findIndex((m) => m.id === starredMethodId);
    if (starIdx > 0) {
      const copy = [...ranked];
      const [starred] = copy.splice(starIdx, 1);
      if (starred) {
        copy.unshift(starred);
        return copy;
      }
    }
  }
  return ranked;
}

export type { MethodExplanation, MethodPlugin, MethodStep } from './types';
