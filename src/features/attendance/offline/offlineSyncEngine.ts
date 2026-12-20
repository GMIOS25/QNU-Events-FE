import { ApiErrorException } from '../../../api/client';
import { syncOfflineAttendance } from '../../../api/events';
import { createIdempotencyKey } from '../../../lib/idempotency';
import { formatDistanceMeters } from '../gpsUtils';
import type {
  GpsCheckInRequest,
  OfflineSyncItemRequest,
  OfflineSyncItemResult,
} from '../../events/types';
import {
  getOfflineQueueItemsByUser,
  putOfflineQueueItem,
  updateOfflineQueueItemForUser,
} from './offlineQueueDb';
import {
  computeOfflineEvidencePayloadSha256,
  computeOfflineGpsPayloadSha256,
  computeOfflineQrPayloadSha256,
  quantizeDecimal,
} from './payloadHash';
import type { OfflineQueueItem, OfflineSyncRunSummary } from './types';

export const MAX_OFFLINE_SYNC_BATCH_SIZE = 20;
/**
 * Trần tổng dung lượng tệp mỗi batch multipart (8 MiB < trần 12 MB của Spring multipart)
 * để tránh lỗi vượt giới hạn tải lên làm từ chối oan cả lô khi đồng bộ nhiều ảnh minh chứng.
 */
export const MAX_OFFLINE_MULTIPART_BYTES = 8 * 1024 * 1024;

const inFlightByUser = new Map<string, Promise<OfflineSyncRunSummary>>();

/**
 * Tách danh sách mục hàng đợi của cùng một sự kiện thành các batch giữ nguyên thứ tự FIFO:
 * - Giữ nguyên khả năng gửi batch hỗn hợp (QR/GPS + EVIDENCE) khi tổng dung lượng ảnh còn nằm trong ngưỡng an toàn.
 * - Giới hạn số lượng <= {@code MAX_OFFLINE_SYNC_BATCH_SIZE} và tổng dung lượng tệp <= {@code MAX_OFFLINE_MULTIPART_BYTES},
 *   đồng thời cô lập tệp vượt ngưỡng để không làm ảnh hưởng các mục khác.
 */
export function buildOfflineSyncChunks(items: OfflineQueueItem[]): OfflineQueueItem[][] {
  const chunks: OfflineQueueItem[][] = [];
  let currentChunk: OfflineQueueItem[] = [];
  let currentBytes = 0;

  const flush = () => {
    if (currentChunk.length > 0) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentBytes = 0;
    }
  };

  for (const item of items) {
    const itemBytes = item.method === 'EVIDENCE' ? (item.fileBlob?.size ?? item.fileSizeBytes ?? 0) : 0;

    if (currentChunk.length > 0) {
      const countExceeded = currentChunk.length >= MAX_OFFLINE_SYNC_BATCH_SIZE;
      const bytesExceeded =
        (itemBytes > 0 && currentBytes + itemBytes > MAX_OFFLINE_MULTIPART_BYTES) ||
        currentBytes > MAX_OFFLINE_MULTIPART_BYTES;

      if (countExceeded || bytesExceeded) {
        flush();
      }
    }

    currentChunk.push(item);
    currentBytes += itemBytes;
  }

  flush();
  return chunks;
}

