import React, { useEffect, useRef, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  MessageSquareWarning,
  PauseCircle,
  ShieldAlert,
} from 'lucide-react';
import { formatDateTime, getCountdown } from '../../lib/time';
import { useNow } from '../../lib/useNow';
import { RestrictionStatusBadge } from './RestrictionStatusBadge';
import { useStudentRestrictionStatus } from './useStudentRestrictionStatus';

export interface StudentRestrictionBannerProps {
  enabled?: boolean;
  context?: 'events' | 'event-detail' | 'history';
  className?: string;
}

const RestrictionCountdown: React.FC<{ bannedUntil: string }> = ({ bannedUntil }) => {
  const nowMs = useNow(1000);
  const countdown = getCountdown(bannedUntil, nowMs);
  return (
    <span
      data-testid="restriction-countdown"
      className="inline-flex items-center gap-1.5 font-semibold text-rose-800"
    >
      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>
        {countdown.expired ? 'Đã hết hạn' : `Còn ${countdown.label}`}
      </span>
    </span>
  );
};

const SafeLink: React.FC<{
  to: string;
  className?: string;
  children: React.ReactNode;
}> = ({ to, className, children }) => {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return (
      <Link to={to} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a href={to} className={className}>
      {children}
    </a>
  );
};

const CopyRestrictionIdButton: React.FC<{ restrictionId: string; tone: 'rose' | 'amber' }> = ({
  restrictionId,
  tone,
}) => {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(restrictionId);
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const buttonTone =
    tone === 'rose'
      ? 'border-rose-300 bg-white text-rose-800 hover:bg-rose-100'
      : 'border-amber-300 bg-white text-amber-800 hover:bg-amber-100';

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-medium transition-colors cursor-pointer ${buttonTone}`}
    >
      {copied ? (
        <>
          <Check className="w-3 h-3" aria-hidden="true" />
          <span>Đã sao chép</span>
        </>
      ) : (
        <>
          <Copy className="w-3 h-3" aria-hidden="true" />
          <span>Sao chép mã</span>
        </>
      )}
    </button>
  );
};

export const StudentRestrictionBanner: React.FC<StudentRestrictionBannerProps> = ({
  enabled = true,
  context = 'events',
  className = '',
}) => {
  const state = useStudentRestrictionStatus(enabled);

  if (state.kind === 'NONE') {
    return null;
  }

  const { restriction } = state;

  if (state.kind === 'PAUSED') {
    return (
      <section
        role="status"
        data-testid="student-restriction-paused-banner"
        aria-label="Chế tài hạn chế đăng ký đang tạm dừng"
        className={`rounded-2xl border border-amber-200 bg-amber-50/90 p-4 sm:p-5 text-amber-900 shadow-2xs ${className}`}
      >
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <PauseCircle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <RestrictionStatusBadge status="PAUSED" />
              <h2 className="text-sm sm:text-base font-bold text-amber-950">
                Chế tài hạn chế đăng ký 07 ngày đang tạm dừng để xem xét khiếu nại
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-amber-900 leading-relaxed">
              Chế tài no-show
              {restriction.sourceEventTitle
                ? ` từ sự kiện "${restriction.sourceEventTitle}"`
                : ''}{' '}
              đã được tạm dừng trong thời gian chờ kết quả khiếu nại. Trong lúc này bạn vẫn có thể
              đăng ký sự kiện mới; nếu đơn khiếu nại bị bác, thời gian tạm dừng sẽ được cộng bù
              vào thời hạn hạn chế.
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-amber-800">
              {restriction.sourceEventId && (
                <SafeLink
                  to={`/events/${restriction.sourceEventId}`}
                  className="inline-flex items-center gap-1 font-semibold text-amber-900 underline hover:text-amber-700"
                >
                  <span>{restriction.sourceEventTitle || 'Xem sự kiện nguồn'}</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </SafeLink>
              )}
              {restriction.restrictionId && (
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span>Mã chế tài:</span>
                  <code className="font-mono text-xs bg-white/80 px-2 py-0.5 rounded border border-amber-200 break-all">
                    {restriction.restrictionId}
                  </code>
                  <CopyRestrictionIdButton restrictionId={restriction.restrictionId} tone="amber" />
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      role="alert"
      data-testid="student-restriction-banner"
      aria-label="Cảnh báo hạn chế đăng ký do vắng mặt"
      className={`rounded-2xl border border-rose-200 bg-rose-50/90 p-4 sm:p-5 text-rose-900 shadow-2xs ${className}`}
    >
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
          <ShieldAlert className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <RestrictionStatusBadge status="ACTIVE" />
            <h2 className="text-sm sm:text-base font-bold text-rose-950">
              Bạn đang bị hạn chế đăng ký sự kiện trong 07 ngày do vắng mặt (no-show)
            </h2>
          </div>

          <p className="text-xs sm:text-sm text-rose-900 leading-relaxed">
            Hệ thống tạm khóa quyền đăng ký sự kiện mới đối với tài khoản của bạn do không ghi nhận
            điểm danh hợp lệ sau khi kết thúc cửa sổ xác nhận.
          </p>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs sm:text-sm text-rose-900">
            {restriction.bannedUntil && (
              <span>
                Hạn chế có hiệu lực đến:{' '}
                <strong className="font-semibold">
                  {formatDateTime(restriction.bannedUntil)} (GMT+7)
                </strong>
              </span>
            )}
            {restriction.bannedUntil && (
              <RestrictionCountdown bannedUntil={restriction.bannedUntil} />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-rose-800">
            {restriction.sourceEventId && (
              <span>
                Sự kiện nguồn:{' '}
                <SafeLink
                  to={`/events/${restriction.sourceEventId}`}
                  className="inline-flex items-center gap-1 font-semibold text-rose-900 underline hover:text-rose-700"
                >
                  <span>{restriction.sourceEventTitle || 'Xem sự kiện nguồn'}</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </SafeLink>
              </span>
            )}
            {restriction.restrictionId && (
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span>Mã chế tài:</span>
                <code className="font-mono text-xs bg-white/80 px-2 py-0.5 rounded border border-rose-200 break-all">
                  {restriction.restrictionId}
                </code>
                <CopyRestrictionIdButton restrictionId={restriction.restrictionId} tone="rose" />
              </div>
            )}
          </div>

          {restriction.restrictionId && (
            <p className="text-xs text-rose-700">
              Cung cấp mã chế tài này nếu cần Ban tổ chức sự kiện nguồn hỗ trợ gỡ chế tài thủ công.
            </p>
          )}

          <div className="pt-1 flex flex-wrap items-center gap-3">
            {context !== 'history' ? (
              <SafeLink
                to="/history"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-700 text-white hover:bg-rose-800 text-xs font-semibold transition-colors"
              >
                <MessageSquareWarning className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Gửi khiếu nại / Xin miễn phạt</span>
              </SafeLink>
            ) : (
              <p className="text-xs font-medium text-rose-800">
                Tìm sự kiện có trạng thái &quot;Vắng mặt (no-show)&quot; bên dưới và bấm
                &quot;Gửi khiếu nại&quot; để yêu cầu miễn phạt hoặc chứng minh đã tham gia.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
