import { add, div, formatDisplay, mul, sub } from '../rational';
import type { Question } from '../types';
import { step, type MethodExplanation, type MethodPlugin } from './types';

function evalOp(q: Question) {
  if (q.op === 'add') return add(q.left, q.right);
  if (q.op === 'sub') return sub(q.left, q.right);
  if (q.op === 'mul') return mul(q.left, q.right);
  return div(q.left, q.right);
}

export const directRecallPlugin: MethodPlugin = {
  id: 'direct-recall',
  name: 'Direct fact recall',
  applies(q: Question): boolean {
    return q.kind === 'standard' || q.kind === 'decimal_op' || q.kind === 'fraction_op';
  },
  build(q: Question): MethodExplanation {
    const val = evalOp(q);
    return {
      id: 'direct-recall',
      name: 'Direct fact recall',
      summary: 'Evaluate directly as an atomic arithmetic fact.',
      cognitiveCost: 4.9,
      steps: [
        step(
          'Direct compute',
          `${q.display} = ${formatDisplay(val, q.kind === 'fraction_op')}`,
          val,
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `direct:${q.display}`,
    };
  },
};

export const inverseCheckPlugin: MethodPlugin = {
  id: 'inverse-check',
  name: 'Inverse verification',
  applies(q: Question): boolean {
    return q.kind === 'standard' || q.kind === 'decimal_op';
  },
  build(q: Question): MethodExplanation {
    const l = formatDisplay(q.left);
    const r = formatDisplay(q.right);
    const a = formatDisplay(q.answer);
    if (q.op === 'sub') {
      return {
        id: 'inverse-check',
        name: 'Verify by addition',
        summary: 'Reframe subtraction as finding the missing addend.',
        cognitiveCost: 4.6,
        steps: [
          step(
            'Invert',
            `${r} + ${a} = ${l}`,
            add(q.right, q.answer),
            q.left,
            q.answer,
          ),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `invcheck:sub:${r}+${a}`,
      };
    }
    if (q.op === 'div') {
      return {
        id: 'inverse-check',
        name: 'Verify by multiplication',
        summary: 'Find the multiplier that reaches the dividend.',
        cognitiveCost: 4.5,
        steps: [
          step(
            'Invert',
            `${r} \u00d7 ${a} = ${l}`,
            mul(q.right, q.answer),
            q.left,
            q.answer,
          ),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `invcheck:div:${r}x${a}`,
      };
    }
    if (q.op === 'add') {
      return {
        id: 'inverse-check',
        name: 'Commutative flip',
        summary: 'Lead with the larger addend so the jump is shorter.',
        cognitiveCost: 4.4,
        steps: [
          step(
            'Reorder',
            `${r} + ${l} = ${a}`,
            add(q.right, q.left),
            q.answer,
            q.answer,
          ),
        ],
        finalAnswer: q.answer,
        patternKey: q.primaryTag,
        signature: `invcheck:add:${r}+${l}`,
      };
    }
    return {
      id: 'inverse-check',
      name: 'Commutative flip',
      summary: 'Multiply in the easier order (smaller factor outside).',
      cognitiveCost: 4.8,
      steps: [
        step(
          'Reorder',
          `${r} \u00d7 ${l} = ${a}`,
          mul(q.right, q.left),
          q.answer,
          q.answer,
        ),
      ],
      finalAnswer: q.answer,
      patternKey: q.primaryTag,
      signature: `invcheck:mul:${r}x${l}`,
    };
  },
};