export function mapOfflineReasonCodeToMessage(
  reasonCode?: string | null,
  fallbackMessage?: string | null,
  options?: {
    detailReason?: string | null;
    distanceMeters?: number | null;
    allowedRadiusMeters?: number | null;
  }
): string {
  if (
    reasonCode === 'GPS_OUT_OF_RANGE' &&
    typeof options?.distanceMeters === 'number' &&
    typeof options?.allowedRadiusMeters === 'number'
  ) {
    const formattedDist = formatDistanceMeters(
      options.distanceMeters,
      options.allowedRadiusMeters,
      true
    );
    return `Vị trí GPS đã ghi cách tâm sự kiện ${formattedDist}, vượt quá bán kính cho phép (${options.allowedRadiusMeters} m).`;
  }
  if (fallbackMessage && fallbackMessage.trim()) {
    return fallbackMessage;
  }
  if (options?.detailReason === 'PAYLOAD_INTEGRITY_MISMATCH') {
    return 'Dữ liệu điểm danh ngoại tuyến không khớp mã kiểm tra toàn vẹn (payloadSha256).';
  }
  if (options?.detailReason === 'OFFLINE_SYNC_DISABLED') {
    return 'Sự kiện không cho phép đồng bộ điểm danh ngoại tuyến.';
  }
  if (options?.detailReason === 'CLIENT_TIMESTAMP_IN_FUTURE') {
    return 'Thời điểm ghi nhận vị trí trên thiết bị vượt quá thời gian máy chủ cho phép.';
  }
  if (options?.detailReason === 'CAPTURED_OUTSIDE_ATTENDANCE_WINDOW') {
    return 'Thời điểm ghi nhận vị trí ngoại tuyến nằm ngoài khung giờ điểm danh của sự kiện.';
  }
  if (options?.detailReason === 'IDEMPOTENCY_PAYLOAD_MISMATCH') {
    return 'Mã định danh lượt thử đã được dùng cho dữ liệu điểm danh khác.';
  }
  switch (reasonCode) {
    case 'OFFLINE_SYNC_WINDOW_EXPIRED':
      return 'Đã quá cửa sổ đồng bộ ngoại tuyến 24 giờ sau khi đóng điểm danh.';
    case 'QR_EXPIRED':
      return 'Mã QR đã quét nằm ngoài khung giờ điểm danh hợp lệ của sự kiện.';
    case 'QR_BAD_SIGNATURE':
    case 'QR_MALFORMED':
      return 'Mã QR không hợp lệ hoặc chữ ký bảo mật sai lệch.';
    case 'QR_WRONG_EVENT':
      return 'Mã QR không thuộc sự kiện này.';
    case 'QR_FROM_FUTURE':
      return 'Mã QR có thời điểm tương lai không hợp lệ.';
    case 'GPS_OUT_OF_RANGE':
      return 'Vị trí GPS đã ghi nằm ngoài bán kính điểm danh cho phép.';
    case 'GPS_NOT_CONFIGURED':
      return 'Sự kiện chưa được cấu hình tọa độ GPS.';
    case 'INVALID_EVIDENCE_FILE':
      return 'Ảnh minh chứng không hợp lệ (chỉ chấp nhận JPEG/PNG dưới 5 MB).';
    case 'FILE_TOO_LARGE':
      return 'Tổng dung lượng ảnh tải lên vượt giới hạn cho phép của máy chủ.';
    case 'ALREADY_CHECKED_IN':
      return 'Bạn đã có bản ghi điểm danh hợp lệ cho sự kiện này rồi.';
    case 'ATTEMPT_LIMIT_REACHED':
      return 'Bạn đã dùng hết 3 lượt thử điểm danh tự động cho sự kiện này.';
    case 'NOT_REGISTERED':
      return 'Bạn chưa có suất đăng ký chính thức cho sự kiện này.';
    case 'ATTENDANCE_NOT_OPEN':
      return 'Sự kiện chưa mở hoặc đã đóng cổng điểm danh.';
    case 'EVENT_NOT_PUBLISHED':
      return 'Sự kiện chưa được công bố hoặc đã bị hủy.';
    case 'VERSION_CONFLICT':
      return 'Bạn đã có một hồ sơ minh chứng đang chờ Ban cán sự duyệt.';
    case 'FORBIDDEN':
      return 'Sự kiện không cho phép đồng bộ điểm danh ngoại tuyến.';
    default:
      return 'Bản ghi điểm danh ngoại tuyến bị máy chủ từ chối.';
  }
}

export async function enqueueOfflineQrItem(params: {
  userId: string;
  eventId: string;
  eventTitle?: string;
  token: string;
  clientAttemptId?: string;
  capturedAt?: string;
}): Promise<OfflineQueueItem> {
  const trimmedToken = params.token.trim();
  const capturedAt = params.capturedAt ?? new Date().toISOString();
  const clientAttemptId = params.clientAttemptId ?? createIdempotencyKey();
  const payloadSha256 = await computeOfflineQrPayloadSha256(params.eventId, trimmedToken);

  const item: OfflineQueueItem = {
    clientAttemptId,
    userId: params.userId,
    eventId: params.eventId,
    eventTitle: params.eventTitle,
    method: 'OFFLINE_QR',
    capturedAt,
    createdAt: new Date().toISOString(),
    payloadSha256,
    token: trimmedToken,
    state: 'PENDING_SYNC',
    retryCount: 0,
  };
  return putOfflineQueueItem(item);
}

