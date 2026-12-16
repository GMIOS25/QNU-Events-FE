import { ApiErrorException } from '../../api/client';
import type { NotificationItem } from '../../api/notifications';
import { formatDateTime } from '../../lib/time';
import type { AppealDto } from '../appeal/types';
import type {
  DerivedRestrictionState,
  RuntimePenaltyRecord,
  StudentPenalizedDetails,
  StudentRestrictionSummary,
} from './types';

export const RESTRICTION_DAYS = 7;
export const LIFT_REASON_MIN_LENGTH = 1;
export const LIFT_REASON_MAX_LENGTH = 500;
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseTimestampMs(iso: string | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

export function isValidRestrictionUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

export function validateRestrictionId(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return 'Vui lòng nhập mã chế tài cần gỡ.';
  }
  if (!UUID_REGEX.test(trimmed)) {
    return 'Mã chế tài phải đúng định dạng UUID hợp lệ.';
  }
  return null;
}

export function validateLiftReason(value: string): string | null {
  const length = value.trim().length;
  if (length < LIFT_REASON_MIN_LENGTH || length > LIFT_REASON_MAX_LENGTH) {
    return `Lý do gỡ hạn chế phải từ ${LIFT_REASON_MIN_LENGTH} đến ${LIFT_REASON_MAX_LENGTH} ký tự.`;
  }
  return null;
}

export function parsePenalizedDetails(
  details?: Record<string, unknown>
): StudentPenalizedDetails {
  if (!details) return {};
  return {
    restrictionId: nonEmptyString(details.restrictionId),
    sourceEventId: nonEmptyString(details.sourceEventId),
    bannedUntil: nonEmptyString(details.bannedUntil),
  };
}

export function formatPenalizedErrorMessage(details?: StudentPenalizedDetails): string {
  const base =
    'Tài khoản của bạn đang bị hạn chế đăng ký do vắng mặt (no-show) ở sự kiện trước.';
  const bannedUntilMs = parseTimestampMs(details?.bannedUntil);
  if (bannedUntilMs !== null && details?.bannedUntil) {
    return `${base} Hạn chế có hiệu lực đến ${formatDateTime(details.bannedUntil)} (GMT+7).`;
  }
  return base;
}

function pickLatestByBannedUntil(
  items: StudentRestrictionSummary[]
): StudentRestrictionSummary | null {
  if (items.length === 0) return null;
  return items.reduce((best, current) => {
    const bestMs = parseTimestampMs(best.bannedUntil) ?? Number.NEGATIVE_INFINITY;
    const currentMs = parseTimestampMs(current.bannedUntil) ?? Number.NEGATIVE_INFINITY;
    if (currentMs > bestMs) return current;
    if (
      currentMs === bestMs &&
      current.source === 'SERVER_REJECTION' &&
      best.source !== 'SERVER_REJECTION'
    ) {
      return current;
    }
    return best;
  });
}

/**
 * Tổng hợp trạng thái hạn chế đăng ký 07 ngày phía sinh viên từ:
 * 1) thông báo `NOTIFY_NO_SHOW_RESTRICTED`,
 * 2) danh sách khiếu nại `/me/appeals` (PENDING → tạm dừng, ACCEPTED → đã gỡ),
 * 3) phản hồi `403 STUDENT_PENALIZED` mới nhất trong phiên (nếu có).
 */
