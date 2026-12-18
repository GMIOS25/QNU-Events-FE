import { afterEach, describe, it, expect, vi } from 'vitest';
import { ApiErrorException } from '../api/client';
import {
  deriveStudentRestrictionState,
  formatPenalizedErrorMessage,
  isValidRestrictionUuid,
  mapLiftRestrictionError,
  parsePenalizedDetails,
  validateLiftReason,
  validateRestrictionId,
} from '../features/restrictions/restrictionRules';
import type { StudentRestrictionDto } from '../features/restrictions/types';
import { formatDateTime } from '../lib/time';

const FUTURE_1 = '2026-12-23T12:00:00Z';
const FUTURE_2 = '2026-12-25T12:00:00Z';
const EXTENDED_AFTER_REJECT = '2026-12-24T06:00:00Z';

const RESTRICTION_UUID_1 = '11111111-2222-3333-4444-555555555555';
const RESTRICTION_UUID_2 = '22222222-2222-3333-4444-555555555555';
const EVENT_UUID_1 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee1';
const EVENT_UUID_2 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee2';

function makeRestriction(
  overrides: Partial<StudentRestrictionDto> = {}
): StudentRestrictionDto {
  return {
    id: RESTRICTION_UUID_1,
    studentId: 'std-1',
    sourceEventId: EVENT_UUID_1,
    sourceEventTitle: 'Hội thảo AI 2026',
    bannedUntil: FUTURE_1,
    status: 'ACTIVE',
    pausedByAppealId: null,
    liftedBy: null,
    liftedReason: null,
    liftedAt: null,
    createdAt: '2026-12-16T10:00:00Z',
    ...overrides,
  };
}

describe('restrictionRules [QE-14]', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('validates restriction UUIDs and lift reasons according to BE constraints', () => {
    expect(isValidRestrictionUuid(RESTRICTION_UUID_1)).toBe(true);
    expect(isValidRestrictionUuid(`  ${RESTRICTION_UUID_1.toUpperCase()}  `)).toBe(true);
    expect(isValidRestrictionUuid('not-a-uuid')).toBe(false);

    expect(validateRestrictionId('')).toBe('Vui lòng nhập mã chế tài cần gỡ.');
    expect(validateRestrictionId('   ')).toBe('Vui lòng nhập mã chế tài cần gỡ.');
    expect(validateRestrictionId('12345')).toBe('Mã chế tài phải đúng định dạng UUID hợp lệ.');
    expect(validateRestrictionId(RESTRICTION_UUID_1)).toBeNull();

    expect(validateLiftReason('')).toBe('Lý do gỡ hạn chế phải từ 1 đến 500 ký tự.');
    expect(validateLiftReason('   ')).toBe('Lý do gỡ hạn chế phải từ 1 đến 500 ký tự.');
    expect(validateLiftReason('a')).toBeNull();
    expect(validateLiftReason('a'.repeat(500))).toBeNull();
    expect(validateLiftReason(`  ${'a'.repeat(500)}  `)).toBeNull();
    expect(validateLiftReason('a'.repeat(501))).toBe(
      'Lý do gỡ hạn chế phải từ 1 đến 500 ký tự.'
    );
  });

  it('parses STUDENT_PENALIZED details and formats GMT+7 message cleanly', () => {
    const parsed = parsePenalizedDetails({
      restrictionId: ` ${RESTRICTION_UUID_1} `,
      sourceEventId: EVENT_UUID_1,
      bannedUntil: FUTURE_1,
    });
    expect(parsed).toEqual({
      restrictionId: RESTRICTION_UUID_1,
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

  it('returns NONE when server returns empty array or only LIFTED/EXPIRED items', () => {
    expect(deriveStudentRestrictionState([])).toEqual({ kind: 'NONE' });
    expect(
      deriveStudentRestrictionState([
        makeRestriction({ status: 'LIFTED', liftedAt: '2026-12-16T11:00:00Z' }),
        makeRestriction({ id: RESTRICTION_UUID_2, status: 'EXPIRED' }),
      ])
    ).toEqual({ kind: 'NONE' });
  });

  it('picks ACTIVE with latest server bannedUntil and prioritizes ACTIVE over PAUSED', () => {
    const state = deriveStudentRestrictionState([
      makeRestriction({
        id: '33333333-3333-3333-3333-333333333333',
        status: 'PAUSED',
        pausedByAppealId: 'appeal-later',
        bannedUntil: '2026-12-30T12:00:00Z',
      }),
      makeRestriction({ id: RESTRICTION_UUID_1, bannedUntil: FUTURE_1 }),
      makeRestriction({
        id: RESTRICTION_UUID_2,
        sourceEventId: EVENT_UUID_2,
        sourceEventTitle: 'Workshop Cloud',
        bannedUntil: FUTURE_2,
      }),
    ]);

    expect(state.kind).toBe('ACTIVE');
    if (state.kind === 'ACTIVE') {
      expect(state.restriction.restrictionId).toBe(RESTRICTION_UUID_2);
      expect(state.restriction.sourceEventTitle).toBe('Workshop Cloud');
      expect(state.restriction.bannedUntil).toBe(FUTURE_2);
    }
  });

  it('returns PAUSED when only PAUSED restrictions exist and reflects extended bannedUntil after REJECTED', () => {
    const paused = deriveStudentRestrictionState([
      makeRestriction({
        status: 'PAUSED',
        pausedByAppealId: 'appeal-1',
        bannedUntil: FUTURE_1,
      }),
    ]);
    expect(paused.kind).toBe('PAUSED');
    if (paused.kind === 'PAUSED') {
      expect(paused.restriction.pausedByAppealId).toBe('appeal-1');
    }

    // A-REV-15: CVHT/Owner bác đơn -> server cộng bù thời gian tạm dừng và trả về status ACTIVE với bannedUntil mới
    const resumedExtended = deriveStudentRestrictionState([
      makeRestriction({
        status: 'ACTIVE',
        pausedByAppealId: null,
        bannedUntil: EXTENDED_AFTER_REJECT,
      }),
    ]);
    expect(resumedExtended.kind).toBe('ACTIVE');
    if (resumedExtended.kind === 'ACTIVE') {
      expect(resumedExtended.restriction.bannedUntil).toBe(EXTENDED_AFTER_REJECT);
      expect(resumedExtended.restriction.pausedByAppealId).toBeUndefined();
    }
  });

  it('trusts server ACTIVE/PAUSED status even when browser Date.now() is skewed past bannedUntil (R9)', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-15T00:00:00Z'));

    const active = deriveStudentRestrictionState([
      makeRestriction({ status: 'ACTIVE', bannedUntil: FUTURE_1 }),
    ]);
    expect(active.kind).toBe('ACTIVE');

    const paused = deriveStudentRestrictionState([
      makeRestriction({
        status: 'PAUSED',
        pausedByAppealId: 'appeal-1',
        bannedUntil: FUTURE_1,
      }),
    ]);
    expect(paused.kind).toBe('PAUSED');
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
