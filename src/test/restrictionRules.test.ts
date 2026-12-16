import { describe, it, expect } from 'vitest';
import { ApiErrorException } from '../api/client';
import type { NotificationItem } from '../api/notifications';
import type { AppealDto } from '../features/appeal/types';
import {
  deriveStudentRestrictionState,
  formatPenalizedErrorMessage,
  isValidRestrictionUuid,
  mapLiftRestrictionError,
  parsePenalizedDetails,
  validateLiftReason,
  validateRestrictionId,
} from '../features/restrictions/restrictionRules';
import { formatDateTime } from '../lib/time';

const NOW = Date.parse('2026-12-16T12:00:00Z');
const FUTURE_1 = '2026-12-23T12:00:00Z';
const FUTURE_2 = '2026-12-25T12:00:00Z';
const PAST = '2026-12-15T12:00:00Z';

const RESTRICTION_UUID = '11111111-2222-3333-4444-555555555555';
const EVENT_UUID_1 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee1';
const EVENT_UUID_2 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee2';

function makeNotification(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: 'notif-1',
    type: 'NOTIFY_NO_SHOW_RESTRICTED',
    title: 'Cảnh báo hạn chế đăng ký do vắng mặt',
    body: 'Bạn bị hạn chế 7 ngày.',
    payload: {
      eventId: EVENT_UUID_1,
      eventTitle: 'Hội thảo AI 2026',
      restrictionId: RESTRICTION_UUID,
      restrictionDays: 7,
      bannedUntil: FUTURE_1,
    },
    readAt: null,
    createdAt: '2026-12-16T10:00:00Z',
    ...overrides,
  };
}

function makeAppeal(overrides: Partial<AppealDto> = {}): AppealDto {
  return {
    id: 'appeal-1',
    eventId: EVENT_UUID_1,
    eventTitle: 'Hội thảo AI 2026',
    round: 1,
    category: 'NO_SHOW_WAIVER',
    assignedRole: 'EVENT_OWNER',
    status: 'PENDING',
    reason: 'Em bị ốm có giấy xác nhận của trạm y tế.',
    t0At: '2026-12-16T09:00:00Z',
    deadlineAt: '2026-12-21T16:59:59Z',
    createdAt: '2026-12-16T11:00:00Z',
    canEscalate: false,
    ...overrides,
  };
}

