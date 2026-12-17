import { OfflineQueueStorageError, type OfflineQueueItem } from './types';

export const OFFLINE_QUEUE_DB_NAME = 'qnu_events_offline_queue';
export const OFFLINE_QUEUE_DB_VERSION = 1;
export const OFFLINE_QUEUE_STORE_NAME = 'attendance_queue';
export const USER_INDEX_NAME = 'by_user';
export const USER_EVENT_INDEX_NAME = 'by_user_event';

type QueueChangeListener = () => void;

const listeners = new Set<QueueChangeListener>();
let openDbPromise: Promise<IDBDatabase> | null = null;

export function subscribeOfflineQueueChanges(listener: QueueChangeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyOfflineQueueChanged(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Không để lỗi ở một subscriber chặn các subscriber khác
    }
  }
}

export function isIndexedDbAvailable(): boolean {
  return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined' && globalThis.indexedDB !== null;
}

/**
 * Đóng kết nối IndexedDB đang mở (hữu ích khi test mô phỏng đóng/mở lại trình duyệt).
 */
export async function resetOfflineQueueConnectionForTests(): Promise<void> {
  if (openDbPromise) {
    try {
      const db = await openDbPromise;
      db.close();
    } catch {
      // Bỏ qua nếu kết nối trước đã lỗi
    } finally {
      openDbPromise = null;
    }
  }
}

function openOfflineQueueDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(
      new OfflineQueueStorageError(
        'Trình duyệt không hỗ trợ hoặc đang chặn IndexedDB. Chưa lưu được dữ liệu điểm danh ngoại tuyến.'
      )
    );
  }

  if (openDbPromise) {
    return openDbPromise;
  }

  openDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = globalThis.indexedDB.open(OFFLINE_QUEUE_DB_NAME, OFFLINE_QUEUE_DB_VERSION);
    } catch (err) {
      openDbPromise = null;
      reject(
        new OfflineQueueStorageError(
          'Không thể mở bộ nhớ ngoại tuyến IndexedDB. Chưa lưu được lượt điểm danh.',
          err
        )
      );
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OFFLINE_QUEUE_STORE_NAME)) {
        const store = db.createObjectStore(OFFLINE_QUEUE_STORE_NAME, {
          keyPath: 'clientAttemptId',
        });
        store.createIndex(USER_INDEX_NAME, 'userId', { unique: false });
        store.createIndex(USER_EVENT_INDEX_NAME, ['userId', 'eventId'], { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        openDbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      openDbPromise = null;
      reject(
        new OfflineQueueStorageError(
          'Không thể truy cập bộ nhớ ngoại tuyến IndexedDB. Chưa lưu được lượt điểm danh.',
          request.error
        )
      );
    };

    request.onblocked = () => {
      openDbPromise = null;
      reject(
        new OfflineQueueStorageError(
          'Bộ nhớ ngoại tuyến IndexedDB đang bị khóa bởi tab khác. Chưa lưu được lượt điểm danh.'
        )
      );
    };
  });

  return openDbPromise;
}

function sortByCreatedAtAsc(items: OfflineQueueItem[]): OfflineQueueItem[] {
  return [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * Lưu bền vững một bản ghi vào IndexedDB và CHỈ resolve sau khi {@code tx.oncomplete} xác nhận ghi thành công
 * (ATT-020 / UC019: không bao giờ báo "Chờ đồng bộ" nếu ghi đĩa thất bại).
 */
export async function putOfflineQueueItem(item: OfflineQueueItem): Promise<OfflineQueueItem> {
  if (!item.userId || !item.userId.trim()) {
    throw new OfflineQueueStorageError('Thiếu định danh tài khoản (userId) để lưu hàng đợi ngoại tuyến.');
  }
  if (!item.clientAttemptId || !item.clientAttemptId.trim()) {
    throw new OfflineQueueStorageError('Thiếu mã định danh bản ghi (clientAttemptId).');
  }

  const db = await openOfflineQueueDb();
  await new Promise<void>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(OFFLINE_QUEUE_STORE_NAME, 'readwrite');
    } catch (err) {
      reject(
        new OfflineQueueStorageError(
          'Không thể khởi tạo giao dịch ghi IndexedDB. Chưa lưu được lượt điểm danh.',
          err
        )
      );
      return;
    }

    let settled = false;
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(
        new OfflineQueueStorageError(
          'Ghi dữ liệu vào bộ nhớ ngoại tuyến thất bại (có thể hết dung lượng hoặc trình duyệt chặn lưu trữ). Chưa lưu được lượt điểm danh.',
          err
        )
      );
    };

    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error);

    try {
      const store = tx.objectStore(OFFLINE_QUEUE_STORE_NAME);
      const req = store.put(item);
      req.onerror = () => fail(req.error);
    } catch (err) {
      fail(err);
    }
  });

  notifyOfflineQueueChanged();
  return item;
}

