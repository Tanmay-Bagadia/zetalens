import { classifySessionHesitations, computePatternParMs } from '../engine/analytics';
import { PATTERN_LABELS } from '../engine/classifier';
import { getMethodsForQuestion } from '../engine/methods/registry';
import { deserializeRational, formatCanonical, formatDisplay } from '../engine/rational';
import type {
  AttemptRecord,
  GameMode,
  HesitationInfo,
  PreferencesMap,
  Question,
  SessionRecord,
} from '../engine/types';

export interface BackupPayloadV1 {
  schemaVersion: 1;
  exportedAt: string;
  sessions: SessionRecord[];
  attempts: AttemptRecord[];
  preferences: PreferencesMap;
}

export function buildBackupJson(
  sessions: readonly SessionRecord[],
  attempts: readonly AttemptRecord[],
  preferences: PreferencesMap,
): string {
  const payload: BackupPayloadV1 = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    sessions: [...sessions],
    attempts: [...attempts],
    preferences,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseBackupJson(raw: string): BackupPayloadV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Backup payload must be a JSON object.');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    throw new Error(`Unsupported backup schema version: ${String(obj.schemaVersion)}.`);
  }
  if (!Array.isArray(obj.sessions) || !Array.isArray(obj.attempts)) {
    throw new Error('Backup payload is missing sessions or attempts arrays.');
  }
  for (const s of obj.sessions) {
    if (typeof s !== 'object' || s === null || typeof (s as SessionRecord).id !== 'string') {
      throw new Error('Backup contains an invalid session entry.');
    }
  }
  for (const a of obj.attempts) {
    if (typeof a !== 'object' || a === null || typeof (a as AttemptRecord).id !== 'string') {
      throw new Error('Backup contains an invalid attempt entry.');
    }
  }
  return obj as unknown as BackupPayloadV1;
}

export function formatModeLabel(mode: GameMode): string {
  switch (mode) {
    case 'classic':
      return 'Classic';
    case 'quant_sprint':
      return 'Quant Sprint';
    case 'quant_80_in_8':
      return '80-in-8';
    case 'adaptive_bandit':
      return 'Adaptive Bandit';
    case 'pattern_drill':
      return 'Pattern Drill';
    case 'replay_slowest':
      return 'Replay Slowest';
  }
}

