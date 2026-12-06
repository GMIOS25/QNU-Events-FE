import { ApiErrorException } from '../../api/client';
import { formatDateTime } from '../../lib/time';
import type { HistoryItem } from '../events/types';
import type { AppealCategory } from './types';

export const CATEGORY_LABELS: Record<AppealCategory, string> = {
  ATTENDANCE_MISSING: 'Đã tham gia nhưng không được ghi nhận điểm danh',
  EVIDENCE_REJECTED: 'Minh chứng bị từ chối',
  GPS_OR_QR_ERROR: 'Lỗi GPS / mã QR khi điểm danh',
  NO_SHOW_WAIVER: 'Xin miễn chế tài vắng mặt (no-show)',
  OTHER: 'Lý do khác',
};

export const CATEGORY_HINTS: Record<AppealCategory, string> = {
  ATTENDANCE_MISSING: 'Xử lý bởi Cố vấn học tập. Hạn: 5 ngày lịch kể từ khi đóng điểm danh.',
  EVIDENCE_REJECTED: 'Xử lý bởi Cố vấn học tập. Hạn: 5 ngày lịch kể từ khi minh chứng bị từ chối.',
  GPS_OR_QR_ERROR: 'Xử lý bởi Cố vấn học tập. Hạn: 5 ngày lịch kể từ khi đóng điểm danh.',
  NO_SHOW_WAIVER: 'Gửi thẳng Ban tổ chức, không phúc khảo được. Hạn: 5 ngày lịch kể từ khi đóng điểm danh.',
  OTHER: 'Xử lý bởi Cố vấn học tập. Hạn: 5 ngày lịch kể từ khi đóng điểm danh.',
};

/**
 * Các loại khiếu nại Vòng 1 nên đưa ra cho một dòng lịch sử. Đây chỉ là gợi ý hiển thị —
 * server vẫn là nơi quyết định (APPEAL_NOT_ELIGIBLE / APPEAL_WINDOW_CLOSED), FE không tự tính hạn.
 */
export function eligibleAppealCategories(item: HistoryItem): AppealCategory[] {
  if (item.registrationStatus === 'CANCELLED' || item.registrationStatus === 'WAITING_LIST') return [];

  const categories: AppealCategory[] = [];
  if (item.registrationStatus === 'NO_SHOW') categories.push('NO_SHOW_WAIVER');
  // EVIDENCE_REJECTED bắt buộc attendanceId; nếu BE chưa trả thì không đưa ra lựa chọn này.
  if (item.evidenceStatus === 'REJECTED' && item.attendanceId) categories.push('EVIDENCE_REJECTED');
  if (item.attendanceStatus !== 'ACCEPTED') {
    categories.push('ATTENDANCE_MISSING', 'GPS_OR_QR_ERROR', 'OTHER');
  }
  return categories;
}

/** Hiện nút "Gửi khiếu nại" khi chưa có đơn, sự kiện đã bắt đầu và có ít nhất một loại phù hợp. */
export function canOpenNewAppeal(item: HistoryItem, nowMs: number): boolean {
  if (item.appealStatus) return false;
  if (new Date(item.startAt).getTime() > nowMs) return false;
  return eligibleAppealCategories(item).length > 0;
}

export function appealErrorMessage(err: unknown): string {
  if (!(err instanceof ApiErrorException)) {
    return 'Không thể kết nối máy chủ. Vui lòng thử lại.';
  }
  const { code, message, details } = err.apiError;
  const round = details?.round as number | undefined;
  const deadlineAt = details?.deadlineAt as string | undefined;
  switch (code) {
    case 'APPEAL_WINDOW_CLOSED':
      return `Đã quá hạn gửi ${round === 2 ? 'phúc khảo vòng 2' : 'khiếu nại vòng 1'}${
        deadlineAt ? ` (hạn ${formatDateTime(deadlineAt)})` : ''
      }.`;
    case 'APPEAL_ALREADY_SUBMITTED':
      return `Bạn đã gửi ${round === 2 ? 'phúc khảo vòng 2' : 'khiếu nại vòng 1'} cho sự kiện này rồi.`;
    case 'APPEAL_NOT_ELIGIBLE':
      return 'Bạn chưa đủ điều kiện gửi khiếu nại loại này (ví dụ: chưa đóng điểm danh hoặc không có minh chứng bị từ chối).';
    case 'ALREADY_CHECKED_IN':
      return 'Bạn đã được ghi nhận điểm danh cho sự kiện này nên không cần khiếu nại.';
    case 'NOT_REGISTERED':
      return 'Bạn không có đăng ký hợp lệ cho sự kiện này.';
    case 'VERSION_CONFLICT':
      return 'Đơn này không thể phúc khảo (vòng 1 chưa có kết quả, đã được chấp nhận hoặc là đơn xin miễn no-show).';
    case 'NOT_FOUND':
      return 'Không tìm thấy sự kiện hoặc đơn khiếu nại.';
    case 'VALIDATION_FAILED': {
      const fields = details?.fields as Record<string, string> | undefined;
      const first = fields ? Object.values(fields)[0] : undefined;
      return first || message || 'Dữ liệu không hợp lệ.';
    }
    default:
      return message || 'Không thể gửi khiếu nại. Vui lòng thử lại.';
  }
}