export async function getOfflineQueueItemsByUser(userId: string): Promise<OfflineQueueItem[]> {
  if (!userId || !isIndexedDbAvailable()) {
    return [];
  }
  let db: IDBDatabase;
  try {
    db = await openOfflineQueueDb();
  } catch {
    return [];
  }

  const items = await new Promise<OfflineQueueItem[]>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_QUEUE_STORE_NAME, 'readonly');
    const store = tx.objectStore(OFFLINE_QUEUE_STORE_NAME);
    const index = store.index(USER_INDEX_NAME);
    const req = index.getAll(userId);
    req.onsuccess = () => {
      const raw = Array.isArray(req.result) ? (req.result as OfflineQueueItem[]) : [];
      // Phòng vệ kép: luôn lọc chặt theo đúng userId
      resolve(raw.filter((entry) => entry && entry.userId === userId));
    };
    req.onerror = () => reject(req.error);
  });

  return sortByCreatedAtAsc(items);
}

export async function getOfflineQueueItemsByUserAndEvent(
  userId: string,
  eventId: string
): Promise<OfflineQueueItem[]> {
  if (!userId || !eventId || !isIndexedDbAvailable()) {
    return [];
  }
  let db: IDBDatabase;
  try {
    db = await openOfflineQueueDb();
  } catch {
    return [];
  }

  const items = await new Promise<OfflineQueueItem[]>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_QUEUE_STORE_NAME, 'readonly');
    const store = tx.objectStore(OFFLINE_QUEUE_STORE_NAME);
    const index = store.index(USER_EVENT_INDEX_NAME);
    const req = index.getAll([userId, eventId]);
    req.onsuccess = () => {
      const raw = Array.isArray(req.result) ? (req.result as OfflineQueueItem[]) : [];
      resolve(raw.filter((entry) => entry && entry.userId === userId && entry.eventId === eventId));
    };
    req.onerror = () => reject(req.error);
  });

  return sortByCreatedAtAsc(items);
}

export async function updateOfflineQueueItemForUser(
  userId: string,
  clientAttemptId: string,
  updater: (current: OfflineQueueItem) => OfflineQueueItem
): Promise<OfflineQueueItem | null> {
  if (!userId || !clientAttemptId || !isIndexedDbAvailable()) {
    return null;
  }

  const db = await openOfflineQueueDb();
  let updated: OfflineQueueItem | null = null;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_QUEUE_STORE_NAME, 'readwrite');
    const store = tx.objectStore(OFFLINE_QUEUE_STORE_NAME);
    const getReq = store.get(clientAttemptId);

    getReq.onsuccess = () => {
      try {
        const current = getReq.result as OfflineQueueItem | undefined;
        // Chỉ cho phép cập nhật mục thuộc đúng userId (cô lập tài khoản)
        if (!current || current.userId !== userId) {
          return;
        }
        const nextItem = updater(current);
        if (nextItem.userId !== userId) {
          reject(new OfflineQueueStorageError('Không được thay đổi chủ sở hữu mục hàng đợi.'));
          try {
            tx.abort();
          } catch {
            // Bỏ qua nếu transaction đã kết thúc
          }
          return;
        }
        updated = nextItem;
        store.put(updated);
      } catch (err) {
        reject(err);
        try {
          tx.abort();
        } catch {
          // Bỏ qua nếu transaction đã kết thúc
        }
      }
    };
    getReq.onerror = () => reject(getReq.error);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new OfflineQueueStorageError('Giao dịch cập nhật hàng đợi ngoại tuyến bị hủy.'));
  });

  if (updated) {
    notifyOfflineQueueChanged();
  }
  return updated;
}

export async function deleteOfflineQueueItemForUser(
  userId: string,
  clientAttemptId: string
): Promise<boolean> {
  if (!userId || !clientAttemptId || !isIndexedDbAvailable()) {
    return false;
  }

  const db = await openOfflineQueueDb();
  let deleted = false;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_QUEUE_STORE_NAME, 'readwrite');
    const store = tx.objectStore(OFFLINE_QUEUE_STORE_NAME);
    const getReq = store.get(clientAttemptId);

    getReq.onsuccess = () => {
      const current = getReq.result as OfflineQueueItem | undefined;
      if (!current || current.userId !== userId) {
        return;
      }
      deleted = true;
      store.delete(clientAttemptId);
    };
    getReq.onerror = () => reject(getReq.error);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

  if (deleted) {
    notifyOfflineQueueChanged();
  }
  return deleted;
}

export async function clearSettledOfflineQueueItemsForUser(userId: string): Promise<number> {
  const items = await getOfflineQueueItemsByUser(userId);
  const settledIds = items
    .filter((item) => item.state === 'SYNCED' || item.state === 'REJECTED')
    .map((item) => item.clientAttemptId);

  let removed = 0;
  for (const id of settledIds) {
    const ok = await deleteOfflineQueueItemForUser(userId, id);
    if (ok) removed += 1;
  }
  return removed;
}