export function buildSessionMarkdown(
  session: SessionRecord,
  attempts: readonly AttemptRecord[],
  historicalAttempts?: readonly AttemptRecord[],
): string {
  const dateStr = new Date(session.startedAt).toISOString().slice(0, 16).replace('T', ' ');
  const is80 = session.config.mode === 'quant_80_in_8';
  const hesitations = classifySessionHesitations(attempts, historicalAttempts);
  const nearMissCount = attempts.filter((a) => hesitations.get(a.id)?.isHesitation).length;
  const lines: string[] = [
    `# ZetaLens Session Report`,
    ``,
    `- **Date:** ${dateStr}`,
    `- **Mode:** ${formatModeLabel(session.config.mode)}`,
    `- **Score:** ${is80 ? `${session.netScore} net (${session.correctCount} correct, ${session.wrongCount} wrong)` : `${session.correctCount}`}`,
    `- **Median / Mean latency:** ${session.medianTotalMs} ms / ${session.meanTotalMs} ms`,
    `- **Think / Type split (median):** ${session.medianThinkMs} ms / ${session.medianTypeMs} ms`,
    `- **Stalls:** ${session.stallCount}`,
    `- **Near-misses (hesitated, still right):** ${nearMissCount}`,
    ``,
    `## 30s Pace Splits`,
    ``,
    `| Window | Solved | Solves/min | Median ms | Think ms | Stalls |`,
    `| --- | ---: | ---: | ---: | ---: | ---: |`,
  ];

  for (const b of session.fatigueSplits) {
    lines.push(
      `| ${b.startSec}–${b.endSec}s | ${b.correctCount} | ${b.solvesPerMin} | ${b.medianTotalMs} | ${b.medianThinkMs} | ${b.stallCount} |`,
    );
  }

  lines.push(
    ``,
    `## Questions`,
    ``,
    `| # | Expression | Answer | Total ms | Think ms | Type ms | Wrong tries | Status |`,
    `| ---: | --- | --- | ---: | ---: | ---: | --- | --- |`,
  );

  for (const a of attempts) {
    const ans = formatCanonical(deserializeRational(a.answer), a.kind === 'fraction_op');
    const h = hesitations.get(a.id);
    const status = a.timedOut
      ? 'Timeout'
      : !a.correct
        ? 'Wrong'
        : h?.isHesitation
          ? `Near-miss (${h.label})`
          : a.stalled
            ? 'Stall'
            : 'OK';
    const wrongStr = a.wrongAttempts.length > 0 ? a.wrongAttempts.join(', ') : '—';
    lines.push(
      `| ${a.index + 1} | ${a.display} | ${ans} | ${a.totalMs} | ${a.thinkMs} | ${a.typeMs} | ${wrongStr} | ${status} |`,
    );
  }

  return `${lines.join('\n')}\n`;
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeTsvCell(cell: string): string {
  return cell.replace(/[\t\r\n]+/g, ' ').trim();
}

function attemptWeaknessScore(
  a: AttemptRecord,
  parMs: number | null,
  hesitation?: HesitationInfo,
): number {
  let score = 0;
  if (!a.correct || a.timedOut) score += 10_000;
  if (a.wrongAttempts.length > 0) score += 4_000;
  if (a.stalled) score += 2_500;
  if (hesitation?.isHesitation && a.wrongAttempts.length === 0 && !a.stalled) score += 1_800;
  score += parMs !== null ? Math.max(0, a.totalMs - parMs) : a.totalMs;
  return score;
}

export function isWeakAttempt(
  a: AttemptRecord,
  parMs: number | null,
  hesitation?: HesitationInfo,
): boolean {
  return (
    !a.correct ||
    a.timedOut ||
    a.stalled ||
    a.wrongAttempts.length > 0 ||
    Boolean(hesitation?.isHesitation) ||
    (parMs !== null && a.totalMs > parMs)
  );
}

/**
 * Exports the user's hardest/slowest unique problems as an Anki 2.1.54+ `.tsv` deck
 * with HTML formatting, exact answers, preferred mental math method steps, and tags.
 */
export function buildAnkiTsv(
  attempts: readonly AttemptRecord[],
  starredMethods: Record<string, string>,
  limit = 40,
): { tsv: string; cardCount: number } {
  const header = ['#separator:tab', '#html:true', '#tags column:3'];
  if (attempts.length === 0) {
    return { tsv: `${header.join('\n')}\n`, cardCount: 0 };
  }

  const parCache = new Map<string, number | null>();
  const getPar = (tag: AttemptRecord['primaryTag']): number | null => {
    if (!parCache.has(tag)) {
      parCache.set(tag, computePatternParMs(attempts, tag));
    }
    return parCache.get(tag) ?? null;
  };
  const hesitations = classifySessionHesitations(attempts);

  // Filter to actual weaknesses and deduplicate by canonicalKey, keeping the worst attempt
  const byKey = new Map<string, { attempt: AttemptRecord; score: number }>();
  for (const a of attempts) {
    const parMs = getPar(a.primaryTag);
    const hesitation = hesitations.get(a.id);
    if (!isWeakAttempt(a, parMs, hesitation)) continue;
    const score = attemptWeaknessScore(a, parMs, hesitation);
    const prev = byKey.get(a.canonicalKey);
    if (!prev || score > prev.score) {
      byKey.set(a.canonicalKey, { attempt: a, score });
    }
  }

  if (byKey.size === 0) {
    return { tsv: `${header.join('\n')}\n`, cardCount: 0 };
  }

  const selected = [...byKey.values()]
    .sort((x, y) => y.score - x.score)
    .slice(0, Math.max(1, limit));

  const lines: string[] = [...header];
  for (const { attempt: a } of selected) {
    const q: Question = {
      id: a.id,
      canonicalKey: a.canonicalKey,
      mode: a.mode,
      op: a.op,
      kind: a.kind,
      left: deserializeRational(a.left),
      right: deserializeRational(a.right),
      eqResult: deserializeRational(a.eqResult),
      answer: deserializeRational(a.answer),
      integerOnly: a.integerOnly,
      display: a.display,
      acceptedForms: a.acceptedForms,
      patternTags: a.patternTags,
      primaryTag: a.primaryTag,
    };

    const ansStr = formatDisplay(q.answer, a.kind === 'fraction_op');
    const patternLabel = PATTERN_LABELS[a.primaryTag];
    const front = `<div style="font-family:monospace;font-size:1.35em">${escapeHtml(a.display)}</div>`;

    const method = getMethodsForQuestion(q, starredMethods[a.primaryTag] ?? null, 3)[0] ?? null;
    let back = `<div style="font-family:monospace;font-size:1.35em"><b>${escapeHtml(ansStr)}</b></div><div style="font-size:0.8em;opacity:0.7;margin-top:4px">${escapeHtml(patternLabel)}</div>`;
    if (method) {
      const stepsHtml = method.steps
        .map(
          (s) =>
            `<li><span>${escapeHtml(s.label)}:</span> <code>${escapeHtml(s.expression)}</code></li>`,
        )
        .join('');
      back += `<div style="margin-top:10px;text-align:left;font-size:0.9em"><b>${escapeHtml(method.name)}</b><ol style="margin:6px 0 0;padding-left:20px">${stepsHtml}</ol></div>`;
    }

    const tags = `zetalens ${a.mode} ${a.primaryTag.replace(/:/g, '_')}`;
    lines.push(`${sanitizeTsvCell(front)}\t${sanitizeTsvCell(back)}\t${sanitizeTsvCell(tags)}`);
  }

  return { tsv: `${lines.join('\n')}\n`, cardCount: selected.length };
}
