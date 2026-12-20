/// <reference types="node" />
import { hash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildOfflineSyncChunks,
  MAX_OFFLINE_MULTIPART_BYTES,
  mapOfflineReasonCodeToMessage,
} from '../features/attendance/offline/offlineSyncEngine';
import {
  computeOfflineEvidencePayloadSha256,
  computeOfflineGpsPayloadSha256,
  computeOfflineQrPayloadSha256,
} from '../features/attendance/offline/payloadHash';
import type { OfflineQueueItem } from '../features/attendance/offline/types';

const eventId = '2f24a531-7c9e-4c69-a071-2ce9db594be7';
const capturedAt = '2026-12-18T10:30:00.000Z';
const multipartLimit = MAX_OFFLINE_MULTIPART_BYTES;

function queueItem(index: number, fields: Partial<OfflineQueueItem> = {}): OfflineQueueItem {
  return {
    clientAttemptId: String(index),
    userId: 'student-a',
    eventId,
    method: 'OFFLINE_QR',
    capturedAt,
    createdAt: capturedAt,
    payloadSha256: 'payload-checksum',
    state: 'PENDING_SYNC',
    retryCount: 0,
    ...fields,
  };
}

type BatchInput = 'qr' | 'gps' | number | { blobBytes: number; storedBytes: number };

function batchItem(input: BatchInput, index: number): OfflineQueueItem {
  if (typeof input === 'number') {
    return queueItem(index, { method: 'EVIDENCE', fileSizeBytes: input });
  }
  if (typeof input === 'object') {
    return queueItem(index, {
      method: 'EVIDENCE',
      fileBlob: new Blob([new Uint8Array(input.blobBytes)]),
      fileSizeBytes: input.storedBytes,
    });
  }
  return queueItem(index, { method: input === 'gps' ? 'OFFLINE_GPS' : 'OFFLINE_QR' });
}

function expectChunks(items: OfflineQueueItem[], lengths: number[]) {
  const chunks = buildOfflineSyncChunks(items);
  expect(chunks.map((chunk) => chunk.length)).toEqual(lengths);
  expect(chunks.flat().map((item) => item.clientAttemptId)).toEqual(
    items.map((item) => item.clientAttemptId)
  );
}

function sha256Hex(input: string | Uint8Array) {
  return hash('sha256', input, 'hex');
}

describe('offline batch boundaries (QE-33, QE-78)', () => {
  it.each([
    [0, []],
    [1, [1]],
    [19, [19]],
    [20, [20]],
    [21, [20, 1]],
    [39, [20, 19]],
    [40, [20, 20]],
    [41, [20, 20, 1]],
  ])('keeps FIFO when splitting %i QR/GPS items', (count, lengths) => {
    const items = Array.from({ length: count }, (_, index) => batchItem(index % 2 ? 'gps' : 'qr', index));
    expectChunks(items, lengths);
  });

  const byteCases: { name: string; inputs: BatchInput[]; lengths: number[] }[] = [
    { name: 'one image one byte under limit', inputs: [multipartLimit - 1], lengths: [1] },
    { name: 'one image exactly at limit with QR and GPS', inputs: ['qr', multipartLimit, 'gps'], lengths: [3] },
    { name: 'two images totaling exactly the limit', inputs: [multipartLimit - 1, 1], lengths: [2] },
    { name: 'two images exceeding the limit by one byte', inputs: [multipartLimit, 1], lengths: [1, 1] },
    { name: 'three images use a fresh byte budget after a split', inputs: [multipartLimit - 2, 3, multipartLimit - 3], lengths: [1, 2] },
    { name: 'zero-byte metadata does not consume room at the limit', inputs: [multipartLimit, 0, 'gps'], lengths: [3] },
    { name: 'oversize image stays alone before QR', inputs: [multipartLimit + 1, 'qr'], lengths: [1, 1] },
    { name: 'oversize image stays alone between GPS and QR', inputs: ['gps', multipartLimit + 1, 'qr'], lengths: [1, 1, 1] },
    { name: 'consecutive oversize images each stay alone', inputs: [multipartLimit + 1, multipartLimit + 6], lengths: [1, 1] },
    { name: 'oversize image does not consume the following batch budget', inputs: [multipartLimit + 1, multipartLimit - 1, 1], lengths: [1, 2] },
    { name: 'actual blob is smaller than stale stored size', inputs: [multipartLimit - 1, { blobBytes: 1, storedBytes: 500 }], lengths: [2] },
    { name: 'actual blob is larger than stale stored size', inputs: [multipartLimit - 1, { blobBytes: 2, storedBytes: 1 }], lengths: [1, 1] },
    { name: 'empty actual blob still takes precedence over stored size', inputs: [multipartLimit, { blobBytes: 0, storedBytes: 500 }], lengths: [2] },
    { name: 'count limit also applies when byte budget is available', inputs: [...Array<BatchInput>(19).fill('gps'), 1, 1], lengths: [20, 1] },
    { name: 'count and byte limits can be reached by the same item', inputs: [...Array<BatchInput>(19).fill('qr'), multipartLimit, 'gps'], lengths: [20, 1] },
    { name: 'byte split occurs before count limit', inputs: [...Array<BatchInput>(17).fill('qr'), multipartLimit, 1, 'gps'], lengths: [18, 2] },
  ];

  it.each(byteCases)('$name', ({ inputs, lengths }) => {
    expectChunks(inputs.map(batchItem), lengths);
  });

  it('ignores stale evidence byte metadata on QR and GPS records', () => {
    const items = [
      queueItem(0, { fileSizeBytes: multipartLimit * 2 }),
      queueItem(1, { method: 'OFFLINE_GPS', fileSizeBytes: multipartLimit * 2 }),
      batchItem(multipartLimit, 2),
    ];
    expectChunks(items, [3]);
  });
});