export async function enqueueOfflineGpsItem(params: {
  userId: string;
  eventId: string;
  eventTitle?: string;
  coords: GpsCheckInRequest;
  clientAttemptId?: string;
  capturedAt?: string;
}): Promise<OfflineQueueItem> {
  const capturedAt = params.capturedAt ?? new Date().toISOString();
  const clientAttemptId = params.clientAttemptId ?? createIdempotencyKey();
  // Lượng tử hóa trước khi lưu IndexedDB / băm SHA-256 / gửi JSON để đồng bộ 100% với BE
  const latitude = quantizeDecimal(params.coords.latitude, 6);
  const longitude = quantizeDecimal(params.coords.longitude, 6);
  const accuracyMeters = quantizeDecimal(params.coords.accuracyMeters, 2);
  const payloadSha256 = await computeOfflineGpsPayloadSha256(
    params.eventId,
    latitude,
    longitude,
    accuracyMeters,
    capturedAt
  );

  const item: OfflineQueueItem = {
    clientAttemptId,
    userId: params.userId,
    eventId: params.eventId,
    eventTitle: params.eventTitle,
    method: 'OFFLINE_GPS',
    capturedAt,
    createdAt: new Date().toISOString(),
    payloadSha256,
    latitude,
    longitude,
    accuracyMeters,
    state: 'PENDING_SYNC',
    retryCount: 0,
  };
  return putOfflineQueueItem(item);
}

export async function enqueueOfflineEvidenceItem(params: {
  userId: string;
  eventId: string;
  eventTitle?: string;
  file: File | Blob;
  fileName?: string;
  clientAttemptId?: string;
  capturedAt?: string;
}): Promise<OfflineQueueItem> {
  const capturedAt = params.capturedAt ?? new Date().toISOString();
  const clientAttemptId = params.clientAttemptId ?? createIdempotencyKey();
  const payloadSha256 = await computeOfflineEvidencePayloadSha256(params.file);
  const resolvedName =
    params.fileName ?? (params.file instanceof File ? params.file.name : `evidence-${clientAttemptId}.jpg`);

  const item: OfflineQueueItem = {
    clientAttemptId,
    userId: params.userId,
    eventId: params.eventId,
    eventTitle: params.eventTitle,
    method: 'EVIDENCE',
    capturedAt,
    createdAt: new Date().toISOString(),
    payloadSha256,
    fileBlob: params.file,
    fileName: resolvedName,
    fileMimeType: params.file.type || 'image/jpeg',
    fileSizeBytes: params.file.size,
    state: 'PENDING_SYNC',
    retryCount: 0,
  };
  return putOfflineQueueItem(item);
}

function buildRequestItem(
  item: OfflineQueueItem,
  filesByPartName: Record<string, Blob>
): OfflineSyncItemRequest {
  if (item.method === 'OFFLINE_QR') {
    return {
      clientAttemptId: item.clientAttemptId,
      payloadSha256: item.payloadSha256,
      method: 'OFFLINE_QR',
      capturedAt: item.capturedAt,
      token: item.token,
    };
  }
  if (item.method === 'OFFLINE_GPS') {
    return {
      clientAttemptId: item.clientAttemptId,
      payloadSha256: item.payloadSha256,
      method: 'OFFLINE_GPS',
      capturedAt: item.capturedAt,
      latitude: item.latitude !== undefined ? quantizeDecimal(item.latitude, 6) : undefined,
      longitude: item.longitude !== undefined ? quantizeDecimal(item.longitude, 6) : undefined,
      accuracyMeters: item.accuracyMeters !== undefined ? quantizeDecimal(item.accuracyMeters, 2) : undefined,
    };
  }
  const fileRef = `file_${item.clientAttemptId}`;
  if (item.fileBlob) {
    // Khi đọc lại từ IndexedDB sau đóng/mở trình duyệt, Blob có thể không còn là File:
    // bọc lại thành File giữ nguyên tên và MIME type gốc (A-QE78-01).
    filesByPartName[fileRef] =
      item.fileBlob instanceof File || typeof File === 'undefined'
        ? item.fileBlob
        : new File([item.fileBlob], item.fileName || `${fileRef}.jpg`, {
            type: item.fileMimeType || item.fileBlob.type || 'image/jpeg',
          });
  }
  return {
    clientAttemptId: item.clientAttemptId,
    payloadSha256: item.payloadSha256,
    method: 'EVIDENCE',
    capturedAt: item.capturedAt,
    fileRef,
  };
}

