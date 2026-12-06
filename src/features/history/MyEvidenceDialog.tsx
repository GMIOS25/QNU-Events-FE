import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { SecureEvidenceImage } from '../evidence/SecureEvidenceImage';
import type { HistoryItem } from '../events/types';

const EVIDENCE_STATUS_TEXT: Record<NonNullable<HistoryItem['evidenceStatus']>, string> = {
  PENDING: 'Đang chờ Ban cán sự duyệt',
  ACCEPTED: 'Đã được duyệt',
  REJECTED: 'Bị từ chối',
};

interface MyEvidenceDialogProps {
  evidenceId: string;
  eventTitle: string;
  evidenceStatus?: HistoryItem['evidenceStatus'];
  rejectionReason?: string;
  onClose: () => void;
}

/**
 * Sinh viên xem minh chứng của chính mình từ trang Lịch sử (UC021 bước 5, QE-162).
 * Dữ liệu lấy thẳng từ HistoryItem (evidenceId — BE PR #88), không gọi /attendance/me nên chạy đúng cả
 * minh chứng ACCEPTED và sự kiện CANCELLED; file đã dọn thì trình xem báo 404.
 */
export const MyEvidenceDialog: React.FC<MyEvidenceDialogProps> = ({
  evidenceId,
  eventTitle,
  evidenceStatus,
  rejectionReason,
  onClose,
}) => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
            {evidenceStatus && (
              <p data-testid="my-evidence-status" className="text-xs text-slate-600 mt-0.5">
                Trạng thái: {EVIDENCE_STATUS_TEXT[evidenceStatus]}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <SecureEvidenceImage evidenceId={evidenceId} alt="Ảnh minh chứng của tôi" />

        {evidenceStatus === 'REJECTED' && rejectionReason && (
          <p className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
            Lý do từ chối: {rejectionReason}
          </p>
        )}
      </div>
    </div>
  );
};
