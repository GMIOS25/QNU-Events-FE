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
  // Chỉ trả cho người xử lý (GET /advisor/appeals, GET /owner/appeals); không có email cá nhân.
  student?: { studentCode: string; fullName: string };

  // ---- QE-159: ĐỀ XUẤT bổ sung ở BE (chưa có trong contract) — vắng mặt thì FE ẩn phần tương ứng ----
  // Minh chứng mới nhất của bản ghi điểm danh trong đơn, để người xử lý xem ảnh qua
  // GET /api/v1/review/evidences/{evidenceId}/file (REQ-REV-015).
  evidenceId?: string;
  // Tóm tắt đơn Vòng 1 (chỉ có ở đơn Vòng 2) để Event Owner xem lịch sử khi phúc khảo.
  parentAppeal?: AppealParentSummary;
}

export interface AppealParentSummary {
  reason: string;
  status: AppealStatus;
  decidedAt?: string;
  decidedRole?: AppealRole;
  decisionNote?: string;
}

export type AppealDecision = 'ACCEPTED' | 'REJECTED';

export interface DecideAppealRequest {
  decision: AppealDecision;
  note?: string; // Bắt buộc khi REJECTED (1..2000 ký tự), tùy chọn khi ACCEPTED (A-REV-13..17)
}

export interface ReviewQueueQuery {
  status?: AppealStatus;
  eventId?: string;
  page?: number;
  size?: number;
}

export const DECISION_NOTE_MAX = 2000;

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
