import { useCallback, useSyncExternalStore } from 'react';
import type { StoredRestrictionState, StudentPenalizedDetails } from './types';

const STORAGE_PREFIX = 'qnu_events_restriction_state:';
const EMPTY_STATE: StoredRestrictionState = Object.freeze({});

const listeners = new Set<() => void>();
const snapshotCache = new Map<string, { raw: string | null; value: StoredRestrictionState }>();

export function restrictionStorageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

function readState(userId: string | undefined | null): StoredRestrictionState {
  if (!userId || typeof sessionStorage === 'undefined') {
    return EMPTY_STATE;
  }
  const key = restrictionStorageKey(userId);
  const raw = sessionStorage.getItem(key);
  const cached = snapshotCache.get(key);
  if (cached && cached.raw === raw) {
    return cached.value;
  }
  if (!raw) {
    snapshotCache.set(key, { raw: null, value: EMPTY_STATE });
    return EMPTY_STATE;
  }
  try {
    const parsed = JSON.parse(raw) as StoredRestrictionState;
    const normalized: StoredRestrictionState = {
      penalty: parsed?.penalty ?? null,
      clearedAtMs: typeof parsed?.clearedAtMs === 'number' ? parsed.clearedAtMs : null,
    };
    snapshotCache.set(key, { raw, value: normalized });
    return normalized;
  } catch {
    snapshotCache.set(key, { raw, value: EMPTY_STATE });
    return EMPTY_STATE;
  }
}

function writeState(userId: string, next: StoredRestrictionState) {
  if (typeof sessionStorage === 'undefined') return;
  const key = restrictionStorageKey(userId);
  const raw = JSON.stringify(next);
  sessionStorage.setItem(key, raw);
  snapshotCache.set(key, { raw, value: next });
  notifyListeners();
}

export function recordRuntimePenalty(
  userId: string | undefined | null,
  details: StudentPenalizedDetails,
  detectedAtMs: number = Date.now()
): void {
  if (!userId) return;
  const prev = readState(userId);
  writeState(userId, {
    ...prev,
    penalty: {
      restrictionId: details.restrictionId,
      sourceEventId: details.sourceEventId,
      bannedUntil: details.bannedUntil,
      detectedAtMs,
    },
  });
}

export function markRestrictionCleared(
  userId: string | undefined | null,
  clearedAtMs: number = Date.now()
): void {
  if (!userId) return;
  writeState(userId, {
    penalty: null,
    clearedAtMs,
  });
}

export function clearStoredRestrictionStates(): void {
  snapshotCache.clear();
  if (typeof sessionStorage === 'undefined') return;
  const keysToRemove: string[] = [];
  for (let i = 0; i < sessionStorage.length; i += 1) {
    const key = sessionStorage.key(i);
    if (key && key.startsWith(STORAGE_PREFIX)) {
      keysToRemove.push(key);
    }
  }
  for (const key of keysToRemove) {
    sessionStorage.removeItem(key);
  }
  notifyListeners();
}

export function useRuntimeRestrictionState(
  userId: string | undefined | null
): StoredRestrictionState {
  const getSnapshot = useCallback(() => readState(userId), [userId]);
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_STATE);
}
