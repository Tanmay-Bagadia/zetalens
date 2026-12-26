import { formatCanonical, deserializeRational } from '../engine/rational';
import type { AttemptRecord, GameMode, PreferencesMap, SessionRecord } from '../engine/types';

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
): string {
  const dateStr = new Date(session.startedAt).toISOString().slice(0, 16).replace('T', ' ');
  const is80 = session.config.mode === 'quant_80_in_8';
  const lines: string[] = [
    `# ZetaLens Session Report`,
    ``,
    `- **Date:** ${dateStr}`,
    `- **Mode:** ${formatModeLabel(session.config.mode)}`,
    `- **Score:** ${is80 ? `${session.netScore} net (${session.correctCount} correct, ${session.wrongCount} wrong)` : `${session.correctCount}`}`,
    `- **Median / Mean latency:** ${session.medianTotalMs} ms / ${session.meanTotalMs} ms`,
    `- **Think / Type split (median):** ${session.medianThinkMs} ms / ${session.medianTypeMs} ms`,
    `- **Stalls:** ${session.stallCount}`,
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
    const status = a.timedOut ? 'Timeout' : !a.correct ? 'Wrong' : a.stalled ? 'Stall' : 'OK';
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
