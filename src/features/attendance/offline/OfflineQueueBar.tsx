import React, { useState } from 'react';
import {
  WifiOff,
  CloudUpload,
  RefreshCw,
  CheckCircle2,
  Hourglass,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../../components/Button';
import { formatDateTime } from '../../../lib/time';
import { hasStoredAccessToken, useOfflineQueue } from './useOfflineQueue';
import type { OfflineQueueItem } from './types';

function formatMethodLabel(method: OfflineQueueItem['method']): string {
  switch (method) {
    case 'OFFLINE_QR':
      return 'QR ngoại tuyến';
    case 'OFFLINE_GPS':
      return 'GPS ngoại tuyến';
    case 'EVIDENCE':
      return 'Minh chứng ngoại tuyến';
  }
}

function renderItemStatusBadge(item: OfflineQueueItem) {
  if (item.state === 'SYNCING') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-100 text-sky-800 border border-sky-200">
        <RefreshCw className="w-3 h-3 animate-spin" aria-hidden="true" />
        Đang đồng bộ
      </span>
    );
  }
  if (item.state === 'PENDING_SYNC') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-200">
        <Hourglass className="w-3 h-3" aria-hidden="true" />
        Chờ đồng bộ
      </span>
    );
  }
  if (item.state === 'SYNCED' && item.serverOutcome === 'PENDING') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-300">
        <Hourglass className="w-3 h-3" aria-hidden="true" />
        Chờ BCS duyệt
      </span>
    );
  }
  if (item.state === 'SYNCED') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
        Đã đồng bộ (Hợp lệ)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-800 border border-rose-200">
      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
      Bị từ chối
    </span>
  );
}

/**
 * Thanh trạng thái hàng đợi ngoại tuyến trên Shell cho Sinh viên (UC019 / QE-33 / QE-196).
 *
 * - Tự động đồng bộ trong <= 10 giây khi trình duyệt trực tuyến và có phiên đăng nhập hợp lệ.
 * - Khóa chặt theo {@code user.id}; không hiển thị với vai trò không phải {@code STUDENT}.
 * - Ẩn hoàn toàn khi đang trực tuyến và không có mục nào trong hàng đợi.
 */
export const OfflineQueueBar: React.FC = () => {
  const { user, token, hasRole } = useAuth();
  const [expanded, setExpanded] = useState(false);

  const isStudent = hasRole('STUDENT');
  const studentUserId = isStudent && user?.id ? user.id : null;
  const hasValidSession = Boolean(studentUserId && (token || hasStoredAccessToken()));

  const {
    items,
    isOnline,
    isSyncing,
    pendingCount,
    syncedCount,
    rejectedCount,
    syncNow,
    dismissItem,
    clearSettled,
  } = useOfflineQueue({
    userId: studentUserId,
    enableAutoSync: Boolean(studentUserId),
    canSync: hasValidSession,
  });

  if (!studentUserId) {
    return null;
  }

  if (isOnline && items.length === 0) {
    return null;
  }

  const hasSettledItems = syncedCount + rejectedCount > 0;

  return (
    <section
      aria-label="Hàng đợi đồng bộ điểm danh ngoại tuyến"
      data-testid="offline-queue-bar"
      className={`border-b px-4 sm:px-6 lg:px-8 py-2.5 transition-colors ${
        !isOnline
          ? 'bg-amber-50 border-amber-200 text-amber-950'
          : rejectedCount > 0 && pendingCount === 0
            ? 'bg-rose-50 border-rose-200 text-rose-950'
            : pendingCount > 0
              ? 'bg-[#E5F4FC] border-[#0789B7]/25 text-[#25435E]'
              : 'bg-emerald-50 border-emerald-200 text-emerald-950'
      }`}
    >
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {!isOnline ? (
              <WifiOff className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
            ) : (
              <CloudUpload className="w-4 h-4 text-[#0789B7] shrink-0" aria-hidden="true" />
            )}
            <div className="text-xs sm:text-sm font-medium leading-snug">
              {!isOnline && pendingCount === 0 && (
                <span>Đang mất kết nối mạng. Các lượt điểm danh hợp lệ sẽ được lưu cục bộ để đồng bộ sau.</span>
              )}
              {pendingCount > 0 && (
                <span data-testid="offline-queue-pending-text">
                  {!isOnline ? 'Đang ngoại tuyến · ' : ''}
                  Có <strong>{pendingCount}</strong> mục chờ đồng bộ
                  {rejectedCount > 0 ? ` · ${rejectedCount} mục bị từ chối` : ''}
                </span>
              )}
              {isOnline && pendingCount === 0 && rejectedCount > 0 && (
                <span>
                  Có <strong>{rejectedCount}</strong> mục điểm danh ngoại tuyến bị từ chối. Vui lòng xem lý do.
                </span>
              )}
              {isOnline && pendingCount === 0 && rejectedCount === 0 && syncedCount > 0 && (
                <span>
                  Đã đồng bộ <strong>{syncedCount}</strong> mục điểm danh ngoại tuyến.
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {pendingCount > 0 && (
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={() => void syncNow()}
                disabled={!isOnline || isSyncing || !hasValidSession}
                loading={isSyncing}
                icon={<RefreshCw className="w-3.5 h-3.5" />}
                title={!isOnline ? 'Cần có kết nối mạng để đồng bộ' : 'Đồng bộ các mục đang chờ lên máy chủ'}
              >
                {isSyncing ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}
              </Button>
            )}

            {hasSettledItems && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void clearSettled()}
                icon={<Trash2 className="w-3.5 h-3.5" />}
              >
                Dọn mục đã xử lý
              </Button>
            )}

            {items.length > 0 && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                aria-expanded={expanded}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#25435E] hover:bg-white/70 border border-transparent hover:border-[#DCE5EE] transition-colors cursor-pointer"
              >
                <span>{expanded ? 'Ẩn chi tiết' : `Chi tiết (${items.length})`}</span>
                {expanded ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </div>

        {expanded && items.length > 0 && (
          <ul
            data-testid="offline-queue-details"
            className="mt-2.5 pt-2.5 border-t border-black/10 space-y-2"
          >
            {items.map((item) => (
              <li
                key={item.clientAttemptId}
                data-testid={`offline-queue-item-${item.clientAttemptId}`}
                className="bg-white/95 rounded-lg border border-[#DCE5EE] px-3 py-2 flex items-start justify-between gap-3 text-xs text-[#25435E]"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold">{formatMethodLabel(item.method)}</span>
                    {renderItemStatusBadge(item)}
                    {item.isOfflineLateSync && item.state === 'SYNCED' && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                        Đồng bộ muộn (trong 24h)
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#546B7E] truncate">
                    {item.eventTitle || `Sự kiện ${item.eventId}`} · Ghi nhận lúc {formatDateTime(item.capturedAt)}
                  </p>
                  {item.errorMessage && (
                    <p
                      className={`text-[11px] font-medium ${
                        item.state === 'REJECTED' ? 'text-rose-700' : 'text-amber-800'
                      }`}
                    >
                      {item.errorMessage}
                      {item.reasonCode ? ` (${item.reasonCode})` : ''}
                    </p>
                  )}
                </div>

                {(item.state === 'SYNCED' || item.state === 'REJECTED') && (
                  <button
                    type="button"
                    onClick={() => void dismissItem(item.clientAttemptId)}
                    aria-label="Xóa thông báo mục ngoại tuyến này"
                    className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};
