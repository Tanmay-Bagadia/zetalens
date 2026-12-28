import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeGlobalMedian, computeOpMedians } from '../engine/analytics';
import {
  DEFAULT_PREFERENCES,
  type AttemptRecord,
  type PreferencesMap,
  type SessionRecord,
} from '../engine/types';
import {
  deleteSessionById,
  loadAllData,
  mergeImportedData,
  replaceAllData,
  saveSessionWithAttempts,
  setPreference,
} from '../storage/db';

export function useStore() {
  const [ready, setReady] = useState(false);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [preferences, setPreferences] = useState<PreferencesMap>(DEFAULT_PREFERENCES);
  const [error, setError] = useState<string | null>(null);
  const prefsRef = useRef<PreferencesMap>(preferences);
  prefsRef.current = preferences;

  const reload = useCallback(async () => {
    try {
      const data = await loadAllData();
      setSessions(data.sessions);
      setAttempts(data.attempts);
      setPreferences(data.preferences);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open local database.');
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const opMedians = useMemo(() => computeOpMedians(attempts), [attempts]);
  const globalMedian = useMemo(() => computeGlobalMedian(attempts), [attempts]);

  const persistSession = useCallback(
    async (session: SessionRecord, sessionAttempts: readonly AttemptRecord[]) => {
      setSessions((prev) => [session, ...prev.filter((s) => s.id !== session.id)].sort((a, b) => b.startedAt - a.startedAt));
      setAttempts((prev) => [...prev, ...sessionAttempts]);
      try {
        await saveSessionWithAttempts(session, sessionAttempts);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save session to IndexedDB.');
      }
    },
    [],
  );

  const removeSession = useCallback(async (sessionId: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    setAttempts((prev) => prev.filter((a) => a.sessionId !== sessionId));
    await deleteSessionById(sessionId);
  }, []);

  const updatePref = useCallback(
    async <K extends keyof PreferencesMap>(key: K, value: PreferencesMap[K]) => {
      setPreferences((prev) => ({ ...prev, [key]: value }));
      try {
        await setPreference(key, value);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save preference.');
      }
    },
    [],
  );

  const toggleStarredMethod = useCallback(
    async (patternKey: string, methodId: string) => {
      const copy = { ...prefsRef.current.starredMethods };
      if (copy[patternKey] === methodId) {
        delete copy[patternKey];
      } else {
        copy[patternKey] = methodId;
      }
      prefsRef.current = { ...prefsRef.current, starredMethods: copy };
      setPreferences((prev) => ({ ...prev, starredMethods: copy }));
      try {
        await setPreference('starredMethods', copy);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save starred method.');
      }
    },
    [],
  );

  const importData = useCallback(
    async (
      payload: {
        sessions: readonly SessionRecord[];
        attempts: readonly AttemptRecord[];
        preferences?: Partial<PreferencesMap>;
      },
      mode: 'merge' | 'replace',
    ) => {
      if (mode === 'replace') {
        await replaceAllData(payload);
      } else {
        await mergeImportedData(payload);
      }
      await reload();
    },
    [reload],
  );

  return {
    ready,
    sessions,
    attempts,
    preferences,
    opMedians,
    globalMedian,
    error,
    setError,
    persistSession,
    removeSession,
    updatePref,
    toggleStarredMethod,
    importData,
    reload,
  };
}
