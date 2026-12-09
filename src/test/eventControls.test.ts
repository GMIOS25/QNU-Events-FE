import { describe, it, expect } from 'vitest';
import {
  CANCEL_REASON_MAX_LENGTH,
  CANCEL_REASON_MIN_LENGTH,
  describeAttendanceGate,
  describeCancelImpact,
  describeRegistrationGate,
  validateCancelReason,
} from '../features/events/eventControls';

const REGISTRATION_DEADLINE = '2026-12-19T16:59:00.000Z';
const ATTENDANCE_OPEN = '2026-12-20T06:45:00.000Z';
const ATTENDANCE_CLOSE = '2026-12-20T09:15:00.000Z';
const at = (isoTime: string) => new Date(isoTime).getTime();
const BEFORE_DEADLINE = at('2026-12-18T00:00:00.000Z');
const WITHIN_ATTENDANCE = at('2026-12-20T08:00:00.000Z');

const event = {
  registrationDeadline: REGISTRATION_DEADLINE,
  attendanceOpenAt: ATTENDANCE_OPEN,
  attendanceCloseAt: ATTENDANCE_CLOSE,
  remainingQuota: 38,
};

describe('describeRegistrationGate [QE-32]', () => {
  it('offers to close registration while it is open', () => {
    expect(describeRegistrationGate(event, BEFORE_DEADLINE)).toEqual({
      gate: 'OPEN',
      label: 'Đang mở đăng ký',
      tone: 'open',
      toggle: { action: 'CLOSE_REG', label: 'Đóng đăng ký' },
    });
  });

  it('offers to reopen registration that was closed early before the original deadline', () => {
    const closedEarly = { ...event, registrationClosedEarly: true };

    expect(describeRegistrationGate(closedEarly, BEFORE_DEADLINE)).toEqual({
      gate: 'CLOSED_EARLY',
      label: 'Đã đóng đăng ký',
      tone: 'closed',
      toggle: { action: 'OPEN_REG', label: 'Mở đăng ký' },
    });
  });

  it('offers nothing once the original deadline has passed', () => {
    const afterDeadline = at(REGISTRATION_DEADLINE) + 1;

    expect(describeRegistrationGate(event, afterDeadline).label).toBe('Đã hết hạn đăng ký');
    expect(describeRegistrationGate(event, afterDeadline).toggle).toBeNull();
    expect(describeRegistrationGate({ ...event, registrationClosedEarly: true }, afterDeadline).label).toBe(
      'Đã đóng đăng ký'
    );
    expect(describeRegistrationGate({ ...event, registrationClosedEarly: true }, afterDeadline).toggle).toBeNull();
  });

  it('treats the deadline itself as still open', () => {
    expect(describeRegistrationGate(event, at(REGISTRATION_DEADLINE)).gate).toBe('OPEN');
  });

  it('treats a missing registrationClosedEarly as not closed', () => {
    expect(describeRegistrationGate(event, BEFORE_DEADLINE).gate).toBe('OPEN');
  });

  it('says the event is full while registration is open by schedule and still lets the owner close it', () => {
    const full = { ...event, remainingQuota: 0 };

    expect(describeRegistrationGate(full, BEFORE_DEADLINE)).toEqual({
      gate: 'FULL',
      label: 'Đã hết suất đăng ký',
      tone: 'closed',
      toggle: { action: 'CLOSE_REG', label: 'Đóng đăng ký' },
    });
    expect(describeRegistrationGate({ ...full, registrationClosedEarly: true }, BEFORE_DEADLINE).label).toBe(
      'Đã đóng đăng ký'
    );
    expect(describeRegistrationGate(full, at(REGISTRATION_DEADLINE) + 1).label).toBe('Đã hết hạn đăng ký');
  });
});

