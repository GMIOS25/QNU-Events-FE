import type { EventDetail, EventStateAction } from './types';

export type RegistrationGate = 'OPEN' | 'FULL' | 'CLOSED_EARLY' | 'DEADLINE_PASSED';
export type AttendanceGate = 'SCHEDULED' | 'OPEN' | 'ENDED' | 'CLOSED_MANUALLY';
export type GateTone = 'open' | 'pending' | 'closed';

export interface GateToggle {
  action: EventStateAction;
  label: string;
}

export interface GateState {
  gate: RegistrationGate | AttendanceGate;
  label: string;
  tone: GateTone;
  toggle: GateToggle | null;
}

type GateEvent = Pick<
  EventDetail,
  'registrationDeadline' | 'attendanceOpenAt' | 'attendanceCloseAt' | 'remainingQuota' | 'registrationClosedEarly' | 'attendanceManualState'
>;

// Cổng đăng ký và cổng điểm danh được suy từ trường thô chứ không từ registrationOpen/attendanceOpen,
// vì hai cờ đó còn phụ thuộc giờ và chỗ trống nên không nói lên được chủ sự kiện còn thao tác được gì.
export function describeRegistrationGate(event: GateEvent, now: number): GateState {
  const beforeDeadline = now <= new Date(event.registrationDeadline).getTime();

  if (event.registrationClosedEarly) {
    return {
      gate: 'CLOSED_EARLY',
      label: 'Đã đóng đăng ký',
      tone: 'closed',
      toggle: beforeDeadline ? { action: 'OPEN_REG', label: 'Mở đăng ký' } : null,
    };
  }
  if (!beforeDeadline) {
    return { gate: 'DEADLINE_PASSED', label: 'Đã hết hạn đăng ký', tone: 'closed', toggle: null };
  }
  // Hết suất thì server không cho đăng ký nữa, nhưng cổng theo lịch vẫn mở nên chủ sự kiện vẫn đóng được.
  if (event.remainingQuota <= 0) {
    return {
      gate: 'FULL',
      label: 'Đã hết suất đăng ký',
      tone: 'closed',
      toggle: { action: 'CLOSE_REG', label: 'Đóng đăng ký' },
    };
  }
  return {
    gate: 'OPEN',
    label: 'Đang mở đăng ký',
    tone: 'open',
    toggle: { action: 'CLOSE_REG', label: 'Đóng đăng ký' },
  };
}

export function describeAttendanceGate(event: GateEvent, now: number): GateState {
  const toggle: GateToggle = { action: 'CLOSE_ATT', label: 'Đóng điểm danh' };

  if ((event.attendanceManualState ?? 'AUTO') === 'CLOSED') {
    const insideWindow =
      now >= new Date(event.attendanceOpenAt).getTime() && now <= new Date(event.attendanceCloseAt).getTime();
    return {
      gate: 'CLOSED_MANUALLY',
      label: 'Đã đóng điểm danh',
      tone: 'closed',
      toggle: insideWindow ? { action: 'AUTO_ATT', label: 'Mở lại điểm danh' } : null,
    };
  }
  if (now < new Date(event.attendanceOpenAt).getTime()) {
    return { gate: 'SCHEDULED', label: 'Chưa đến giờ điểm danh', tone: 'pending', toggle };
  }
  if (now > new Date(event.attendanceCloseAt).getTime()) {
    return { gate: 'ENDED', label: 'Đã kết thúc điểm danh', tone: 'closed', toggle };
  }
  return { gate: 'OPEN', label: 'Đang điểm danh', tone: 'open', toggle };
}

export const CANCEL_REASON_MIN_LENGTH = 10;
export const CANCEL_REASON_MAX_LENGTH = 500;

const INVALID_CANCEL_REASON = `Lý do hủy sự kiện phải từ ${CANCEL_REASON_MIN_LENGTH} đến ${CANCEL_REASON_MAX_LENGTH} ký tự.`;

export function validateCancelReason(reason: string): string | null {
  const length = reason.trim().length;
  return length < CANCEL_REASON_MIN_LENGTH || length > CANCEL_REASON_MAX_LENGTH ? INVALID_CANCEL_REASON : null;
}

export function describeCancelImpact(registeredCount: number): string {
  if (registeredCount === 0) {
    return 'Hành động này sẽ hủy sự kiện. Chưa có sinh viên nào đăng ký nên không có thông báo nào được gửi.';
  }
  return `Hành động này sẽ hủy sự kiện và thông báo tới ${registeredCount} sinh viên đã đăng ký.`;
}