describe('offline sync feedback (QE-33, QE-76, QE-77, QE-78)', () => {
  it.each([
    ['OFFLINE_SYNC_WINDOW_EXPIRED', '24 giờ'],
    ['QR_EXPIRED', 'ngoài khung giờ'],
    ['QR_BAD_SIGNATURE', 'chữ ký'],
    ['QR_MALFORMED', 'không hợp lệ'],
    ['QR_WRONG_EVENT', 'không thuộc sự kiện'],
    ['QR_FROM_FUTURE', 'tương lai'],
    ['GPS_OUT_OF_RANGE', 'ngoài bán kính'],
    ['GPS_NOT_CONFIGURED', 'chưa được cấu hình'],
    ['INVALID_EVIDENCE_FILE', 'JPEG/PNG'],
    ['FILE_TOO_LARGE', 'Tổng dung lượng'],
    ['ALREADY_CHECKED_IN', 'điểm danh hợp lệ'],
    ['ATTEMPT_LIMIT_REACHED', '3 lượt'],
    ['NOT_REGISTERED', 'đăng ký chính thức'],
    ['ATTENDANCE_NOT_OPEN', 'đóng cổng'],
    ['EVENT_NOT_PUBLISHED', 'chưa được công bố'],
    ['VERSION_CONFLICT', 'đang chờ Ban cán sự'],
    ['FORBIDDEN', 'không cho phép đồng bộ'],
  ])('explains %s from the server', (reasonCode, message) => {
    expect(mapOfflineReasonCodeToMessage(reasonCode)).toContain(message);
  });

  it.each([
    ['PAYLOAD_INTEGRITY_MISMATCH', 'payloadSha256'],
    ['OFFLINE_SYNC_DISABLED', 'không cho phép đồng bộ'],
    ['CLIENT_TIMESTAMP_IN_FUTURE', 'vượt quá thời gian'],
    ['CAPTURED_OUTSIDE_ATTENDANCE_WINDOW', 'ngoài khung giờ'],
    ['IDEMPOTENCY_PAYLOAD_MISMATCH', 'lượt thử đã được dùng'],
  ])('uses detail %s when the main reason is generic', (detailReason, message) => {
    expect(mapOfflineReasonCodeToMessage('VALIDATION_FAILED', '  ', { detailReason })).toContain(message);
  });

  it.each([undefined, null, '', 'NEW_SERVER_CODE'])('handles unknown reason %s', (reasonCode) => {
    expect(mapOfflineReasonCodeToMessage(reasonCode)).toContain('máy chủ từ chối');
  });

  it.each([
    ['QR_EXPIRED', 'Mã đã hết hạn theo máy chủ.'],
    ['INVALID_EVIDENCE_FILE', 'Ảnh vượt giới hạn của sự kiện.'],
  ])('keeps explicit server text for %s', (reasonCode, serverMessage) => {
    expect(mapOfflineReasonCodeToMessage(reasonCode, serverMessage)).toBe(serverMessage);
  });

  it.each([
    [10.01, 10, '10.01 m'],
    [25.001, 25, '25.01 m'],
    [50.051, 50, '50.1 m'],
    [100.34, 100, '100.3 m'],
    [500.001, 500, '500.01 m'],
    [501, 500, '501.0 m'],
  ])('shows %s m above a %s m GPS radius without rounding below it', (distanceMeters, allowedRadiusMeters, label) => {
    const message = mapOfflineReasonCodeToMessage('GPS_OUT_OF_RANGE', 'Generic rejection', {
      distanceMeters, allowedRadiusMeters,
    });

    expect(message).toContain(label);
    expect(message).toContain(`(${allowedRadiusMeters} m)`);
  });

  it.each([
    { distanceMeters: 50.01 },
    { allowedRadiusMeters: 50 },
    { distanceMeters: null, allowedRadiusMeters: 50 },
  ])('falls back to the supplied message when GPS metadata is incomplete (%j)', (options) => {
    expect(mapOfflineReasonCodeToMessage('GPS_OUT_OF_RANGE', 'Generic rejection', options)).toBe('Generic rejection');
  });
});

