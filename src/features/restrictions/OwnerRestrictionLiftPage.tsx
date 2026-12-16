import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ExternalLink,
  History,
  MessageSquareWarning,
  ShieldOff,
} from 'lucide-react';
import { liftRestriction } from '../../api/restrictions';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ErrorBanner } from '../../components/ErrorBanner';
import { formatDateTime } from '../../lib/time';
import { RestrictionStatusBadge } from './RestrictionStatusBadge';
import {
  LIFT_REASON_MAX_LENGTH,
  mapLiftRestrictionError,
  validateLiftReason,
  validateRestrictionId,
} from './restrictionRules';
import type { StudentRestrictionDto } from './types';

/**
 * O-08 / UC014 (QE-14): Giao diện dành riêng cho EVENT_OWNER gỡ thủ công chế tài hạn chế đăng ký 07 ngày.
 */
export const OwnerRestrictionLiftPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [restrictionId, setRestrictionId] = useState(() => searchParams.get('id')?.trim() ?? '');
  const [reason, setReason] = useState('');
  const [restrictionIdError, setRestrictionIdError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitErrorCode, setSubmitErrorCode] = useState<string | undefined>(undefined);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [liftedResults, setLiftedResults] = useState<StudentRestrictionDto[]>([]);

  const liftMutation = useMutation({
    mutationFn: (vars: { id: string; reason: string }) =>
      liftRestriction(vars.id, { reason: vars.reason }),
    onSuccess: (dto) => {
      setConfirmOpen(false);
      setSubmitError(null);
      setSubmitErrorCode(undefined);
      setRestrictionIdError(null);
      setReasonError(null);
      setRestrictionId('');
      setReason('');
      if (searchParams.has('id')) {
        setSearchParams({}, { replace: true });
      }
      setLiftedResults((prev) => [dto, ...prev]);
      queryClient.invalidateQueries({ queryKey: ['review-appeals'] });
      queryClient.invalidateQueries({ queryKey: ['my-notifications', 'restrictions'] });
    },
    onError: (err) => {
      setConfirmOpen(false);
      const mapped = mapLiftRestrictionError(err);
      if (mapped.reasonFieldError) {
        setReasonError(mapped.reasonFieldError);
        setSubmitError(null);
        setSubmitErrorCode(undefined);
        return;
      }
      setSubmitError(mapped.message);
      setSubmitErrorCode(mapped.code);
    },
  });

  const handleRequestLift = (event: React.FormEvent) => {
    event.preventDefault();
    const idErr = validateRestrictionId(restrictionId);
    const reasonErr = validateLiftReason(reason);
    setRestrictionIdError(idErr);
    setReasonError(reasonErr);
    setSubmitError(null);
    setSubmitErrorCode(undefined);
    if (idErr || reasonErr) {
      return;
    }
    setConfirmOpen(true);
  };

  const trimmedId = restrictionId.trim();
  const trimmedReason = reason.trim();
  const latestResult = liftedResults[0] ?? null;
  const previousResults = liftedResults.slice(1);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Gỡ chế tài hạn chế đăng ký (No-show)
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Chỉ Ban tổ chức sở hữu sự kiện nguồn mới được gỡ thủ công chế tài 07 ngày đang có hiệu
            lực hoặc đang tạm dừng để xem xét khiếu nại.
          </p>
        </div>

        <Link to="/owner/appeals" className="shrink-0">
          <Button variant="outline" size="sm" icon={<MessageSquareWarning className="w-4 h-4" />}>
            Xem phúc khảo &amp; xin miễn no-show
          </Button>
        </Link>
      </div>

      {submitError && (
        <ErrorBanner
          message={submitError}
          code={submitErrorCode}
          onDismiss={() => {
            setSubmitError(null);
            setSubmitErrorCode(undefined);
          }}
        />
      )}

      {latestResult && (
        <section
          role="status"
          data-testid="lift-success-card"
          aria-label="Kết quả gỡ chế tài"
          className="rounded-2xl border border-emerald-200 bg-emerald-50/90 p-5 text-emerald-950 shadow-2xs space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
              <h2 className="text-base font-bold text-emerald-950">Đã gỡ chế tài thành công</h2>
            </div>
            <RestrictionStatusBadge status={latestResult.status} />
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs sm:text-sm">
            <div className="min-w-0">
              <dt className="text-emerald-800/80 font-medium">Mã chế tài</dt>
              <dd className="font-mono text-xs break-all text-emerald-950 mt-0.5">
                {latestResult.id}
              </dd>
            </div>
            <div>
              <dt className="text-emerald-800/80 font-medium">Sự kiện nguồn</dt>
              <dd className="mt-0.5">
                <Link
                  to={`/events/${latestResult.sourceEventId}`}
                  className="inline-flex items-center gap-1 font-semibold text-emerald-900 underline hover:text-emerald-700"
                >
                  <span>{latestResult.sourceEventTitle}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </Link>
              </dd>
            </div>
            <div>
              <dt className="text-emerald-800/80 font-medium">Thời hạn hạn chế ban đầu</dt>
              <dd className="font-medium text-emerald-950 mt-0.5">
                {formatDateTime(latestResult.bannedUntil)}
              </dd>
            </div>
            <div>
              <dt className="text-emerald-800/80 font-medium">Thời điểm gỡ</dt>
              <dd className="font-medium text-emerald-950 mt-0.5">
                {formatDateTime(latestResult.liftedAt)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-emerald-800/80 font-medium">Lý do gỡ đã ghi nhận</dt>
              <dd className="mt-0.5 text-emerald-950 whitespace-pre-wrap break-words">
                {latestResult.liftedReason}
              </dd>
            </div>
          </dl>
        </section>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs">
        <form onSubmit={handleRequestLift} className="space-y-5" noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="restriction-id" className="text-sm font-medium text-slate-700">
              Mã chế tài (UUID) <span className="text-red-500" aria-hidden="true">*</span>
            </label>
            <input
              id="restriction-id"
              type="text"
              value={restrictionId}
              onChange={(e) => {
                setRestrictionId(e.target.value);
                if (restrictionIdError) setRestrictionIdError(null);
              }}
              placeholder="VD: 11111111-2222-3333-4444-555555555555"
              aria-invalid={Boolean(restrictionIdError)}
              aria-describedby={
                restrictionIdError ? 'restriction-id-error' : 'restriction-id-hint'
              }
              className={`w-full px-3.5 py-2 border rounded-lg text-sm font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                restrictionIdError
                  ? 'border-red-400 focus:border-red-500 focus:ring-red-200 bg-red-50/30'
                  : 'border-slate-300 focus:border-blue-500 focus:ring-blue-200'
              }`}
            />
            {restrictionIdError ? (
              <p id="restriction-id-error" className="text-xs font-medium text-red-600">
                {restrictionIdError}
              </p>
            ) : (
              <p id="restriction-id-hint" className="text-xs text-slate-500">
                Nhập chính xác mã chế tài do sinh viên cung cấp (định dạng UUID). Chế tài phải
                phát sinh từ sự kiện do bạn tạo và chưa ở trạng thái Đã gỡ hoặc Hết hạn.
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="restriction-lift-reason" className="text-sm font-medium text-slate-700">
              Lý do gỡ chế tài <span className="text-red-500" aria-hidden="true">*</span>
            </label>
            <textarea
              id="restriction-lift-reason"
              rows={3}
              maxLength={LIFT_REASON_MAX_LENGTH}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (reasonError) setReasonError(null);
              }}
              placeholder="Ghi rõ lý do gỡ hạn chế cho sinh viên (1–500 ký tự)..."
              aria-invalid={Boolean(reasonError)}
              aria-describedby={
                reasonError ? 'restriction-lift-reason-error' : 'restriction-lift-reason-count'
              }
              className={`w-full px-3.5 py-2 border rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                reasonError
                  ? 'border-red-400 focus:border-red-500 focus:ring-red-200 bg-red-50/30'
                  : 'border-slate-300 focus:border-blue-500 focus:ring-blue-200'
              }`}
            />
            <div className="flex items-start justify-between gap-3">
              {reasonError ? (
                <p id="restriction-lift-reason-error" className="text-xs font-medium text-red-600">
                  {reasonError}
                </p>
              ) : (
                <span className="text-xs text-slate-500">
                  Lý do này được lưu vào nhật ký kiểm toán và hồ sơ chế tài.
                </span>
              )}
              <span
                id="restriction-lift-reason-count"
                className="text-xs text-slate-500 shrink-0"
              >
                {trimmedReason.length}/{LIFT_REASON_MAX_LENGTH}
              </span>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button
              type="submit"
              variant="primary"
              loading={liftMutation.isPending}
              icon={<ShieldOff className="w-4 h-4" />}
            >
              Gỡ chế tài
            </Button>
          </div>
        </form>
      </div>

      {previousResults.length > 0 && (
        <section
          aria-label="Lịch sử gỡ trong phiên này"
          className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <History className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <h2>Lịch sử gỡ trong phiên này</h2>
          </div>
          <ul className="divide-y divide-slate-100">
            {previousResults.map((item) => (
              <li key={item.id} className="py-3 first:pt-0 last:pb-0 space-y-1 text-xs sm:text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    to={`/events/${item.sourceEventId}`}
                    className="font-semibold text-slate-900 hover:text-blue-600 underline"
                  >
                    {item.sourceEventTitle}
                  </Link>
                  <RestrictionStatusBadge status={item.status} />
                </div>
                <p className="font-mono text-xs text-slate-600 break-all">{item.id}</p>
                <p className="text-slate-600">
                  Lý do: {item.liftedReason} · Gỡ lúc {formatDateTime(item.liftedAt)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Xác nhận gỡ chế tài no-show"
        description={
          <div className="space-y-2 text-sm text-slate-600">
            <p>
              Bạn sắp gỡ bỏ hạn chế đăng ký cho mã chế tài{' '}
              <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded break-all text-slate-900">
                {trimmedId}
              </code>
              .
            </p>
            <p className="break-words">
              <span className="font-medium text-slate-800">Lý do:</span> {trimmedReason}
            </p>
            <p className="text-xs text-slate-500">
              Sau khi gỡ, sinh viên có thể đăng ký lại ngay nếu không còn chế tài khác đang hiệu
              lực, và thao tác này sẽ được ghi nhận vào nhật ký kiểm toán.
            </p>
          </div>
        }
        confirmLabel="Xác nhận gỡ"
        cancelLabel="Hủy"
        loading={liftMutation.isPending}
        onConfirm={() => {
          if (liftMutation.isPending) return;
          liftMutation.mutate({ id: trimmedId, reason: trimmedReason });
        }}
        onCancel={() => {
          if (!liftMutation.isPending) {
            setConfirmOpen(false);
          }
        }}
      />
    </div>
  );
};
