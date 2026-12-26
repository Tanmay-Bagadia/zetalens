import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walkTs(full));
    } else if (entry.endsWith('.ts') && !entry.endsWith('.test.ts')) {
      out.push(full);
    }
  }
  return out;
}

describe('src/engine purity boundary', () => {
  it('contains zero React, DOM, or IndexedDB imports/references', () => {
    const engineDir = resolve(process.cwd(), 'src/engine');
    const files = walkTs(engineDir);
    expect(files.length).toBeGreaterThan(10);

    const forbidden = [
      /from\s+['"]react/,
      /from\s+['"]react-dom/,
      /from\s+['"]idb/,
      /\bwindow\./,
      /\bdocument\./,
      /\blocalStorage\b/,
      /\bindexedDB\b/,
      /performance\.now/,
    ];

    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        expect(text, `${file} matched forbidden pattern ${pattern}`).not.toMatch(pattern);
      }
    }
  });
});