export function deriveStudentRestrictionState(params: {
  notifications: NotificationItem[];
  appeals: AppealDto[];
  runtimePenalty?: RuntimePenaltyRecord | null;
  clearedAtMs?: number | null;
  nowMs: number;
}): DerivedRestrictionState {
  const { notifications, appeals, runtimePenalty, clearedAtMs, nowMs } = params;
  const activeCandidates: StudentRestrictionSummary[] = [];
  const pausedCandidates: StudentRestrictionSummary[] = [];
  const titleByEventId = new Map<string, string>();
  const titleByRestrictionId = new Map<string, string>();

  for (const notif of notifications) {
    if (notif.type !== 'NOTIFY_NO_SHOW_RESTRICTED') continue;
    const payload = notif.payload ?? {};
    const eventId = nonEmptyString(payload.eventId);
    const restrictionId = nonEmptyString(payload.restrictionId);
    const eventTitle = nonEmptyString(payload.eventTitle);
    if (eventId && eventTitle && !titleByEventId.has(eventId)) {
      titleByEventId.set(eventId, eventTitle);
    }
    if (restrictionId && eventTitle && !titleByRestrictionId.has(restrictionId)) {
      titleByRestrictionId.set(restrictionId, eventTitle);
    }

    const bannedUntil = nonEmptyString(payload.bannedUntil);
    const bannedUntilMs = parseTimestampMs(bannedUntil);
    if (bannedUntilMs === null || bannedUntilMs <= nowMs) {
      continue;
    }

    const createdAtMs = parseTimestampMs(notif.createdAt);
    if (
      clearedAtMs !== null &&
      clearedAtMs !== undefined &&
      createdAtMs !== null &&
      createdAtMs <= clearedAtMs
    ) {
      continue;
    }

    const restrictionDays =
      typeof payload.restrictionDays === 'number' &&
      Number.isFinite(payload.restrictionDays) &&
      payload.restrictionDays > 0
        ? payload.restrictionDays
        : RESTRICTION_DAYS;

    const matchingAppeals = eventId
      ? appeals.filter((appeal) => appeal.eventId === eventId)
      : [];

    if (matchingAppeals.some((appeal) => appeal.status === 'ACCEPTED')) {
      continue;
    }

    const pendingAppeal = matchingAppeals.find((appeal) => appeal.status === 'PENDING');
    if (pendingAppeal) {
      pausedCandidates.push({
        restrictionId,
        sourceEventId: eventId,
        sourceEventTitle: eventTitle,
        bannedUntil,
        restrictionDays,
        status: 'PAUSED',
        pausedByAppealId: pendingAppeal.id,
        source: 'NOTIFICATION',
      });
      continue;
    }

    activeCandidates.push({
      restrictionId,
      sourceEventId: eventId,
      sourceEventTitle: eventTitle,
      bannedUntil,
      restrictionDays,
      status: 'ACTIVE',
      source: 'NOTIFICATION',
    });
  }

  if (runtimePenalty) {
    const isClearedAfterDetection =
      clearedAtMs !== null &&
      clearedAtMs !== undefined &&
      clearedAtMs >= runtimePenalty.detectedAtMs;
    const penaltyBannedUntilMs = parseTimestampMs(runtimePenalty.bannedUntil);
    const isExpired = penaltyBannedUntilMs !== null && penaltyBannedUntilMs <= nowMs;

    const postDetectionAppeals = runtimePenalty.sourceEventId
      ? appeals.filter((appeal) => {
          if (appeal.eventId !== runtimePenalty.sourceEventId) return false;
          const appealEventMs =
            parseTimestampMs(appeal.decidedAt ?? appeal.createdAt) ?? 0;
          return appealEventMs >= runtimePenalty.detectedAtMs;
        })
      : [];

    const acceptedAfterDetection = postDetectionAppeals.some(
      (appeal) => appeal.status === 'ACCEPTED'
    );
    const pendingAfterDetection = postDetectionAppeals.find(
      (appeal) => appeal.status === 'PENDING'
    );

    if (!isClearedAfterDetection && !isExpired && !acceptedAfterDetection) {
      const sourceEventTitle =
        (runtimePenalty.restrictionId
          ? titleByRestrictionId.get(runtimePenalty.restrictionId)
          : undefined) ??
        (runtimePenalty.sourceEventId
          ? titleByEventId.get(runtimePenalty.sourceEventId)
          : undefined);

      if (pendingAfterDetection) {
        pausedCandidates.push({
          restrictionId: runtimePenalty.restrictionId,
          sourceEventId: runtimePenalty.sourceEventId,
          sourceEventTitle,
          bannedUntil: runtimePenalty.bannedUntil,
          restrictionDays: RESTRICTION_DAYS,
          status: 'PAUSED',
          pausedByAppealId: pendingAfterDetection.id,
          source: 'SERVER_REJECTION',
        });
      } else {
        activeCandidates.push({
          restrictionId: runtimePenalty.restrictionId,
          sourceEventId: runtimePenalty.sourceEventId,
          sourceEventTitle,
          bannedUntil: runtimePenalty.bannedUntil,
          restrictionDays: RESTRICTION_DAYS,
          status: 'ACTIVE',
          source: 'SERVER_REJECTION',
        });
      }
    }
  }

  const bestActive = pickLatestByBannedUntil(activeCandidates);
  if (bestActive) {
    return { kind: 'ACTIVE', restriction: bestActive };
  }

  const bestPaused = pickLatestByBannedUntil(pausedCandidates);
  if (bestPaused) {
    return { kind: 'PAUSED', restriction: bestPaused };
  }

  return { kind: 'NONE' };
}

export interface MappedLiftError {
  message: string;
  reasonFieldError?: string;
  code?: string;
}

export function mapLiftRestrictionError(err: unknown): MappedLiftError {
  if (!(err instanceof ApiErrorException)) {
    return {
      message: 'Không thể kết nối máy chủ để gỡ chế tài. Vui lòng thử lại sau.',
    };
  }

  const { code, message, details } = err.apiError;

  if (code === 'VALIDATION_FAILED') {
    const fields =
      typeof details?.fields === 'object' && details.fields !== null
        ? (details.fields as Record<string, unknown>)
        : undefined;
    const reasonFieldError = nonEmptyString(fields?.reason);
    return {
      message: reasonFieldError || message || 'Thông tin gỡ chế tài chưa hợp lệ.',
      reasonFieldError,
      code,
    };
  }

  if (code === 'FORBIDDEN') {
    return {
      message:
        'Bạn không có quyền gỡ chế tài này. Chỉ Ban tổ chức sở hữu sự kiện nguồn mới được phép thực hiện.',
      code,
    };
  }

  if (code === 'NOT_FOUND') {
    return {
      message:
        'Không tìm thấy mã chế tài này trong hệ thống. Vui lòng kiểm tra lại mã chế tài.',
      code,
    };
  }

  if (code === 'VERSION_CONFLICT') {
    const status = nonEmptyString(details?.status);
    if (status === 'LIFTED') {
      return { message: 'Chế tài này đã được gỡ trước đó.', code };
    }
    if (status === 'EXPIRED') {
      return { message: 'Chế tài này đã hết hạn nên không thể gỡ.', code };
    }
    return {
      message: message || 'Chế tài này không còn ở trạng thái cho phép gỡ.',
      code,
    };
  }

  return {
    message: message || 'Không thể gỡ chế tài. Vui lòng thử lại sau.',
    code,
  };
}
