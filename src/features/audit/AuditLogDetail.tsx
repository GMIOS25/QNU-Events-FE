import React, { useEffect } from 'react';
import { Lock, X } from 'lucide-react';
import { formatDateTime } from '../../lib/time';
import type { AuditLogDto } from './types';

const OUTCOME_TEXT = { SUCCESS: 'Thành công', REJECTED: 'Bị từ chối', DENIED: 'Không có quyền' } as const;

/** Chi tiết một bản ghi nhật ký (chỉ đọc). details hiển thị nguyên văn, giữ "[REDACTED]" do BE che. */
export const AuditLogDetail: React.FC<{ log: AuditLogDto; onClose: () => void }> = ({ log, onClose }) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const rows: Array<[string, React.ReactNode]> = [
    ['Thời điểm', formatDateTime(log.occurredAt)],
    [
      'Người thực hiện',
      log.actorId
        ? `${log.actorFullName ?? ''} (${log.actorLoginId ?? log.actorId})${log.actorRole ? ` · ${log.actorRole}` : ''}`
        : 'Hệ thống',
    ],
    ['Hành động', <span key="action" className="font-mono">{log.action}</span>],
    ['Đối tượng', `${log.targetType}${log.targetId ? ` · ${log.targetId}` : ''}`],
    ['Kết quả', OUTCOME_TEXT[log.outcome]],
    ['Mã lý do', log.reasonCode ?? '—'],
    ['Request ID', log.requestId ?? '—'],
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="audit-detail-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl p-6 shadow-xl border border-slate-200 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h3 id="audit-detail-title" className="text-lg font-semibold text-slate-900">
            Chi tiết nhật ký
          </h3>
          <button type="button" onClick={onClose} aria-label="Đóng" className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-[10rem_1fr] gap-x-4 gap-y-1.5 text-sm">
          {rows.map(([label, value]) => (
            <React.Fragment key={label}>
              <dt className="text-slate-500">{label}</dt>
              <dd className="text-slate-900 break-all">{value}</dd>
            </React.Fragment>
          ))}
        </dl>

        <section>
          <h4 className="text-sm font-semibold text-slate-800 mb-1">Dữ liệu chi tiết (details)</h4>
          <pre data-testid="audit-details-json" className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-all">
            {JSON.stringify(log.details ?? {}, null, 2)}
          </pre>
        </section>

        <p className="text-xs text-slate-500 flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          Bản ghi bất biến: hệ thống không cho phép sửa hoặc xóa nhật ký kiểm toán.
        </p>
      </div>
    </div>
  );
};
