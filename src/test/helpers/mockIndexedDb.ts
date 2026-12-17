/**
 * In-memory IndexedDB shim dùng cho Vitest / jsdom nhằm kiểm thử trực tiếp code {@code offlineQueueDb.ts}
 * (gồm mở/đóng kết nối, index đơn & kép ['userId', 'eventId'], bền vững qua reload và giả lập lỗi ghi đĩa ATT-020).
 */

type KeyPath = string | string[];

interface StoreSchema {
  keyPath: string;
  indexes: Map<string, KeyPath>;
  records: Map<string, unknown>;
}

function extractKey(record: unknown, keyPath: KeyPath): unknown {
  if (!record || typeof record !== 'object') return undefined;
  const obj = record as Record<string, unknown>;
  if (Array.isArray(keyPath)) {
    return keyPath.map((part) => obj[part]);
  }
  return obj[keyPath];
}

function keysEqual(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((val, idx) => val === b[idx]);
  }
  return a === b;
}

function cloneRecord<T>(value: T): T {
  if (!value || typeof value !== 'object') return value;
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    copy[k] = v;
  }
  return copy as T;
}

export interface MockIndexedDbController {
  factory: IDBFactory;
  failNextWrite: (error?: Error) => void;
  clearAll: () => void;
}

export function createMockIndexedDb(): MockIndexedDbController {
  const databases = new Map<string, { version: number; stores: Map<string, StoreSchema> }>();
  let nextWriteError: Error | null = null;

  function scheduleMicrotask(fn: () => void) {
    queueMicrotask(fn);
  }

  function makeDbHandle(dbEntry: { version: number; stores: Map<string, StoreSchema> }): IDBDatabase {
    const objectStoreNames = {
      contains: (name: string) => dbEntry.stores.has(name),
      get length() {
        return dbEntry.stores.size;
      },
      item: (index: number) => Array.from(dbEntry.stores.keys())[index] ?? null,
    } as unknown as DOMStringList;

    const handle = {
      name: '',
      version: dbEntry.version,
      objectStoreNames,
      onversionchange: null as ((ev: Event) => void) | null,
      close: () => {
        // Giữ nguyên dữ liệu trong databases map để mô phỏng dữ liệu bền vững sau khi đóng tab
      },
      createObjectStore: (name: string, options?: IDBObjectStoreParameters) => {
        const schema: StoreSchema = {
          keyPath: typeof options?.keyPath === 'string' ? options.keyPath : 'id',
          indexes: new Map(),
          records: new Map(),
        };
        dbEntry.stores.set(name, schema);
        return {
          createIndex: (indexName: string, keyPath: KeyPath) => {
            schema.indexes.set(indexName, keyPath);
            return {} as IDBIndex;
          },
        } as unknown as IDBObjectStore;
      },
      transaction: (storeName: string | string[], mode: IDBTransactionMode = 'readonly') => {
        const targetName = Array.isArray(storeName) ? storeName[0] : storeName;
        const schema = dbEntry.stores.get(targetName);
        if (!schema) {
          throw new Error(`Object store not found: ${targetName}`);
        }

        let pendingOps = 0;
        let failed = false;
        const tx: Record<string, unknown> = {
          mode,
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          abort: () => {
            if (failed) return;
            failed = true;
            if (typeof tx.onabort === 'function') {
              (tx.onabort as () => void)();
            }
          },
        };

        const maybeComplete = () => {
          if (failed || pendingOps > 0) return;
          scheduleMicrotask(() => {
            if (!failed && pendingOps === 0 && typeof tx.oncomplete === 'function') {
              (tx.oncomplete as () => void)();
            }
          });
        };

        const failTx = (err: Error, req?: Record<string, unknown>) => {
          if (failed) return;
          failed = true;
          tx.error = err;
          if (req) {
            req.error = err;
            if (typeof req.onerror === 'function') {
              (req.onerror as () => void)();
            }
          }
          if (typeof tx.onerror === 'function') {
            (tx.onerror as () => void)();
          }
          if (typeof tx.onabort === 'function') {
            (tx.onabort as () => void)();
          }
        };

        const objectStore = () => ({
          put: (value: unknown) => {
            pendingOps += 1;
            const req: Record<string, unknown> = { result: undefined, error: null, onsuccess: null, onerror: null };
            scheduleMicrotask(() => {
              pendingOps -= 1;
              if (nextWriteError) {
                const err = nextWriteError;
                nextWriteError = null;
                failTx(err, req);
                return;
              }
              const key = String(extractKey(value, schema.keyPath));
              schema.records.set(key, cloneRecord(value));
              req.result = key;
              if (typeof req.onsuccess === 'function') {
                (req.onsuccess as () => void)();
              }
              maybeComplete();
            });
            return req as unknown as IDBRequest;
          },
          get: (key: IDBValidKey) => {
            pendingOps += 1;
            const req: Record<string, unknown> = { result: undefined, error: null, onsuccess: null, onerror: null };
            scheduleMicrotask(() => {
              pendingOps -= 1;
              const found = schema.records.get(String(key));
              req.result = found ? cloneRecord(found) : undefined;
              if (typeof req.onsuccess === 'function') {
                (req.onsuccess as () => void)();
              }
              maybeComplete();
            });
            return req as unknown as IDBRequest;
          },
          delete: (key: IDBValidKey) => {
            pendingOps += 1;
            const req: Record<string, unknown> = { result: undefined, error: null, onsuccess: null, onerror: null };
            scheduleMicrotask(() => {
              pendingOps -= 1;
              schema.records.delete(String(key));
              if (typeof req.onsuccess === 'function') {
                (req.onsuccess as () => void)();
              }
              maybeComplete();
            });
            return req as unknown as IDBRequest;
          },
          index: (indexName: string) => {
            const indexKeyPath = schema.indexes.get(indexName);
            if (!indexKeyPath) {
              throw new Error(`Index not found: ${indexName}`);
            }
            return {
              getAll: (query?: unknown) => {
                pendingOps += 1;
                const req: Record<string, unknown> = { result: [], error: null, onsuccess: null, onerror: null };
                scheduleMicrotask(() => {
                  pendingOps -= 1;
                  const all = Array.from(schema.records.values());
                  const matched =
                    query === undefined
                      ? all
                      : all.filter((rec) => keysEqual(extractKey(rec, indexKeyPath), query));
                  req.result = matched.map((rec) => cloneRecord(rec));
                  if (typeof req.onsuccess === 'function') {
                    (req.onsuccess as () => void)();
                  }
                  maybeComplete();
                });
                return req as unknown as IDBRequest;
              },
            };
          },
        });

        tx.objectStore = objectStore;
        return tx as unknown as IDBTransaction;
      },
    };

    return handle as unknown as IDBDatabase;
  }

  const factory = {
    open: (name: string, version = 1) => {
      const req: Record<string, unknown> = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };

      scheduleMicrotask(() => {
        let entry = databases.get(name);
        const needsUpgrade = !entry || entry.version < version;
        if (!entry) {
          entry = { version, stores: new Map() };
          databases.set(name, entry);
        } else if (needsUpgrade) {
          entry.version = version;
        }

        const handle = makeDbHandle(entry);
        req.result = handle;

        if (needsUpgrade && typeof req.onupgradeneeded === 'function') {
          (req.onupgradeneeded as () => void)();
        }
        if (typeof req.onsuccess === 'function') {
          (req.onsuccess as () => void)();
        }
      });

      return req as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;

  return {
    factory,
    failNextWrite: (error = new Error('QuotaExceededError: storage full')) => {
      nextWriteError = error;
    },
    clearAll: () => {
      databases.clear();
      nextWriteError = null;
    },
  };
}
