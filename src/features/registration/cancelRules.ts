import { ApiErrorException } from '../../api/client';

export const CANCELLATION_CUTOFF_HOURS = 12;
export const CANCELLATION_CUTOFF_MS = CANCELLATION_CUTOFF_HOURS * 60 * 60 * 1000;

export type CancelBlockReason =
  | 'CUTOFF_PASSED'
  | 'EVENT_STARTED'
  | 'ALREADY_CHECKED_IN'
  | 'ATTENDANCE_PENDING'
  | 'NOT_PUBLISHED'
  | 'NOT_CANCELABLE_STATUS';

export interface CancelEligibility {
  showCancelAction: boolean;
  canCancel: boolean;
  isWaitlistExempt: boolean;
  isCutoffPassed: boolean;
  cutoffAt: Date | null;
  reason?: CancelBlockReason;
}

/**
 * Computes the 12-hour cancellation cutoff timestamp before an event starts.
 * Returns null if startAt is missing or not a valid date string.
 */
export function getCancellationCutoffAt(startAt?: string | null): Date | null {
  if (!startAt) return null;
  const startMs = new Date(startAt).getTime();
  if (Number.isNaN(startMs)) return null;
  return new Date(startMs - CANCELLATION_CUTOFF_MS);
}

/**
 * Evaluates client-side cancellation eligibility and 12h cutoff state.
 * Note: BE remains authoritative on server time; this drives FE button/hint UX.
 */
export function evaluateCancelEligibility(params: {
  status?: string | null;
  startAt?: string | null;
  eventStatus?: string | null;
  attendanceStatus?: string | null;
  nowMs?: number;
  serverCutoffBlocked?: boolean;
}): CancelEligibility {
  const {
    status,
    startAt,
    eventStatus,
    attendanceStatus,
    nowMs = Date.now(),
    serverCutoffBlocked = false,
  } = params;

  const cutoffAt = getCancellationCutoffAt(startAt);
  const parsedStartMs = startAt ? new Date(startAt).getTime() : NaN;
  const startMs = Number.isNaN(parsedStartMs) ? null : parsedStartMs;

  if (eventStatus && eventStatus !== 'PUBLISHED') {
    return {
      showCancelAction: false,
      canCancel: false,
      isWaitlistExempt: false,
      isCutoffPassed: false,
      cutoffAt,
      reason: 'NOT_PUBLISHED',
    };
  }

  // WAITING_LIST is exempt from the 12h cutoff at any time.
  if (status === 'WAITING_LIST') {
    return {
      showCancelAction: true,
      canCancel: true,
      isWaitlistExempt: true,
      isCutoffPassed: false,
      cutoffAt,
    };
  }

  if (status === 'REGISTERED') {
    if (attendanceStatus === 'ACCEPTED') {
      return {
        showCancelAction: false,
        canCancel: false,
        isWaitlistExempt: false,
        isCutoffPassed: false,
        cutoffAt,
        reason: 'ALREADY_CHECKED_IN',
      };
    }

    if (attendanceStatus === 'PENDING') {
      return {
        showCancelAction: false,
        canCancel: false,
        isWaitlistExempt: false,
        isCutoffPassed: false,
        cutoffAt,
        reason: 'ATTENDANCE_PENDING',
      };
    }

    // Hide cancel action consistently once the event has already started.
    if (startMs !== null && nowMs >= startMs) {
      return {
        showCancelAction: false,
        canCancel: false,
        isWaitlistExempt: false,
        isCutoffPassed: false,
        cutoffAt,
        reason: 'EVENT_STARTED',
      };
    }

    // Inclusive at exact T - 12h boundary to match server check (!now.isBefore(startAt.minus(12h))).
    const cutoffPassed =
      Boolean(serverCutoffBlocked) || (cutoffAt !== null && nowMs >= cutoffAt.getTime());

    if (cutoffPassed) {
      return {
        showCancelAction: true,
        canCancel: false,
        isWaitlistExempt: false,
        isCutoffPassed: true,
        cutoffAt,
        reason: 'CUTOFF_PASSED',
      };
    }

    return {
      showCancelAction: true,
      canCancel: true,
      isWaitlistExempt: false,
      isCutoffPassed: false,
      cutoffAt,
    };
  }

  return {
    showCancelAction: false,
    canCancel: false,
    isWaitlistExempt: false,
    isCutoffPassed: false,
    cutoffAt,
    reason: 'NOT_CANCELABLE_STATUS',
  };
}

export interface MappedCancelError {
  message: string;
  code?: string;
  isCutoffError: boolean;
  shouldRefetch: boolean;
}

/**
 * Maps cancel registration API errors into Vietnamese user-facing messages.
 */
export function mapCancelError(err: unknown): MappedCancelError {
  const apiError =
    err instanceof ApiErrorException
      ? err.apiError
      : (err as { apiError?: { code?: string; message?: string } })?.apiError;
  const code = apiError?.code;
  const apiMessage = apiError?.message;

  switch (code) {
    case 'CANCELLATION_CUTOFF_PASSED':
      return {
        message: 'Đã quá mốc 12 giờ trước khi sự kiện bắt đầu nên bạn không thể hủy đăng ký.',
        code,
        isCutoffError: true,
        shouldRefetch: true,
      };
    case 'ALREADY_CHECKED_IN':
      return {
        message: 'Bạn đã điểm danh thành công cho sự kiện này nên không thể hủy đăng ký.',
        code,
        isCutoffError: false,
        shouldRefetch: true,
      };
    case 'VERSION_CONFLICT':
      return {
        message:
          'Không thể hủy đăng ký ở trạng thái hiện tại (đang chờ duyệt minh chứng hoặc đã ghi nhận vắng mặt).',
        code,
        isCutoffError: false,
        shouldRefetch: true,
      };
    case 'NOT_FOUND':
      return {
        message: 'Không tìm thấy đăng ký hoặc sự kiện không còn khả dụng.',
        code,
        isCutoffError: false,
        shouldRefetch: true,
      };
    case 'FORBIDDEN':
      return {
        message: 'Tài khoản của bạn không có quyền hủy đăng ký sự kiện này.',
        code,
        isCutoffError: false,
        shouldRefetch: false,
      };
    case 'VALIDATION_FAILED':
      return {
        message: apiMessage || 'Yêu cầu hủy đăng ký không hợp lệ.',
        code,
        isCutoffError: false,
        shouldRefetch: false,
      };
    default:
      return {
        message: apiMessage || 'Không thể hủy đăng ký. Vui lòng thử lại.',
        code,
        isCutoffError: false,
        shouldRefetch: false,
      };
  }
}
