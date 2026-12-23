import React from 'react';
import {
  CloudUpload,
  RefreshCw,
  CheckCircle2,
  Hourglass,
  AlertTriangle,
  WifiOff,
  X,
} from 'lucide-react';
import { Button } from '../../../components/Button';
import { formatDateTime } from '../../../lib/time';
import { formatDistanceMeters } from '../gpsUtils';
import type { OfflineQueueItem } from './types';

export interface EventOfflineQueuePanelProps {
  items: OfflineQueueItem[];
  isOnline: boolean;
  isSyncing: boolean;
  onSyncNow: () => void;
  onDismissItem: (clientAttemptId: string) => void;
}

function methodLabel(method: OfflineQueueItem['method']): string {
  switch (method) {
    case 'OFFLINE_QR':
      return 'QR ngoại tuyến';
    case 'OFFLINE_GPS':
      return 'GPS ngoại tuyến';
    case 'EVIDENCE':
      return 'Ảnh minh chứng ngoại tuyến';
  }
}

/**
 * Thẻ hiển thị trạng thái hàng đợi ngoại tuyến ngay trong khối điểm danh của từng sự kiện
 * (Figma: "Đã lưu lượt quét" / "Chờ đồng bộ" / "Thử đồng bộ" / lý do bị từ chối).
 */
export const EventOfflineQueuePanel: React.FC<EventOfflineQueuePanelProps> = ({
  items,
  isOnline,
  isSyncing,
  onSyncNow,
  onDismissItem,
}) => {
  if (items.length === 0) {
    return null;
  }

  const pendingCount = items.filter(
    (item) => item.state === 'PENDING_SYNC' || item.state === 'SYNCING'
  ).length;

  return (
    <div
      data-testid="event-offline-queue-panel"
      className="bg-white border border-[#0789B7]/25 rounded-lg p-3.5 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#25435E]">
          {!isOnline ? (
            <WifiOff className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
          ) : (
            <CloudUpload className="w-4 h-4 text-[#0789B7] shrink-0" aria-hidden="true" />
          )}
          <span>
            Hàng đợi ngoại tuyến của sự kiện này ({items.length})
          </span>
        </div>

        {pendingCount > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onSyncNow}
            disabled={!isOnline || isSyncing}
            loading={isSyncing}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            {isSyncing ? 'Đang đồng bộ...' : 'Thử đồng bộ'}
          </Button>
        )}
      </div>

      {!isOnline && pendingCount > 0 && (
        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
          Đã lưu lượt điểm danh trên thiết bị. Hệ thống sẽ tự động đồng bộ trong vòng 10 giây ngay khi có kết nối mạng trở lại (tối đa 24 giờ sau khi đóng điểm danh).
        </p>
      )}

      <ul className="space-y-2">
        {items.map((item) => (
          <li
            key={item.clientAttemptId}
            className={`rounded-lg border px-3 py-2 text-xs flex items-start justify-between gap-2 ${
              item.state === 'REJECTED'
                ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                : item.state === 'SYNCED' && item.serverOutcome === 'ACCEPTED'
                  ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                  : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          >
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap font-semibold">
                {item.state === 'PENDING_SYNC' && (
                  <>
                    <Hourglass className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                    <span>{methodLabel(item.method)} · Chờ đồng bộ</span>
                  </>
                )}
                {item.state === 'SYNCING' && (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 text-sky-600 animate-spin shrink-0" aria-hidden="true" />
                    <span>{methodLabel(item.method)} · Đang đồng bộ</span>
                  </>
                )}
                {item.state === 'SYNCED' && item.serverOutcome === 'PENDING' && (
                  <>
                    <Hourglass className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                    <span>{methodLabel(item.method)} · Đã đồng bộ (Chờ Ban cán sự duyệt)</span>
                    {item.isOfflineLateSync && (
                      <span
                        data-testid="offline-late-sync-badge"
                        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200"
                      >
                        Đồng bộ muộn
                      </span>
                    )}
                  </>
                )}
                {item.state === 'SYNCED' && item.serverOutcome !== 'PENDING' && (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                    <span>{methodLabel(item.method)} · Đã đồng bộ thành công</span>
                    {item.isOfflineLateSync && (
                      <span
                        data-testid="offline-late-sync-badge"
                        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200"
                      >
                        Đồng bộ muộn
                      </span>
                    )}
                  </>
                )}
                {item.state === 'REJECTED' && (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" aria-hidden="true" />
                    <span>{methodLabel(item.method)} · Bị từ chối</span>
                  </>
                )}
              </div>

              <p className="text-[11px] opacity-80">
                Ghi nhận lúc {formatDateTime(item.capturedAt)}
                {item.fileName ? ` · ${item.fileName}` : ''}
                {typeof item.fileSizeBytes === 'number' && item.fileSizeBytes > 0
                  ? ` (${(item.fileSizeBytes / 1024).toFixed(1)} KB)`
                  : ''}
              </p>

              {item.state === 'SYNCED' &&
                item.method === 'OFFLINE_GPS' &&
                typeof item.distanceMeters === 'number' &&
                typeof item.allowedRadiusMeters === 'number' && (
                  <p className="text-[11px] opacity-85" data-testid="offline-gps-verified-distance">
                    Khoảng cách xác thực:{' '}
                    {formatDistanceMeters(item.distanceMeters, item.allowedRadiusMeters, false)} /{' '}
                    {item.allowedRadiusMeters} m cho phép.
                  </p>
                )}

              {item.errorMessage && (
                <p className="text-[11px] font-medium">
                  {item.errorMessage}
                </p>
              )}

              {item.state === 'REJECTED' && item.syncDeadlineAt && (
                <p className="text-[11px] opacity-85" data-testid="offline-sync-deadline-info">
                  Hạn đồng bộ đã kết thúc lúc {formatDateTime(item.syncDeadlineAt)}.
                </p>
              )}

              {item.state === 'REJECTED' && typeof item.remainingAttempts === 'number' && (
                <p className="text-[11px] opacity-85" data-testid="offline-remaining-attempts">
                  {item.remainingAttempts > 0
                    ? `Còn ${item.remainingAttempts} lượt thử điểm danh tự động.`
                    : 'Bạn đã dùng hết 3/3 lượt thử điểm danh tự động.'}
                </p>
              )}
            </div>

            {(item.state === 'SYNCED' || item.state === 'REJECTED') && (
              <button
                type="button"
                onClick={() => onDismissItem(item.clientAttemptId)}
                aria-label="Đóng kết quả đồng bộ này"
                className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-white/70 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};