async function applyServerItemResult(
  userId: string,
  result: OfflineSyncItemResult,
  nowIso: string
): Promise<'synced' | 'rejected'> {
  if (result.outcome === 'ACCEPTED' || result.outcome === 'PENDING') {
    await updateOfflineQueueItemForUser(userId, result.clientAttemptId, (current) => ({
      ...current,
      state: 'SYNCED',
      serverOutcome: result.outcome,
      attendanceStatus: result.attendanceStatus,
      reasonCode: null,
      errorMessage: result.outcome === 'PENDING'
        ? (result.message || 'Ảnh minh chứng đã đồng bộ — Đang chờ Ban cán sự duyệt.')
        : null,
      isOfflineLateSync: result.isOfflineLateSync,
      attendanceId: result.attendanceId ?? null,
      evidenceId: result.evidenceId ?? null,
      acceptedAt: result.acceptedAt ?? null,
      submittedAt: result.submittedAt ?? null,
      distanceMeters: result.distanceMeters ?? null,
      allowedRadiusMeters: result.allowedRadiusMeters ?? null,
      syncedAt: nowIso,
      lastAttemptAt: nowIso,
      // Giải phóng Blob ảnh nặng sau khi server đã lưu thành công
      fileBlob: undefined,
    }));
    return 'synced';
  }

  const friendlyMessage = mapOfflineReasonCodeToMessage(result.reasonCode, result.message, {
    detailReason: result.detailReason,
    distanceMeters: result.distanceMeters,
    allowedRadiusMeters: result.allowedRadiusMeters,
  });
  await updateOfflineQueueItemForUser(userId, result.clientAttemptId, (current) => ({
    ...current,
    state: 'REJECTED',
    serverOutcome: 'REJECTED',
    attendanceStatus: result.attendanceStatus,
    reasonCode: result.reasonCode ?? 'REJECTED',
    detailReason: result.detailReason ?? null,
    errorMessage: friendlyMessage,
    isOfflineLateSync: result.isOfflineLateSync,
    syncDeadlineAt: result.syncDeadlineAt ?? null,
    distanceMeters: result.distanceMeters ?? null,
    allowedRadiusMeters: result.allowedRadiusMeters ?? null,
    remainingAttempts: result.remainingAttempts ?? null,
    canRetry: result.canRetry ?? null,
    lastAttemptAt: nowIso,
    retryCount: current.retryCount + 1,
    // Giải phóng Blob ảnh khi đã kết thúc REJECTED để tiết kiệm dung lượng IndexedDB
    fileBlob: undefined,
  }));
  return 'rejected';
}