describe('describeAttendanceGate [QE-32]', () => {
  it('says attendance has not started yet and offers no attendance action', () => {
    expect(describeAttendanceGate(event, at(ATTENDANCE_OPEN) - 1)).toEqual({
      gate: 'SCHEDULED',
      label: 'Chưa đến giờ điểm danh',
      tone: 'pending',
      toggle: null,
    });
  });

  it('says attendance is running inside the window and offers to close it', () => {
    expect(describeAttendanceGate(event, WITHIN_ATTENDANCE)).toEqual({
      gate: 'OPEN',
      label: 'Đang điểm danh',
      tone: 'open',
      toggle: { action: 'CLOSE_ATT', label: 'Đóng điểm danh' },
    });
  });

  it('includes both edges of the window', () => {
    expect(describeAttendanceGate(event, at(ATTENDANCE_OPEN)).gate).toBe('OPEN');
    expect(describeAttendanceGate(event, at(ATTENDANCE_CLOSE)).gate).toBe('OPEN');
    expect(describeAttendanceGate(event, at(ATTENDANCE_CLOSE) + 1).gate).toBe('ENDED');
  });

  it('offers the close button exactly inside the window, both edges included', () => {
    const close = { action: 'CLOSE_ATT', label: 'Đóng điểm danh' };

    expect(describeAttendanceGate(event, at(ATTENDANCE_OPEN) - 1).toggle).toBeNull();
    expect(describeAttendanceGate(event, at(ATTENDANCE_OPEN)).toggle).toEqual(close);
    expect(describeAttendanceGate(event, at(ATTENDANCE_CLOSE)).toggle).toEqual(close);
    expect(describeAttendanceGate(event, at(ATTENDANCE_CLOSE) + 1).toggle).toBeNull();
  });

  it('says attendance has ended after the window and offers no attendance action', () => {
    const ended = describeAttendanceGate(event, at(ATTENDANCE_CLOSE) + 1);

    expect(ended.label).toBe('Đã kết thúc điểm danh');
    expect(ended.toggle).toBeNull();
  });

  it('offers to reopen manually closed attendance inside the window', () => {
    const closed = { ...event, attendanceManualState: 'CLOSED' as const };

    expect(describeAttendanceGate(closed, WITHIN_ATTENDANCE)).toEqual({
      gate: 'CLOSED_MANUALLY',
      label: 'Đã đóng điểm danh',
      tone: 'closed',
      toggle: { action: 'AUTO_ATT', label: 'Mở lại điểm danh' },
    });
  });

  it('offers nothing for manually closed attendance outside the window', () => {
    const closed = { ...event, attendanceManualState: 'CLOSED' as const };

    expect(describeAttendanceGate(closed, at(ATTENDANCE_OPEN) - 1).toggle).toBeNull();
    expect(describeAttendanceGate(closed, at(ATTENDANCE_CLOSE) + 1).toggle).toBeNull();
  });

  it('treats a manual OPEN state like the automatic one inside the window', () => {
    const manuallyOpened = { ...event, attendanceManualState: 'OPEN' as const };

    expect(describeAttendanceGate(manuallyOpened, WITHIN_ATTENDANCE).gate).toBe('OPEN');
    expect(describeAttendanceGate(manuallyOpened, WITHIN_ATTENDANCE).toggle?.action).toBe('CLOSE_ATT');
  });

  it('treats a missing attendanceManualState as AUTO', () => {
    expect(describeAttendanceGate(event, WITHIN_ATTENDANCE).gate).toBe('OPEN');
  });
});

describe('validateCancelReason [QE-32]', () => {
  // Nguyên văn thông điệp của backend (EventLifecycleService.normalizeCancelReason).
  const message = 'Lý do hủy sự kiện phải từ 10 đến 500 ký tự.';

  it('accepts a reason within the length limits', () => {
    expect(validateCancelReason('1234567890')).toBeNull();
    expect(validateCancelReason('a'.repeat(500))).toBeNull();
  });

  it('rejects reasons outside the length limits with the backend message', () => {
    expect(validateCancelReason('123456789')).toBe(message);
    expect(validateCancelReason('a'.repeat(501))).toBe(message);
    expect(validateCancelReason('   ')).toBe(message);
  });

  it('counts the reason after trimming', () => {
    expect(validateCancelReason('   1234567890   ')).toBeNull();
    expect(validateCancelReason('  123456789 0 ')).toBeNull();
    expect(validateCancelReason('123456789  ')).toBe(message);
  });

  it('uses the limits of the contract', () => {
    expect(CANCEL_REASON_MIN_LENGTH).toBe(10);
    expect(CANCEL_REASON_MAX_LENGTH).toBe(500);
  });
});

describe('describeCancelImpact [QE-32]', () => {
  it('names the number of registered students who will be notified', () => {
    expect(describeCancelImpact(12)).toBe(
      'Hành động này sẽ hủy sự kiện và thông báo tới 12 sinh viên đã đăng ký.'
    );
    expect(describeCancelImpact(1)).toBe('Hành động này sẽ hủy sự kiện và thông báo tới 1 sinh viên đã đăng ký.');
  });

  it('says that nobody is notified when no student registered', () => {
    expect(describeCancelImpact(0)).toBe(
      'Hành động này sẽ hủy sự kiện. Chưa có sinh viên nào đăng ký nên không có thông báo nào được gửi.'
    );
  });
});
