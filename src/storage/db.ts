import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  DEFAULT_PREFERENCES,
  type AttemptRecord,
  type PreferencesMap,
  type SessionRecord,
} from '../engine/types';

interface PreferenceEntry {
  key: keyof PreferencesMap;
  value: PreferencesMap[keyof PreferencesMap];
}

interface ZetaLensDbSchema extends DBSchema {
  sessions: {
    key: string;
    value: SessionRecord;
    indexes: {
      by_startedAt: number;
      by_mode: string;
    };
  };
  attempts: {
    key: string;
    value: AttemptRecord;
    indexes: {
      by_sessionId: string;
      by_primaryTag: string;
      by_timestamp: number;
    };
  };
  preferences: {
    key: keyof PreferencesMap;
    value: PreferenceEntry;
  };
}

const DB_NAME = 'zetalens-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<ZetaLensDbSchema>> | null = null;

export function getDb(): Promise<IDBPDatabase<ZetaLensDbSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<ZetaLensDbSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('sessions')) {
          const sessions = db.createObjectStore('sessions', { keyPath: 'id' });
          sessions.createIndex('by_startedAt', 'startedAt');
          sessions.createIndex('by_mode', 'config.mode');
        }
        if (!db.objectStoreNames.contains('attempts')) {
          const attempts = db.createObjectStore('attempts', { keyPath: 'id' });
          attempts.createIndex('by_sessionId', 'sessionId');
          attempts.createIndex('by_primaryTag', 'primaryTag');
          attempts.createIndex('by_timestamp', 'timestamp');
        }
        if (!db.objectStoreNames.contains('preferences')) {
          db.createObjectStore('preferences', { keyPath: 'key' });
        }
        // Strictly 3 stores only — no duplicated banditState store.
      },
    });
  }
  return dbPromise;
}

export async function loadAllData(): Promise<{
  sessions: SessionRecord[];
  attempts: AttemptRecord[];
  preferences: PreferencesMap;
}> {
  const db = await getDb();
  const [sessions, attempts, prefEntries] = await Promise.all([
    db.getAll('sessions'),
    db.getAll('attempts'),
    db.getAll('preferences'),
  ]);

  const prefs: PreferencesMap = {
    ...DEFAULT_PREFERENCES,
    starredMethods: { ...DEFAULT_PREFERENCES.starredMethods },
    classicBounds: { ...DEFAULT_PREFERENCES.classicBounds },
  };
  for (const entry of prefEntries) {
    if (entry.key === 'theme' && (entry.value === 'light' || entry.value === 'dark')) {
      prefs.theme = entry.value;
    } else if (entry.key === 'starredMethods' && typeof entry.value === 'object' && entry.value !== null) {
      prefs.starredMethods = { ...(entry.value as Record<string, string>) };
    } else if (entry.key === 'classicBounds' && typeof entry.value === 'object' && entry.value !== null) {
      prefs.classicBounds = entry.value as PreferencesMap['classicBounds'];
    } else if (entry.key === 'durationSec' && typeof entry.value === 'number') {
      prefs.durationSec = entry.value;
    } else if (entry.key === 'banditPolicy' && (entry.value === 'ucb1' || entry.value === 'thompson')) {
      prefs.banditPolicy = entry.value;
    } else if (entry.key === 'choiceMode80' && typeof entry.value === 'boolean') {
      prefs.choiceMode80 = entry.value;
    }
  }

  sessions.sort((a, b) => b.startedAt - a.startedAt);
  attempts.sort((a, b) => a.timestamp - b.timestamp);
  return { sessions, attempts, preferences: prefs };
}

export async function saveSessionWithAttempts(
  session: SessionRecord,
  attempts: readonly AttemptRecord[],
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['sessions', 'attempts'], 'readwrite');
  await tx.objectStore('sessions').put(session);
  const attStore = tx.objectStore('attempts');
  for (const a of attempts) {
    await attStore.put(a);
  }
  await tx.done;
}

export async function deleteSessionById(sessionId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['sessions', 'attempts'], 'readwrite');
  await tx.objectStore('sessions').delete(sessionId);
  const attStore = tx.objectStore('attempts');
  const index = attStore.index('by_sessionId');
  let cursor = await index.openCursor(IDBKeyRange.only(sessionId));
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.done;
}

export async function deleteSessionsByPrefix(prefix: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['sessions', 'attempts'], 'readwrite');
  const sStore = tx.objectStore('sessions');
  const aStore = tx.objectStore('attempts');

  let sCursor = await sStore.openCursor();
  while (sCursor) {
    if (sCursor.key.startsWith(prefix)) {
      await sCursor.delete();
    }
    sCursor = await sCursor.continue();
  }

  let aCursor = await aStore.openCursor();
  while (aCursor) {
    if (aCursor.value.sessionId.startsWith(prefix)) {
      await aCursor.delete();
    }
    aCursor = await aCursor.continue();
  }

  await tx.done;
}

export async function setPreference<K extends keyof PreferencesMap>(
  key: K,
  value: PreferencesMap[K],
): Promise<void> {
  const db = await getDb();
  await db.put('preferences', { key, value });
}

export async function replaceAllData(payload: {
  sessions: readonly SessionRecord[];
  attempts: readonly AttemptRecord[];
  preferences?: Partial<PreferencesMap>;
}): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['sessions', 'attempts', 'preferences'], 'readwrite');
  await tx.objectStore('sessions').clear();
  await tx.objectStore('attempts').clear();
  const sStore = tx.objectStore('sessions');
  const aStore = tx.objectStore('attempts');
  for (const s of payload.sessions) {
    await sStore.put(s);
  }
  for (const a of payload.attempts) {
    await aStore.put(a);
  }
  if (payload.preferences) {
    const pStore = tx.objectStore('preferences');
    for (const [k, v] of Object.entries(payload.preferences)) {
      if (v !== undefined) {
        await pStore.put({
          key: k as keyof PreferencesMap,
          value: v as PreferencesMap[keyof PreferencesMap],
        });
      }
    }
  }
  await tx.done;
}

export async function mergeImportedData(payload: {
  sessions: readonly SessionRecord[];
  attempts: readonly AttemptRecord[];
}): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['sessions', 'attempts'], 'readwrite');
  const sStore = tx.objectStore('sessions');
  const aStore = tx.objectStore('attempts');
  for (const s of payload.sessions) {
    await sStore.put(s);
  }
  for (const a of payload.attempts) {
    await aStore.put(a);
  }
  await tx.done;
}
