import type { OfflineSyncMethod } from '../../events/types';

export type OfflineQueueItemState = 'PENDING_SYNC' | 'SYNCING' | 'SYNCED' | 'REJECTED';

export interface OfflineQueueItem {
  /** UUID v4 sinh lúc ghi nhận offline — làm khóa chính IndexedDB và Idempotency-Key từng mục phía BE. */
  clientAttemptId: string;
  /** Bắt buộc khóa theo userId để chống lẫn dữ liệu giữa các tài khoản trên cùng thiết bị (UC019 / ATT-020). */
  userId: string;
  eventId: string;
  eventTitle?: string;
  method: OfflineSyncMethod;
  /** Thời điểm client ghi nhận (ISO-8601); server không tin làm bằng chứng duy nhất (R9). */
  capturedAt: string;
  createdAt: string;
  /** SHA-256 hex chuẩn hóa của payload gốc dùng để phát hiện hỏng/sửa dữ liệu cục bộ. */
  payloadSha256: string;
  /** Dữ liệu phương thức OFFLINE_QR (chuỗi token đã quét trực tiếp, tuyệt đối không prefetch). */
  token?: string;
  /** Dữ liệu phương thức OFFLINE_GPS. */
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  /** Dữ liệu phương thức EVIDENCE (Blob ảnh JPEG/PNG < 5 MB lưu trong IndexedDB). */
  fileBlob?: Blob;
  fileName?: string;
  fileMimeType?: string;
  fileSizeBytes?: number;
  /** Trạng thái đồng bộ cục bộ. */
  state: OfflineQueueItemState;
  /** Kết quả từ máy chủ sau đồng bộ. */
  serverOutcome?: 'ACCEPTED' | 'PENDING' | 'REJECTED';
  attendanceStatus?: 'ACCEPTED' | 'PENDING' | 'NOT_CHECKED_IN';
  reasonCode?: string | null;
  detailReason?: string | null;
  errorMessage?: string | null;
  isOfflineLateSync?: boolean;
  attendanceId?: string | null;
  evidenceId?: string | null;
  acceptedAt?: string | null;
  submittedAt?: string | null;
  syncDeadlineAt?: string | null;
  distanceMeters?: number | null;
  allowedRadiusMeters?: number | null;
  remainingAttempts?: number | null;
  canRetry?: boolean | null;
  syncedAt?: string | null;
  lastAttemptAt?: string | null;
  retryCount: number;
}

export class OfflineQueueStorageError extends Error {
  public readonly causeError?: unknown;

  constructor(message: string, causeError?: unknown) {
    super(message);
    this.name = 'OfflineQueueStorageError';
    this.causeError = causeError;
  }
}

export interface OfflineSyncRunSummary {
  attemptedCount: number;
  syncedCount: number;
  rejectedCount: number;
  deferredCount: number;
  stoppedByAuth: boolean;
  touchedEventIds: string[];
}
