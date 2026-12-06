import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { fetchMyAttendance } from '../../api/events';
import { formatDateTime } from '../../lib/time';
import { SecureEvidenceImage } from '../evidence/SecureEvidenceImage';

interface MyEvidenceDialogProps {
  eventId: string;
  eventTitle: string;
  onClose: () => void;
}

/**
 * Sinh viên xem minh chứng của chính mình từ trang Lịch sử (UC021 bước 5, QE-162).
 * HistoryItem không có evidenceId nên chỉ khi mở mới gọi GET /events/{id}/attendance/me để lấy.
 */
export const MyEvidenceDialog: React.FC<MyEvidenceDialogProps> = ({ eventId, eventTitle, onClose }) => {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['my-attendance', eventId],
    queryFn: () => fetchMyAttendance(eventId),
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="my-evidence-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl p-6 shadow-xl border border-slate-200 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="my-evidence-title" className="text-lg font-semibold text-slate-900">
              Minh chứng của tôi
            </h3>
            <p className="text-sm text-slate-500">{eventTitle}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {isLoading && <p className="text-sm text-slate-500">Đang tải thông tin minh chứng...</p>}
        {isError && (
          <p className="text-sm text-red-700">
            Không tải được thông tin minh chứng.{' '}
            <button type="button" className="underline cursor-pointer" onClick={() => refetch()}>
              Thử lại
            </button>
          </p>
        )}

        {data &&
          (data.evidenceId ? (
            <>
              {data.submittedAt && (
                <p className="text-xs text-slate-500">Nộp lúc {formatDateTime(data.submittedAt)}</p>
              )}
              <SecureEvidenceImage evidenceId={data.evidenceId} alt="Ảnh minh chứng của tôi" />
              {data.rejectionReason && (
                <p className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
                  Lý do từ chối: {data.rejectionReason}
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-slate-600">Không có ảnh minh chứng nào còn lưu cho sự kiện này.</p>
          ))}
      </div>
    </div>
  );
};