async function runSyncForUserInternal(
  userId: string,
  options?: { eventId?: string }
): Promise<OfflineSyncRunSummary> {
  const summary: OfflineSyncRunSummary = {
    attemptedCount: 0,
    syncedCount: 0,
    rejectedCount: 0,
    deferredCount: 0,
    stoppedByAuth: false,
    touchedEventIds: [],
  };

  if (!userId) {
    return summary;
  }

  const allItems = await getOfflineQueueItemsByUser(userId);
  const candidates = allItems.filter(
    (item) =>
      (item.state === 'PENDING_SYNC' || item.state === 'SYNCING') &&
      (!options?.eventId || item.eventId === options.eventId)
  );
  if (candidates.length === 0) {
    return summary;
  }

  // Gom nhóm FIFO theo eventId vì endpoint /api/v1/events/{id}/attendance/offline-sync tách theo sự kiện
  const byEvent = new Map<string, OfflineQueueItem[]>();
  for (const item of candidates) {
    const list = byEvent.get(item.eventId) ?? [];
    list.push(item);
    byEvent.set(item.eventId, list);
  }

  const touchedSet = new Set<string>();

  for (const [eventId, eventItems] of byEvent.entries()) {
    if (summary.stoppedByAuth) {
      summary.deferredCount += eventItems.length;
      continue;
    }

    const chunks = buildOfflineSyncChunks(eventItems);
    for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
      if (summary.stoppedByAuth) {
        for (let rem = chunkIndex; rem < chunks.length; rem += 1) {
          summary.deferredCount += chunks[rem].length;
        }
        break;
      }

      const chunk = chunks[chunkIndex];
      const attemptTimeIso = new Date().toISOString();

      for (const item of chunk) {
        await updateOfflineQueueItemForUser(userId, item.clientAttemptId, (current) => ({
          ...current,
          state: 'SYNCING',
          lastAttemptAt: attemptTimeIso,
        }));
      }

      const filesByPartName: Record<string, Blob> = {};
      const requestItems = chunk.map((item) => buildRequestItem(item, filesByPartName));
      summary.attemptedCount += chunk.length;

      try {
        const response = await syncOfflineAttendance(
          eventId,
          { items: requestItems },
          Object.keys(filesByPartName).length > 0 ? filesByPartName : undefined
        );
        const nowIso = new Date().toISOString();
        const returnedIds = new Set<string>();

        for (const result of response.results ?? []) {
          returnedIds.add(result.clientAttemptId);
          const status = await applyServerItemResult(userId, result, nowIso);
          if (status === 'synced') {
            summary.syncedCount += 1;
          } else {
            summary.rejectedCount += 1;
          }
          touchedSet.add(eventId);
        }

        // Phòng vệ: nếu bất kỳ mục nào không có trong phản hồi server, giữ nguyên PENDING_SYNC để thử lại
        for (const item of chunk) {
          if (!returnedIds.has(item.clientAttemptId)) {
            await updateOfflineQueueItemForUser(userId, item.clientAttemptId, (current) => ({
              ...current,
              state: 'PENDING_SYNC',
              retryCount: current.retryCount + 1,
            }));
            summary.deferredCount += 1;
          }
        }
      } catch (err: unknown) {
        const nowIso = new Date().toISOString();
        if (err instanceof ApiErrorException) {
          if (err.status === 401) {
            // Hết phiên: giữ nguyên hàng đợi PENDING_SYNC để đồng bộ sau khi đăng nhập lại đúng tài khoản
            for (const item of chunk) {
              await updateOfflineQueueItemForUser(userId, item.clientAttemptId, (current) => ({
                ...current,
                state: 'PENDING_SYNC',
                lastAttemptAt: nowIso,
              }));
            }
            summary.deferredCount += chunk.length;
            summary.stoppedByAuth = true;
            break;
          }

          if (err.status >= 400 && err.status < 500) {
            // Lỗi nghiệp vụ cấp batch (vd 404 sự kiện bị xóa/ẩn, 403 sai vai trò, 400 batch không hợp lệ)
            const reasonCode = err.apiError.code || 'SYNC_REJECTED';
            const message = mapOfflineReasonCodeToMessage(reasonCode, err.apiError.message);
            for (const item of chunk) {
              await updateOfflineQueueItemForUser(userId, item.clientAttemptId, (current) => ({
                ...current,
                state: 'REJECTED',
                serverOutcome: 'REJECTED',
                reasonCode,
                errorMessage: message,
                lastAttemptAt: nowIso,
                retryCount: current.retryCount + 1,
                fileBlob: undefined,
              }));
            }
            summary.rejectedCount += chunk.length;
            touchedSet.add(eventId);
            continue;
          }
        }

        // Lỗi mạng (TypeError / offline) hoặc 5xx: giữ nguyên PENDING_SYNC cho lần thử lại tiếp theo
        for (const item of chunk) {
          await updateOfflineQueueItemForUser(userId, item.clientAttemptId, (current) => ({
            ...current,
            state: 'PENDING_SYNC',
            lastAttemptAt: nowIso,
            retryCount: current.retryCount + 1,
          }));
        }
        summary.deferredCount += chunk.length;
      }
    }
  }

  summary.touchedEventIds = Array.from(touchedSet);
  return summary;
}

/**
 * Thực thi đồng bộ hàng đợi ngoại tuyến cho đúng {@code userId}, chống chạy chồng chéo song song
 * khi sự kiện {@code online} và nút "Đồng bộ ngay" kích hoạt cùng lúc.
 */
export function syncOfflineQueueForUser(
  userId: string,
  options?: { eventId?: string }
): Promise<OfflineSyncRunSummary> {
  const existing = inFlightByUser.get(userId);
  if (existing) {
    return existing;
  }

  const run = runSyncForUserInternal(userId, options).finally(() => {
    inFlightByUser.delete(userId);
  });
  inFlightByUser.set(userId, run);
  return run;
}
