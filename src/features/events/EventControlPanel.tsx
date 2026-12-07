import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ban, SlidersHorizontal } from 'lucide-react';
import { cancelEvent, updateEventState } from '../../api/events';
import { ApiErrorException } from '../../api/client';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ErrorBanner } from '../../components/ErrorBanner';
import { formatDateTime } from '../../lib/time';
import { useNow } from '../../lib/useNow';
import {
  CANCEL_REASON_MAX_LENGTH,
  describeAttendanceGate,
  describeCancelImpact,
  describeRegistrationGate,
  validateCancelReason,
} from './eventControls';
import type { GateState, GateToggle, GateTone } from './eventControls';
import type { EventDetail, EventPerspective, EventStateAction } from './types';
import { eventDetailQueryKey } from './perspective';

interface EventControlPanelProps {
  eventId: string;
  event: EventDetail;
  // Góc nhìn mà trang chi tiết đang mở; thiếu là trang không theo góc nhìn nào.
  perspective?: EventPerspective;
}

const GATE_DOT_CLASS: Record<GateTone, string> = {
  open: 'bg-emerald-500',
  pending: 'bg-amber-400',
  closed: 'bg-slate-400',
};

// Nhãn cổng phụ thuộc giờ nên làm mới định kỳ khi trang mở lâu; server vẫn tự kiểm tra lúc bấm.
const GATE_REFRESH_MS = 30_000;

function describeError(err: unknown, fallback: string): { message: string; fields: Record<string, string> } {
  if (!(err instanceof ApiErrorException)) {
    return { message: fallback, fields: {} };
  }
  const fields = err.apiError.details?.fields ?? {};
  return {
    message: err.apiError.message || fallback,
    fields: Object.fromEntries(
      Object.entries(fields).filter((pair): pair is [string, string] => typeof pair[1] === 'string')
    ),
  };
}

const GateRow: React.FC<{
  label: string;
  state: GateState;
  disabled: boolean;
  loading: boolean;
  onToggle: (action: EventStateAction) => void;
}> = ({ label, state, disabled, loading, onToggle }) => {
  const toggle = state.toggle;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex items-center gap-x-3">
        <span className="w-20 sm:w-24 text-sm font-medium text-slate-700">{label}</span>
        <span className="inline-flex items-center gap-2 text-sm text-slate-600">
          <span aria-hidden="true" className={`w-2 h-2 rounded-full ${GATE_DOT_CLASS[state.tone]}`} />
          {state.label}
        </span>
      </div>
      {toggle && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          loading={loading}
          onClick={() => onToggle(toggle.action)}
        >
          {toggle.label}
        </Button>
      )}
    </div>
  );
};

