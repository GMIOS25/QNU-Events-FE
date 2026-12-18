import { ApiErrorException } from '../../api/client';
import { formatDateTime } from '../../lib/time';
import type {
  DerivedRestrictionState,
  StudentPenalizedDetails,
  StudentRestrictionDto,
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
  items: StudentRestrictionDto[]
): StudentRestrictionDto | null {
  if (items.length === 0) return null;
  return items.reduce((best, current) => {
    const bestMs = parseTimestampMs(best.bannedUntil) ?? Number.NEGATIVE_INFINITY;
    const currentMs = parseTimestampMs(current.bannedUntil) ?? Number.NEGATIVE_INFINITY;
    return currentMs > bestMs ? current : best;
  });
}

function toSummary(
  dto: StudentRestrictionDto,
  status: 'ACTIVE' | 'PAUSED'
): StudentRestrictionSummary {
  return {
    restrictionId: dto.id,
    sourceEventId: dto.sourceEventId,
    sourceEventTitle: nonEmptyString(dto.sourceEventTitle),
    bannedUntil: dto.bannedUntil,
    restrictionDays: RESTRICTION_DAYS,
    status,
    pausedByAppealId: nonEmptyString(dto.pausedByAppealId ?? undefined),
  };
}

/**
 * Tổng hợp trạng thái hạn chế đăng ký 07 ngày phía sinh viên trực tiếp từ
 * `GET /api/v1/me/restrictions` (R9: Server là nguồn sự thật, không suy đoán
 * từ thông báo/khiếu nại và không so sánh với đồng hồ trình duyệt).
 */
export function deriveStudentRestrictionState(
  restrictions: StudentRestrictionDto[]
): DerivedRestrictionState {
  const bestActive = pickLatestByBannedUntil(
    restrictions.filter((item) => item.status === 'ACTIVE')
  );
  if (bestActive) {
    return { kind: 'ACTIVE', restriction: toSummary(bestActive, 'ACTIVE') };
  }

  const bestPaused = pickLatestByBannedUntil(
    restrictions.filter((item) => item.status === 'PAUSED')
  );
  if (bestPaused) {
    return { kind: 'PAUSED', restriction: toSummary(bestPaused, 'PAUSED') };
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
