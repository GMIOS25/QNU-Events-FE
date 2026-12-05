// Hợp đồng khiếu nại 2 vòng — BE docs/api/sprint2-contract.md §6 (QE-59, A-REV-07)

export type AppealCategory =
  | 'ATTENDANCE_MISSING'
  | 'EVIDENCE_REJECTED'
  | 'GPS_OR_QR_ERROR'
  | 'NO_SHOW_WAIVER'
  | 'OTHER';

export type AppealStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED';

export type AppealRole = 'CVHT' | 'EVENT_OWNER';

export interface AppealDto {
  id: string;
  eventId: string;
  eventTitle: string;
  attendanceId?: string;
  round: 1 | 2;
  parentAppealId?: string; // Vòng 2 trỏ về đơn Vòng 1
  category: AppealCategory;
  assignedRole: AppealRole;
  status: AppealStatus;
  reason: string;
  t0At: string;
  deadlineAt: string; // Hạn nộp của vòng này
  createdAt: string;
  decidedAt?: string;
  decidedRole?: AppealRole;
  decisionNote?: string;
  // Server tính (R9), phục vụ timeline đếm ngược phía FE
  canEscalate: boolean;
  escalateDeadlineAt?: string; // min(decidedAt + 3 ngày, t0At + 30 ngày), 23:59:59 GMT+7
}

export interface CreateAppealRequest {
  category: AppealCategory;
  attendanceId?: string; // Bắt buộc khi category = EVIDENCE_REJECTED
  reason: string;
}

export interface EscalateAppealRequest {
  reason: string;
}

export interface MyAppealsQuery {
  eventId?: string;
  status?: AppealStatus;
  page?: number;
  size?: number;
}

// A-REV-09: reason bắt buộc 10..2000 ký tự
export const APPEAL_REASON_MIN = 10;
export const APPEAL_REASON_MAX = 2000;
