import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import {
  clearSettledOfflineQueueItemsForUser,
  deleteOfflineQueueItemForUser,
  getOfflineQueueItemsByUser,
  getOfflineQueueItemsByUserAndEvent,
  isIndexedDbAvailable,
  subscribeOfflineQueueChanges,
} from './offlineQueueDb';
import { syncOfflineQueueForUser } from './offlineSyncEngine';
import type { OfflineQueueItem, OfflineSyncRunSummary } from './types';

/** Bắt đầu tự đồng bộ trong vòng <= 10 giây khi có mạng trở lại (NFR-PERF-006 / QE-196). */
export const AUTO_SYNC_RECONNECT_DELAY_MS = 1_500;
export const AUTO_SYNC_POLL_INTERVAL_MS = 8_000;

const USER_INFO_STORAGE_KEY = 'qnu_events_user_info';
const ACCESS_TOKEN_STORAGE_KEY = 'qnu_events_access_token';

export function readOnlineStatus(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') {
    return true;
  }
  return navigator.onLine;
}

export function readStoredSessionUserId(): string | null {
  if (typeof sessionStorage === 'undefined') {
    return null;
  }
  try {
    const raw = sessionStorage.getItem(USER_INFO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { id?: unknown };
    return typeof parsed?.id === 'string' && parsed.id.trim() ? parsed.id : null;
  } catch {
    return null;
  }
}

export function hasStoredAccessToken(): boolean {
  if (typeof sessionStorage === 'undefined') {
    return false;
  }
  return Boolean(sessionStorage.getItem(ACCESS_TOKEN_STORAGE_KEY));
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() => readOnlineStatus());

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export interface UseOfflineQueueOptions {
  userId: string | null;
  eventId?: string;
  /** Bật bộ lập lịch tự động đồng bộ <= 10s (nên bật tại Shell OfflineQueueBar để tránh trùng timer). */
  enableAutoSync?: boolean;
  /** Chỉ cho phép gọi API sync khi phiên đăng nhập đang hợp lệ. */
  canSync?: boolean;
  onSyncCompleted?: (summary: OfflineSyncRunSummary) => void;
}

export function useOfflineQueue(options: UseOfflineQueueOptions) {
  const { userId, eventId, enableAutoSync = false, canSync = true, onSyncCompleted } = options;
  const queryClient = useContext(QueryClientContext);
  const isOnline = useOnlineStatus();

  const [items, setItems] = useState<OfflineQueueItem[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncSummary, setLastSyncSummary] = useState<OfflineSyncRunSummary | null>(null);
  const onSyncCompletedRef = useRef(onSyncCompleted);
  useEffect(() => {
    onSyncCompletedRef.current = onSyncCompleted;
  }, [onSyncCompleted]);

  const reloadItems = useCallback(async () => {
    if (!userId || !isIndexedDbAvailable()) {
      return;
    }
    try {
      const next = eventId
        ? await getOfflineQueueItemsByUserAndEvent(userId, eventId)
        : await getOfflineQueueItemsByUser(userId);
      setItems(next);
    } catch {
      setItems([]);
    }
  }, [userId, eventId]);

  useEffect(() => {
    if (!userId || !isIndexedDbAvailable()) {
      return;
    }
    let cancelled = false;
    const syncInitial = async () => {
      try {
        const next = eventId
          ? await getOfflineQueueItemsByUserAndEvent(userId, eventId)
          : await getOfflineQueueItemsByUser(userId);
        if (!cancelled) {
          setItems(next);
        }
      } catch {
        if (!cancelled) {
          setItems([]);
        }
      }
    };
    void syncInitial();
    const unsubscribe = subscribeOfflineQueueChanges(() => {
      void reloadItems();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [userId, eventId, reloadItems]);

  const visibleItems = userId && isIndexedDbAvailable() ? items : [];
  const pendingCount = visibleItems.filter(
    (item) => item.state === 'PENDING_SYNC' || item.state === 'SYNCING'
  ).length;
  const syncedCount = visibleItems.filter((item) => item.state === 'SYNCED').length;
  const rejectedCount = visibleItems.filter((item) => item.state === 'REJECTED').length;

  const syncNow = useCallback(async (): Promise<OfflineSyncRunSummary | null> => {
    if (!userId || !canSync || !readOnlineStatus()) {
      return null;
    }
    setIsSyncing(true);
    try {
      const summary = await syncOfflineQueueForUser(userId, eventId ? { eventId } : undefined);
      setLastSyncSummary(summary);
      await reloadItems();

      if (queryClient && summary.touchedEventIds.length > 0) {
        for (const touchedEventId of summary.touchedEventIds) {
          void queryClient.invalidateQueries({ queryKey: ['my-attendance', touchedEventId] });
          void queryClient.invalidateQueries({ queryKey: ['event', touchedEventId] });
        }
        void queryClient.invalidateQueries({ queryKey: ['history'] });
      }

      onSyncCompletedRef.current?.(summary);
      return summary;
    } finally {
      setIsSyncing(false);
    }
  }, [userId, canSync, eventId, reloadItems, queryClient]);

  // Tự động đồng bộ trong <= 10 giây khi trình duyệt trực tuyến và có mục PENDING_SYNC
  useEffect(() => {
    if (!enableAutoSync || !userId || !canSync || !isOnline || pendingCount === 0) {
      return;
    }

    const reconnectTimer = window.setTimeout(() => {
      void syncNow();
    }, AUTO_SYNC_RECONNECT_DELAY_MS);

    const pollTimer = window.setInterval(() => {
      if (readOnlineStatus()) {
        void syncNow();
      }
    }, AUTO_SYNC_POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible' && readOnlineStatus()) {
        void syncNow();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearTimeout(reconnectTimer);
      window.clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [enableAutoSync, userId, canSync, isOnline, pendingCount, syncNow]);

  const dismissItem = useCallback(
    async (clientAttemptId: string) => {
      if (!userId) return;
      await deleteOfflineQueueItemForUser(userId, clientAttemptId);
    },
    [userId]
  );

  const clearSettled = useCallback(async () => {
    if (!userId) return;
    await clearSettledOfflineQueueItemsForUser(userId);
  }, [userId]);

  return {
    items: visibleItems,
    isOnline,
    isSyncing,
    pendingCount,
    syncedCount,
    rejectedCount,
    lastSyncSummary,
    syncNow,
    reloadItems,
    dismissItem,
    clearSettled,
  };
}