describe('restrictionRules [QE-14]', () => {
  it('validates restriction UUIDs and lift reasons according to BE constraints', () => {
    expect(isValidRestrictionUuid(RESTRICTION_UUID)).toBe(true);
    expect(isValidRestrictionUuid(`  ${RESTRICTION_UUID.toUpperCase()}  `)).toBe(true);
    expect(isValidRestrictionUuid('not-a-uuid')).toBe(false);

    expect(validateRestrictionId('')).toBe('Vui lòng nhập mã chế tài cần gỡ.');
    expect(validateRestrictionId('   ')).toBe('Vui lòng nhập mã chế tài cần gỡ.');
    expect(validateRestrictionId('12345')).toBe('Mã chế tài phải đúng định dạng UUID hợp lệ.');
    expect(validateRestrictionId(RESTRICTION_UUID)).toBeNull();

    expect(validateLiftReason('')).toBe('Lý do gỡ hạn chế phải từ 1 đến 500 ký tự.');
    expect(validateLiftReason('   ')).toBe('Lý do gỡ hạn chế phải từ 1 đến 500 ký tự.');
    expect(validateLiftReason('a')).toBeNull();
    expect(validateLiftReason('a'.repeat(500))).toBeNull();
    expect(validateLiftReason(`  ${'a'.repeat(500)}  `)).toBeNull();
    expect(validateLiftReason('a'.repeat(501))).toBe('Lý do gỡ hạn chế phải từ 1 đến 500 ký tự.');
  });

  it('parses STUDENT_PENALIZED details and formats GMT+7 message cleanly', () => {
    const parsed = parsePenalizedDetails({
      restrictionId: ` ${RESTRICTION_UUID} `,
      sourceEventId: EVENT_UUID_1,
      bannedUntil: FUTURE_1,
    });
    expect(parsed).toEqual({
      restrictionId: RESTRICTION_UUID,
      sourceEventId: EVENT_UUID_1,
      bannedUntil: FUTURE_1,
    });

    const withDate = formatPenalizedErrorMessage(parsed);
    expect(withDate).toMatch(/đang bị hạn chế đăng ký do vắng mặt \(no-show\)/i);
    expect(withDate).toContain(formatDateTime(FUTURE_1));
    expect(withDate).toContain('GMT+7');

    const withoutDate = formatPenalizedErrorMessage({});
    expect(withoutDate).toBe(
      'Tài khoản của bạn đang bị hạn chế đăng ký do vắng mặt (no-show) ở sự kiện trước.'
    );
  });

  it('derives ACTIVE restriction from notification and picks latest overlapping bannedUntil', () => {
    const state = deriveStudentRestrictionState({
      notifications: [
        makeNotification({ id: 'n-1' }),
        makeNotification({
          id: 'n-2',
          payload: {
            eventId: EVENT_UUID_2,
            eventTitle: 'Workshop Cloud',
            restrictionId: '22222222-2222-3333-4444-555555555555',
            restrictionDays: 7,
            bannedUntil: FUTURE_2,
          },
        }),
      ],
      appeals: [],
      nowMs: NOW,
    });

    expect(state.kind).toBe('ACTIVE');
    if (state.kind === 'ACTIVE') {
      expect(state.restriction.restrictionId).toBe('22222222-2222-3333-4444-555555555555');
      expect(state.restriction.sourceEventTitle).toBe('Workshop Cloud');
      expect(state.restriction.bannedUntil).toBe(FUTURE_2);
    }
  });

  it('returns NONE when notifications are expired or non-restriction types', () => {
    const state = deriveStudentRestrictionState({
      notifications: [
        makeNotification({
          payload: {
            eventId: EVENT_UUID_1,
            eventTitle: 'Sự kiện cũ',
            restrictionId: RESTRICTION_UUID,
            bannedUntil: PAST,
          },
        }),
        makeNotification({ id: 'n-other', type: 'NOTIFY_EVENT_CANCELLED' }),
      ],
      appeals: [],
      nowMs: NOW,
    });

    expect(state).toEqual({ kind: 'NONE' });
  });

  it('transitions to PAUSED on PENDING appeal, hides on ACCEPTED appeal, and keeps ACTIVE on REJECTED appeal', () => {
    const notifications = [makeNotification()];

    const paused = deriveStudentRestrictionState({
      notifications,
      appeals: [makeAppeal({ status: 'PENDING' })],
      nowMs: NOW,
    });
    expect(paused.kind).toBe('PAUSED');
    if (paused.kind === 'PAUSED') {
      expect(paused.restriction.pausedByAppealId).toBe('appeal-1');
    }

    const accepted = deriveStudentRestrictionState({
      notifications,
      appeals: [makeAppeal({ status: 'ACCEPTED' })],
      nowMs: NOW,
    });
    expect(accepted).toEqual({ kind: 'NONE' });

    const rejected = deriveStudentRestrictionState({
      notifications,
      appeals: [makeAppeal({ status: 'REJECTED' })],
      nowMs: NOW,
    });
    expect(rejected.kind).toBe('ACTIVE');
  });

  it('prefers server runtime penalty over empty/older state and clears it after successful registration', () => {
    const activeFromPenalty = deriveStudentRestrictionState({
      notifications: [makeNotification({ id: 'n-title' })],
      appeals: [],
      runtimePenalty: {
        restrictionId: RESTRICTION_UUID,
        sourceEventId: EVENT_UUID_1,
        bannedUntil: FUTURE_2,
        detectedAtMs: NOW - 5_000,
      },
      nowMs: NOW,
    });
    expect(activeFromPenalty.kind).toBe('ACTIVE');
    if (activeFromPenalty.kind === 'ACTIVE') {
      expect(activeFromPenalty.restriction.source).toBe('SERVER_REJECTION');
      expect(activeFromPenalty.restriction.sourceEventTitle).toBe('Hội thảo AI 2026');
      expect(activeFromPenalty.restriction.bannedUntil).toBe(FUTURE_2);
    }

    const clearedState = deriveStudentRestrictionState({
      notifications: [makeNotification({ createdAt: '2026-12-16T10:00:00Z' })],
      appeals: [],
      runtimePenalty: {
        restrictionId: RESTRICTION_UUID,
        sourceEventId: EVENT_UUID_1,
        bannedUntil: FUTURE_2,
        detectedAtMs: NOW - 5_000,
      },
      clearedAtMs: NOW - 1_000,
      nowMs: NOW,
    });
    expect(clearedState).toEqual({ kind: 'NONE' });
  });

  it('transitions runtime penalty to PAUSED when a post-detection PENDING appeal exists', () => {
    const state = deriveStudentRestrictionState({
      notifications: [],
      appeals: [makeAppeal({ status: 'PENDING', createdAt: '2026-12-16T11:59:59Z' })],
      runtimePenalty: {
        restrictionId: RESTRICTION_UUID,
        sourceEventId: EVENT_UUID_1,
        bannedUntil: FUTURE_1,
        detectedAtMs: Date.parse('2026-12-16T11:00:00Z'),
      },
      nowMs: NOW,
    });
    expect(state.kind).toBe('PAUSED');
  });

  it('maps lift restriction errors cleanly across 400, 403, 404, 409, and network failures', () => {
    expect(
      mapLiftRestrictionError(
        new ApiErrorException(400, {
          code: 'VALIDATION_FAILED',
          message: 'Dữ liệu không hợp lệ',
          details: { fields: { reason: 'Lý do gỡ hạn chế phải từ 1 đến 500 ký tự.' } },
        })
      )
    ).toEqual({
      message: 'Lý do gỡ hạn chế phải từ 1 đến 500 ký tự.',
      reasonFieldError: 'Lý do gỡ hạn chế phải từ 1 đến 500 ký tự.',
      code: 'VALIDATION_FAILED',
    });

    expect(
      mapLiftRestrictionError(new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Denied' }))
    ).toEqual({
      message:
        'Bạn không có quyền gỡ chế tài này. Chỉ Ban tổ chức sở hữu sự kiện nguồn mới được phép thực hiện.',
      code: 'FORBIDDEN',
    });

    expect(
      mapLiftRestrictionError(new ApiErrorException(404, { code: 'NOT_FOUND', message: 'Missing' }))
    ).toEqual({
      message:
        'Không tìm thấy mã chế tài này trong hệ thống. Vui lòng kiểm tra lại mã chế tài.',
      code: 'NOT_FOUND',
    });

    expect(
      mapLiftRestrictionError(
        new ApiErrorException(409, {
          code: 'VERSION_CONFLICT',
          message: 'Conflict',
          details: { status: 'LIFTED' },
        })
      )
    ).toEqual({
      message: 'Chế tài này đã được gỡ trước đó.',
      code: 'VERSION_CONFLICT',
    });

    expect(
      mapLiftRestrictionError(
        new ApiErrorException(409, {
          code: 'VERSION_CONFLICT',
          message: 'Conflict',
          details: { status: 'EXPIRED' },
        })
      )
    ).toEqual({
      message: 'Chế tài này đã hết hạn nên không thể gỡ.',
      code: 'VERSION_CONFLICT',
    });

    expect(mapLiftRestrictionError(new TypeError('Failed to fetch'))).toEqual({
      message: 'Không thể kết nối máy chủ để gỡ chế tài. Vui lòng thử lại sau.',
    });
  });
});
