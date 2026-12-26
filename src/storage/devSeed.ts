import { computeFatigueSplits, median } from '../engine/analytics';
import {
  generate80In8Question,
  generateClassicQuestion,
  generateQuantSprintQuestion,
  makeCooldownBuffer,
  pushCooldown,
} from '../engine/generators';
import { serializeRational } from '../engine/rational';
import { createSeededRng } from '../engine/rng';
import {
  DEFAULT_CLASSIC_BOUNDS,
  type AttemptRecord,
  type GameMode,
  type SessionRecord,
} from '../engine/types';

/**
 * Generates realistic local demo sessions strictly when invoked in DEV mode
 * so Weaknesses heatmaps, Bandit priorities, and History trends can be inspected thoroughly.
 */
export function createDevSeedData(): {
  sessions: SessionRecord[];
  attempts: AttemptRecord[];
} {
  const rng = createSeededRng(20261226);
  const sessions: SessionRecord[] = [];
  const attempts: AttemptRecord[] = [];
  const now = Date.now();
  const dayMs = 86_400_000;

  const plan: Array<{ mode: GameMode; daysAgo: number; count: number; durationMs: number }> = [
    { mode: 'classic', daysAgo: 12, count: 38, durationMs: 120_000 },
    { mode: 'classic', daysAgo: 10, count: 42, durationMs: 120_000 },
    { mode: 'quant_sprint', daysAgo: 9, count: 24, durationMs: 120_000 },
    { mode: 'classic', daysAgo: 8, count: 45, durationMs: 120_000 },
    { mode: 'quant_80_in_8', daysAgo: 7, count: 52, durationMs: 480_000 },
    { mode: 'classic', daysAgo: 6, count: 47, durationMs: 120_000 },
    { mode: 'quant_sprint', daysAgo: 5, count: 28, durationMs: 120_000 },
    { mode: 'classic', daysAgo: 4, count: 51, durationMs: 120_000 },
    { mode: 'quant_80_in_8', daysAgo: 3, count: 60, durationMs: 480_000 },
    { mode: 'classic', daysAgo: 2, count: 54, durationMs: 120_000 },
    { mode: 'quant_sprint', daysAgo: 1, count: 31, durationMs: 120_000 },
    { mode: 'classic', daysAgo: 0, count: 56, durationMs: 120_000 },
  ];

  plan.forEach((spec, sIdx) => {
    const sessionId = `seed-s-${sIdx + 1}`;
    const startedAt = now - spec.daysAgo * dayMs - rng.int(1, 5) * 3_600_000;
    let cooldown = makeCooldownBuffer();
    const sAttempts: AttemptRecord[] = [];
    let elapsed = 0;
    const skillImprove = Math.max(0.76, 1 - sIdx * 0.02);

    for (let i = 0; i < spec.count; i += 1) {
      const q =
        spec.mode === 'classic'
          ? generateClassicQuestion(DEFAULT_CLASSIC_BOUNDS, rng, cooldown)
          : spec.mode === 'quant_sprint'
            ? generateQuantSprintQuestion(rng, cooldown)
            : generate80In8Question(rng, cooldown, false);
      cooldown = pushCooldown(cooldown, q.canonicalKey);

      // Realistic deliberate latency profile: slower on mul:x8, sub:2borrow, quant:missing_op, div:by12
      let baseThink =
        q.op === 'add' ? 1150 : q.op === 'sub' ? 1480 : q.op === 'mul' ? 1580 : 1850;
      if (q.primaryTag === 'mul:x8') baseThink += 1150;
      if (q.primaryTag === 'mul:x7') baseThink += 680;
      if (q.primaryTag === 'sub:2borrow') baseThink += 1300;
      if (q.primaryTag === 'div:by12' || q.primaryTag === 'div:by9') baseThink += 950;
      if (q.primaryTag === 'quant:missing_op') baseThink += 1450;
      if (q.primaryTag === 'mul:2x2_general') baseThink += 1800;
      if (q.primaryTag === 'quant:decimal_eighth') baseThink += 1100;

      const fatigueFactor = elapsed > spec.durationMs * 0.65 ? 1.15 : 1;
      const thinkMs = Math.round(
        Math.max(420, (baseThink + rng.int(-260, 480)) * skillImprove * fatigueFactor),
      );
      const typeMs = Math.round(Math.max(180, rng.int(240, 560)));
      const totalMs = thinkMs + typeMs;
      const timedOut = i === spec.count - 1 && spec.mode !== 'quant_80_in_8' && rng.bool(0.5);
      const isWrong80 = spec.mode === 'quant_80_in_8' && rng.bool(0.08);
      const hadBackspace = !isWrong80 && !timedOut && (q.primaryTag === 'mul:x8' || q.primaryTag === 'sub:2borrow') ? rng.bool(0.28) : rng.bool(0.07);
      const wrongAttempts = isWrong80
        ? [String(rng.int(10, 140))]
        : hadBackspace
          ? [String(rng.int(10, 200))]
          : [];
      const stalled = totalMs > 3400;

      const rec: AttemptRecord = {
        id: `${sessionId}-q${i + 1}`,
        sessionId,
        index: i,
        timestamp: startedAt + elapsed + totalMs,
        mode: spec.mode,
        op: q.op,
        kind: q.kind,
        display: q.display,
        canonicalKey: q.canonicalKey,
        left: serializeRational(q.left),
        right: serializeRational(q.right),
        eqResult: serializeRational(q.eqResult),
        answer: serializeRational(q.answer),
        integerOnly: q.integerOnly,
        acceptedForms: [...q.acceptedForms],
        patternTags: [...q.patternTags],
        primaryTag: q.primaryTag,
        elapsedInSessionMs: elapsed,
        totalMs,
        thinkMs,
        typeMs,
        wrongAttempts,
        ...(isWrong80 ? { submitted: wrongAttempts[0] } : {}),
        correct: !isWrong80 && !timedOut,
        timedOut,
        stalled,
        hintUsed: false,
        backspaceCount: hadBackspace ? rng.int(1, 3) : 0,
      };
      sAttempts.push(rec);
      attempts.push(rec);
      elapsed += totalMs;
    }

    const correctCount = sAttempts.filter((a) => a.correct).length;
    const wrongCount = sAttempts.filter((a) => !a.correct && !a.timedOut).length;
    const timeoutCount = sAttempts.filter((a) => a.timedOut).length;
    const solved = sAttempts.filter((a) => a.correct);
    const totalVals = solved.map((a) => a.totalMs);
    const meanTotal =
      totalVals.length > 0
        ? Math.round(totalVals.reduce((acc, v) => acc + v, 0) / totalVals.length)
        : 0;

    sessions.push({
      id: sessionId,
      startedAt,
      endedAt: startedAt + spec.durationMs,
      config: {
        mode: spec.mode,
        durationMs: spec.durationMs,
        questionLimit: spec.mode === 'quant_80_in_8' ? 80 : null,
        drillStyle: 'timed',
        targetPattern: null,
        banditPolicy: 'ucb1',
        choiceMode: false,
        classicBounds: DEFAULT_CLASSIC_BOUNDS,
      },
      totalQuestions: sAttempts.length,
      correctCount,
      wrongCount,
      timeoutCount,
      netScore: spec.mode === 'quant_80_in_8' ? correctCount - wrongCount : correctCount,
      medianTotalMs: Math.round(median(totalVals)),
      meanTotalMs: meanTotal,
      medianThinkMs: Math.round(median(solved.map((a) => a.thinkMs))),
      medianTypeMs: Math.round(median(solved.map((a) => a.typeMs))),
      stallCount: sAttempts.filter((a) => a.stalled).length,
      accuracy: correctCount + wrongCount > 0 ? correctCount / (correctCount + wrongCount) : 0,
      fatigueSplits: computeFatigueSplits(sAttempts, spec.durationMs, 30),
    });
  });

  sessions.sort((a, b) => b.startedAt - a.startedAt);
  return { sessions, attempts };
}
