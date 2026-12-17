import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearSettledOfflineQueueItemsForUser,
  deleteOfflineQueueItemForUser,
  getOfflineQueueItemsByUser,
  getOfflineQueueItemsByUserAndEvent,
  resetOfflineQueueConnectionForTests,
  updateOfflineQueueItemForUser,
} from '../features/attendance/offline/offlineQueueDb';
import {
  enqueueOfflineEvidenceItem,
  enqueueOfflineGpsItem,
  enqueueOfflineQrItem,
} from '../features/attendance/offline/offlineSyncEngine';
import {
  computeOfflineEvidencePayloadSha256,
  computeOfflineGpsPayloadSha256,
  computeOfflineQrPayloadSha256,
} from '../features/attendance/offline/payloadHash';
import { OfflineQueueStorageError } from '../features/attendance/offline/types';
import { createMockIndexedDb, type MockIndexedDbController } from './helpers/mockIndexedDb';

const originalIndexedDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');

describe('offlineQueueDb & payloadHash (QE-33 / QE-196)', () => {
  let mockIdb: MockIndexedDbController;

  beforeEach(async () => {
    await resetOfflineQueueConnectionForTests();
    mockIdb = createMockIndexedDb();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: mockIdb.factory,
      configurable: true,
      writable: true,
    });
  });

  afterEach(async () => {
    await resetOfflineQueueConnectionForTests();
    mockIdb.clearAll();
    if (originalIndexedDb) {
      Object.defineProperty(globalThis, 'indexedDB', originalIndexedDb);
    } else {
      Reflect.deleteProperty(globalThis, 'indexedDB');
    }
  });

  it('1. Lưu bền vững vào IndexedDB và vẫn còn nguyên sau khi đóng/mở lại kết nối (mô phỏng reload trình duyệt)', async () => {
    const saved = await enqueueOfflineQrItem({
      userId: 'sv-user-A',
      eventId: 'evt-100',
      eventTitle: 'Hội thảo AI',
      token: 'qr1.evt-100.176535000.validSig',
      clientAttemptId: 'attempt-persist-1',
      capturedAt: '2026-12-10T09:00:00.000Z',
    });

    expect(saved.state).toBe('PENDING_SYNC');
    expect(saved.payloadSha256).toMatch(/^[0-9a-f]{64}$/);

    // Mô phỏng đóng & mở lại trình duyệt
    await resetOfflineQueueConnectionForTests();

    const loaded = await getOfflineQueueItemsByUser('sv-user-A');
    expect(loaded).toHaveLength(1);
    expect(loaded[0].clientAttemptId).toBe('attempt-persist-1');
    expect(loaded[0].token).toBe('qr1.evt-100.176535000.validSig');
    expect(loaded[0].state).toBe('PENDING_SYNC');
  });

  it('2. Cô lập chặt chẽ theo userId: đổi tài khoản SV A -> SV B tuyệt đối không đọc/sửa/xóa được mục của SV A', async () => {
    await enqueueOfflineQrItem({
      userId: 'sv-user-A',
      eventId: 'evt-100',
      token: 'qr1.evt-100.100.sigA',
      clientAttemptId: 'attempt-A-1',
    });

    const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' });
    await enqueueOfflineEvidenceItem({
      userId: 'sv-user-B',
      eventId: 'evt-100',
      file: blob,
      fileName: 'proof-B.jpg',
      clientAttemptId: 'attempt-B-1',
    });

    const itemsA = await getOfflineQueueItemsByUser('sv-user-A');
    const itemsB = await getOfflineQueueItemsByUser('sv-user-B');
    const eventItemsB = await getOfflineQueueItemsByUserAndEvent('sv-user-B', 'evt-100');

    expect(itemsA.map((i) => i.clientAttemptId)).toEqual(['attempt-A-1']);
    expect(itemsB.map((i) => i.clientAttemptId)).toEqual(['attempt-B-1']);
    expect(eventItemsB.map((i) => i.clientAttemptId)).toEqual(['attempt-B-1']);

    // SV B cố sửa hoặc xóa mục của SV A -> bị từ chối im lặng (trả null/false), mục của A còn nguyên
    const tamperedByB = await updateOfflineQueueItemForUser('sv-user-B', 'attempt-A-1', (cur) => ({
      ...cur,
      state: 'SYNCED',
    }));
    expect(tamperedByB).toBeNull();

    const deletedByB = await deleteOfflineQueueItemForUser('sv-user-B', 'attempt-A-1');
    expect(deletedByB).toBe(false);

    const stillA = await getOfflineQueueItemsByUser('sv-user-A');
    expect(stillA).toHaveLength(1);
    expect(stillA[0].state).toBe('PENDING_SYNC');
  });

  it('3. Khi ghi IndexedDB thất bại (QuotaExceededError), ném OfflineQueueStorageError và không tạo mục ảo (ATT-020)', async () => {
    mockIdb.failNextWrite(new Error('QuotaExceededError'));

    await expect(
      enqueueOfflineGpsItem({
        userId: 'sv-user-A',
        eventId: 'evt-200',
        coords: { latitude: 13.7589, longitude: 109.2183, accuracyMeters: 15 },
        clientAttemptId: 'attempt-fail-disk',
      })
    ).rejects.toBeInstanceOf(OfflineQueueStorageError);

    const items = await getOfflineQueueItemsByUser('sv-user-A');
    expect(items).toHaveLength(0);
  });

  it('4. clearSettledOfflineQueueItemsForUser chỉ dọn SYNCED và REJECTED, giữ nguyên PENDING_SYNC', async () => {
    await enqueueOfflineQrItem({
      userId: 'sv-user-A',
      eventId: 'evt-1',
      token: 'qr1.evt-1.1.a',
      clientAttemptId: 'p-1',
    });
    await enqueueOfflineQrItem({
      userId: 'sv-user-A',
      eventId: 'evt-1',
      token: 'qr1.evt-1.2.b',
      clientAttemptId: 's-1',
    });
    await updateOfflineQueueItemForUser('sv-user-A', 's-1', (cur) => ({ ...cur, state: 'SYNCED' }));

    const removed = await clearSettledOfflineQueueItemsForUser('sv-user-A');
    expect(removed).toBe(1);

    const remaining = await getOfflineQueueItemsByUser('sv-user-A');
    expect(remaining.map((i) => i.clientAttemptId)).toEqual(['p-1']);
  });

  it('5. Tính payloadSha256 chuẩn hóa xác định 100% cho OFFLINE_QR, OFFLINE_GPS và EVIDENCE', async () => {
    const qrHashA = await computeOfflineQrPayloadSha256('evt-1', '  qr1.evt-1.100.sig  ');
    const qrHashB = await computeOfflineQrPayloadSha256('evt-1', 'qr1.evt-1.100.sig');
    expect(qrHashA).toBe(qrHashB);
    expect(qrHashA).toMatch(/^[0-9a-f]{64}$/);

    // -0 và +0, cũng như định dạng ISO có/không .000Z đều cho cùng hash GPS
    const gpsHashA = await computeOfflineGpsPayloadSha256('evt-1', -0.0, 109.2183, 15.0, '2026-12-10T09:00:00Z');
    const gpsHashB = await computeOfflineGpsPayloadSha256('evt-1', 0.0, 109.2183, 15, '2026-12-10T09:00:00.000Z');
    expect(gpsHashA).toBe(gpsHashB);

    // Test vector dùng chung FE–BE tại các mốc nhị phân biên .005 (review PR #116 / #51)
    const sharedEventId = '11111111-1111-1111-1111-111111111111';
    const expectedParitySha = '852c265bfe030575fb2da38ab031ee373bb7272c452786d68dcda5d17f645aaf';
    const rawBoundaryHash = await computeOfflineGpsPayloadSha256(
      sharedEventId,
      13.7589005,
      109.2183005,
      1.005,
      '2026-12-10T09:00:00Z'
    );
    const quantizedBoundaryHash = await computeOfflineGpsPayloadSha256(
      sharedEventId,
      13.7589,
      109.2183,
      1.0,
      '2026-12-10T09:00:00Z'
    );
    expect(rawBoundaryHash).toBe(expectedParitySha);
    expect(quantizedBoundaryHash).toBe(expectedParitySha);

    const tinyNegHash = await computeOfflineGpsPayloadSha256(sharedEventId, -0.0000001, -0.0, 0.0, '2026-12-10T09:00:00Z');
    const zeroHash = await computeOfflineGpsPayloadSha256(sharedEventId, 0.0, 0.0, 0.0, '2026-12-10T09:00:00Z');
    expect(tinyNegHash).toBe(zeroHash);

    const savedGps = await enqueueOfflineGpsItem({
      userId: 'sv-user-A',
      eventId: sharedEventId,
      coords: { latitude: 13.7589005, longitude: 109.2183005, accuracyMeters: 1.005 },
      clientAttemptId: 'attempt-gps-parity',
      capturedAt: '2026-12-10T09:00:00Z',
    });
    expect(savedGps.latitude).toBe(13.7589);
    expect(savedGps.longitude).toBe(109.2183);
    expect(savedGps.accuracyMeters).toBe(1);
    expect(savedGps.payloadSha256).toBe(expectedParitySha);

    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' });
    const evHash = await computeOfflineEvidencePayloadSha256(blob);
    expect(evHash).toBe('9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a');
  });

  it('6. updateOfflineQueueItemForUser reject Promise sạch bằng OfflineQueueStorageError khi cố đổi userId', async () => {
    await enqueueOfflineQrItem({
      userId: 'sv-user-A',
      eventId: 'evt-owner-check',
      token: 'qr1.evt-owner-check.1.sig',
      clientAttemptId: 'attempt-owner-1',
    });

    await expect(
      updateOfflineQueueItemForUser('sv-user-A', 'attempt-owner-1', (cur) => ({
        ...cur,
        userId: 'sv-user-B',
      }))
    ).rejects.toBeInstanceOf(OfflineQueueStorageError);

    const itemsA = await getOfflineQueueItemsByUser('sv-user-A');
    expect(itemsA).toHaveLength(1);
    expect(itemsA[0].userId).toBe('sv-user-A');
  });
});
