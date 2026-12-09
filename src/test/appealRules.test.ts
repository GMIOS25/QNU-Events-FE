import { describe, it, expect } from 'vitest';
import {
  CATEGORY_HINTS,
  eligibleAppealCategories,
  canOpenNewAppeal,
  appealErrorMessage,
} from '../features/appeal/appealRules';
import { ApiErrorException } from '../api/client';
import { getCountdown, formatElapsed } from '../lib/time';
import type { HistoryItem } from '../features/events/types';

const base: HistoryItem = {
  eventId: 'evt-1',
  title: 'Sự kiện',
  startAt: '2026-11-20T08:00:00Z',
  location: 'A1',
  registrationStatus: 'REGISTERED',
  registeredAt: '2026-11-10T08:00:00Z',
  attendanceStatus: 'NOT_CHECKED_IN',
  method: 'DYNAMIC_QR',
  activityType: 'Hội thảo',
  activityPoints: 5,
};
const AFTER_EVENT = new Date('2026-12-01T00:00:00Z').getTime();

describe('eligibleAppealCategories [QE-156]', () => {
  it('offers attendance categories when not checked in', () => {
    expect(eligibleAppealCategories(base)).toEqual(['ATTENDANCE_MISSING', 'GPS_OR_QR_ERROR', 'OTHER']);
  });

  it('offers NO_SHOW_WAIVER first for NO_SHOW registrations', () => {
    expect(eligibleAppealCategories({ ...base, registrationStatus: 'NO_SHOW' })[0]).toBe('NO_SHOW_WAIVER');
  });

  it('offers EVIDENCE_REJECTED only when BE provides attendanceId', () => {
    const rejected = { ...base, attendanceStatus: 'REJECTED' as const, evidenceStatus: 'REJECTED' as const };
    expect(eligibleAppealCategories(rejected)).not.toContain('EVIDENCE_REJECTED');
    expect(eligibleAppealCategories({ ...rejected, attendanceId: 'att-1' })).toContain('EVIDENCE_REJECTED');
  });

  it('offers nothing for accepted attendance, cancelled or waiting-list registrations', () => {
    expect(eligibleAppealCategories({ ...base, attendanceStatus: 'ACCEPTED' })).toEqual([]);
    expect(eligibleAppealCategories({ ...base, registrationStatus: 'CANCELLED' })).toEqual([]);
    expect(eligibleAppealCategories({ ...base, registrationStatus: 'WAITING_LIST' })).toEqual([]);
  });
});

describe('canOpenNewAppeal [QE-156]', () => {
  it('requires the event to have started and no existing appeal', () => {
    expect(canOpenNewAppeal(base, AFTER_EVENT)).toBe(true);
    expect(canOpenNewAppeal(base, new Date('2026-11-01T00:00:00Z').getTime())).toBe(false);
    expect(canOpenNewAppeal({ ...base, appealStatus: 'PENDING', appealRound: 1 }, AFTER_EVENT)).toBe(false);
  });
});

describe('appealErrorMessage [QE-156]', () => {
  const err = (code: string, details?: Record<string, unknown>) =>
    new ApiErrorException(409, { code, message: 'server message', details });

  it('maps window-closed with round and deadline', () => {
    const msg = appealErrorMessage(err('APPEAL_WINDOW_CLOSED', { round: 2, deadlineAt: '2026-11-25T16:59:59Z' }));
    expect(msg).toContain('phúc khảo vòng 2');
    expect(msg).toContain('23:59:59 25/11/2026');
  });

  it('maps already-submitted, not-eligible and escalate conflict', () => {
    expect(appealErrorMessage(err('APPEAL_ALREADY_SUBMITTED', { round: 1 }))).toContain('khiếu nại vòng 1');
    expect(appealErrorMessage(err('APPEAL_NOT_ELIGIBLE'))).toContain('chưa đủ điều kiện');
    expect(appealErrorMessage(err('VERSION_CONFLICT'))).toContain('không thể phúc khảo');
  });

  it('uses the first validation field message, and falls back for network errors', () => {
    const validation = new ApiErrorException(400, {
      code: 'VALIDATION_FAILED',
      message: 'Dữ liệu không hợp lệ',
      details: { fields: { reason: 'Lý do phải từ 10 đến 2000 ký tự' } },
    });
    expect(appealErrorMessage(validation)).toBe('Lý do phải từ 10 đến 2000 ký tự');
    expect(appealErrorMessage(new TypeError('Failed to fetch'))).toContain('Không thể kết nối');
  });
});

describe('getCountdown [QE-156]', () => {
  const now = new Date('2026-12-05T00:00:00Z').getTime();

  it('formats days and clock time remaining', () => {
    expect(getCountdown('2026-12-06T03:12:05Z', now)).toMatchObject({ expired: false, label: '1 ngày 03:12:05' });
    expect(getCountdown('2026-12-05T00:00:09Z', now).label).toBe('00:00:09');
  });

  it('reports expired at and after the deadline', () => {
    expect(getCountdown('2026-12-05T00:00:00Z', now)).toMatchObject({ expired: true, label: 'Đã hết hạn' });
    expect(getCountdown('2026-12-04T00:00:00Z', now).expired).toBe(true);
    expect(getCountdown(undefined, now).expired).toBe(true);
  });
});

describe('formatElapsed [QE-159]', () => {
  const now = new Date('2026-12-05T12:00:00Z').getTime();
  it('formats days/hours, hours/minutes and minutes', () => {
    expect(formatElapsed('2026-12-03T09:00:00Z', now)).toBe('2 ngày 3 giờ');
    expect(formatElapsed('2026-12-05T06:50:00Z', now)).toBe('5 giờ 10 phút');
    expect(formatElapsed('2026-12-05T11:52:00Z', now)).toBe('8 phút');
    expect(formatElapsed(undefined, now)).toBe('—');
  });
});

describe('CATEGORY_HINTS [P1-5]', () => {
  it('anchors NO_SHOW_WAIVER deadline hint on noshow processing timestamp', () => {
    expect(CATEGORY_HINTS.NO_SHOW_WAIVER).toContain('chốt no-show');
    expect(CATEGORY_HINTS.NO_SHOW_WAIVER).not.toContain('đóng điểm danh');
  });
});