describe('offline payload format (QE-76, QE-77, QE-78)', () => {
  it.each([
    ['camera scan', 'qr1.event.900.scan-result', 'qr1.event.900.scan-result'],
    ['trailing scanner newline', 'qr1.event.900.scan-result\r\n', 'qr1.event.900.scan-result'],
    ['pasted with indentation', '\t qr1.event.900.scan-result ', 'qr1.event.900.scan-result'],
    ['nonbreaking space from clipboard', '\u00a0qr1.event.900.scan-result\u00a0', 'qr1.event.900.scan-result'],
    ['internal characters remain intact', ' qr1.event.900.scan result ', 'qr1.event.900.scan result'],
  ])('canonicalizes QR input from %s', async (_name, input, canonical) => {
    await expect(computeOfflineQrPayloadSha256(eventId, input)).resolves.toBe(
      sha256Hex(`OFFLINE_QR|${eventId}|${canonical}`)
    );
  });

  it.each([
    ['zero and negative zero', -0, 0, -0, capturedAt, '0.000000|0.000000|0.00|1797589800000'],
    ['coordinate extrema', -90, 180, 12, capturedAt, '-90.000000|180.000000|12.00|1797589800000'],
    ['opposite extrema', 90, -180, 100, capturedAt, '90.000000|-180.000000|100.00|1797589800000'],
    ['sub-microdegree negative latitude', -0.0000004, 109, 5, capturedAt, '0.000000|109.000000|5.00|1797589800000'],
    ['sub-microdegree positive longitude', 13, 0.0000004, 1, capturedAt, '13.000000|0.000000|1.00|1797589800000'],
    ['round coordinates in both directions', 13.1234567, -109.7654321, 8.125, capturedAt, '13.123457|-109.765432|8.13|1797589800000'],
    ['timezone offset and fractional time', 13, 109, 1.005, '2026-12-18T17:30:00.027+07:00', '13.000000|109.000000|1.00|1797589800027'],
    ['Unix epoch timestamp', 13, 109, 12.5, '1970-01-01T00:00:00.000Z', '13.000000|109.000000|12.50|0'],
  ])('matches the GPS wire payload for %s', async (_name, latitude, longitude, accuracy, time, payload) => {
    await expect(computeOfflineGpsPayloadSha256(eventId, latitude, longitude, accuracy, time)).resolves.toBe(
      sha256Hex(`OFFLINE_GPS|${eventId}|${payload}`)
    );
  });

  it.each(['', 'not a timestamp', '2026-15-18T10:30:00.000Z'])('rejects invalid GPS timestamp %j', async (time) => {
    await expect(computeOfflineGpsPayloadSha256(eventId, 13, 109, 10, time)).rejects.toThrow('capturedAt');
  });

  it.each([
    ['empty blob', new Uint8Array()],
    ['JPEG bytes include zeros', Uint8Array.of(255, 216, 255, 224, 0, 16)],
    ['PNG signature and length', Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13)],
    ['binary bytes spanning two digest blocks', Uint8Array.from({ length: 65 }, (_, index) => index + 128)],
  ])('hashes the exact evidence bytes for %s', async (_name, bytes) => {
    await expect(computeOfflineEvidencePayloadSha256(new Blob([bytes]))).resolves.toBe(sha256Hex(bytes));
  });

  it('does not include the file name, MIME type, or last modified time in the evidence payload', async () => {
    const content = Uint8Array.of(0, 255, 9, 16);
    const first = new File([content], 'first.jpg', { type: 'image/jpeg', lastModified: 1 });
    const second = new File([content], 'second.png', { type: 'image/png', lastModified: 2 });

    await expect(computeOfflineEvidencePayloadSha256(first)).resolves.toBe(sha256Hex(content));
    await expect(computeOfflineEvidencePayloadSha256(second)).resolves.toBe(sha256Hex(content));
  });
});