export const EventControlPanel: React.FC<EventControlPanelProps> = ({ eventId, event, perspective }) => {
  const queryClient = useQueryClient();
  // Trang chi tiết có thể đang mở sự kiện theo một góc nhìn; phải ghi vào đúng mục cache mà trang đang đọc.
  const detailQueryKey = eventDetailQueryKey(eventId, perspective);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const now = useNow(GATE_REFRESH_MS);
  const registration = describeRegistrationGate(event, now);
  const attendance = describeAttendanceGate(event, now);

  // Dữ liệu server trả về đã là trạng thái mới nhất nên thay thẳng vào cache; hủy lần tải đang chạy
  // kẻo nó về sau và ghi đè bằng dữ liệu cũ hơn.
  const applyDetail = async (detail: EventDetail) => {
    await queryClient.cancelQueries({ queryKey: detailQueryKey });
    queryClient.setQueryData(detailQueryKey, detail);
    queryClient.invalidateQueries({ queryKey: ['events'] });
  };

  // Chỉ tải lại khi server đã trả lời (dữ liệu có thể đã đổi); mất mạng thì dữ liệu còn nguyên,
  // mà lần tải lại lỗi sẽ khiến trang chi tiết hiện màn "không tìm thấy".
  const reloadIfServerAnswered = (err: unknown) => {
    if (err instanceof ApiErrorException) queryClient.invalidateQueries({ queryKey: detailQueryKey });
  };

  const stateMutation = useMutation({
    mutationFn: (action: EventStateAction) => updateEventState(eventId, action),
    onSuccess: (detail) => {
      setActionError(null);
      return applyDetail(detail);
    },
    onError: (err) => {
      setActionError(describeError(err, 'Không thể thay đổi trạng thái sự kiện.').message);
      reloadIfServerAnswered(err);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (cancelReason: string) => cancelEvent(eventId, cancelReason),
    onSuccess: (detail) => {
      setConfirmCancel(false);
      setActionError(null);
      return applyDetail(detail);
    },
    onError: (err) => {
      // Đóng hộp thoại để lỗi hiện rõ trên trang, thay vì bị hộp thoại che.
      setConfirmCancel(false);
      const { message, fields } = describeError(err, 'Không thể hủy sự kiện.');
      if (fields.reason) {
        setReasonError(fields.reason);
        return;
      }
      setActionError(message);
      reloadIfServerAnswered(err);
    },
  });

  const busy = stateMutation.isPending || cancelMutation.isPending;
  const isBusyAction = (toggle: GateToggle | null) =>
    stateMutation.isPending && toggle?.action === stateMutation.variables;

  const requestCancel = () => {
    const error = validateCancelReason(reason);
    setReasonError(error);
    if (!error) setConfirmCancel(true);
  };

  return (
    <section
      aria-labelledby="event-control-heading"
      className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs mb-6"
    >
      <h2
        id="event-control-heading"
        className="text-base font-semibold text-slate-900 flex items-center gap-2"
      >
        <SlidersHorizontal className="w-4 h-4 text-blue-600" />
        Bảng điều khiển sự kiện
      </h2>

      {actionError && (
        <div className="mt-4">
          <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
        </div>
      )}

      <div className="mt-4 space-y-3">
        <GateRow
          label="Đăng ký"
          state={registration}
          disabled={busy}
          loading={isBusyAction(registration.toggle)}
          onToggle={(action) => stateMutation.mutate(action)}
        />
        <GateRow
          label="Điểm danh"
          state={attendance}
          disabled={busy}
          loading={isBusyAction(attendance.toggle)}
          onToggle={(action) => stateMutation.mutate(action)}
        />
      </div>

      <div className="border-t border-slate-100 mt-5 pt-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Hủy sự kiện</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Sinh viên sẽ không còn thấy sự kiện này; những người đã đăng ký sẽ nhận được thông báo kèm lý do.
          </p>
        </div>
        <div>
          <label htmlFor="event-cancel-reason" className="block text-sm font-medium text-slate-700">
            Lý do hủy (10–500 ký tự)
          </label>
          <textarea
            id="event-cancel-reason"
            rows={2}
            maxLength={CANCEL_REASON_MAX_LENGTH}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setReasonError(null);
            }}
            aria-invalid={Boolean(reasonError)}
            aria-describedby={reasonError ? 'event-cancel-reason-error' : 'event-cancel-reason-count'}
            className={`w-full mt-1 px-3.5 py-2 border rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 ${
              reasonError
                ? 'border-red-400 focus:border-red-500 focus:ring-red-200 bg-red-50/30'
                : 'border-slate-300 focus:border-blue-500 focus:ring-blue-200'
            }`}
          />
          <div className="flex items-start justify-between gap-3 mt-1">
            {reasonError ? (
              <p
                id="event-cancel-reason-error"
                className="text-xs font-medium text-red-600 flex items-center gap-1"
              >
                <span aria-hidden="true">⚠</span> {reasonError}
              </p>
            ) : (
              <span />
            )}
            <p id="event-cancel-reason-count" className="text-xs text-slate-500 shrink-0">
              {reason.trim().length}/{CANCEL_REASON_MAX_LENGTH}
            </p>
          </div>
        </div>
        <div className="flex justify-end">
          <Button
            type="button"
            variant="danger"
            size="sm"
            icon={<Ban className="w-4 h-4" />}
            disabled={busy}
            onClick={requestCancel}
          >
            Hủy sự kiện
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmCancel}
        variant="danger"
        title="Hủy sự kiện?"
        description={describeCancelImpact(event.registeredCount)}
        confirmLabel="Hủy sự kiện"
        cancelLabel="Không hủy"
        loading={cancelMutation.isPending}
        onConfirm={() => cancelMutation.mutate(reason.trim())}
        onCancel={() => setConfirmCancel(false)}
      />
    </section>
  );
};

export const EventCancelNotice: React.FC<{ event: EventDetail }> = ({ event }) => {
  const notice = useRef<HTMLDivElement>(null);

  // Nút xác nhận vừa biến mất cùng hộp thoại, nên đưa focus về thông báo để bàn phím không rơi về đầu trang.
  useEffect(() => {
    notice.current?.focus();
  }, []);

  return (
    <div
      ref={notice}
      tabIndex={-1}
      role="status"
      className="bg-red-50 border border-red-200 rounded-2xl p-4 sm:p-5 mb-6 flex items-start gap-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2"
    >
      <div className="w-9 h-9 rounded-lg bg-red-100 flex items-center justify-center text-red-600 shrink-0">
        <Ban className="w-4 h-4" />
      </div>
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-red-900">Sự kiện đã bị hủy</h2>
        {event.cancelReason && (
          <p className="text-sm text-red-800 mt-1">
            <span className="font-medium">Lý do:</span>{' '}
            <span className="whitespace-pre-wrap">{event.cancelReason}</span>
          </p>
        )}
        {event.cancelledAt && (
          <p className="text-xs text-red-700 mt-1">Thời gian hủy: {formatDateTime(event.cancelledAt)}</p>
        )}
      </div>
    </div>
  );
};
