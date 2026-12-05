import React from 'react';
import { CheckCircle2, Clock, XCircle, Hourglass, Send } from 'lucide-react';
import { formatDateTime, getCountdown } from '../../lib/time';
import { useNow } from '../../lib/useNow';
import type { AppealDto, AppealStatus, AppealRole } from './types';

const ROLE_LABELS: Record<AppealRole, string> = {
  CVHT: 'Cố vấn học tập',
  EVENT_OWNER: 'Ban tổ chức',
};

const STATUS_LABELS: Record<AppealStatus, string> = {
  PENDING: 'Đang chờ xử lý',
  ACCEPTED: 'Được chấp nhận',
  REJECTED: 'Bị bác',
  EXPIRED: 'Hết hạn',
};

interface StepProps {
  icon: React.ReactNode;
  title: string;
  children?: React.ReactNode;
  testId?: string;
}

const Step: React.FC<StepProps> = ({ icon, title, children, testId }) => (
  <li className="relative pl-8 pb-4 last:pb-0" data-testid={testId}>
    <span className="absolute left-0 top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-white border border-slate-200">
      {icon}
    </span>
    <p className="text-sm font-medium text-slate-900">{title}</p>
    {children && <div className="mt-0.5 text-xs text-slate-600 space-y-0.5">{children}</div>}
  </li>
);

const Countdown: React.FC<{ deadline: string; label: string; testId: string }> = ({ deadline, label, testId }) => {
  const now = useNow(1000);
  const countdown = getCountdown(deadline, now);
  return (
    <p
      data-testid={testId}
      className={`inline-flex items-center gap-1 font-medium ${countdown.expired ? 'text-red-700' : 'text-amber-700'}`}
    >
      <Hourglass className="w-3.5 h-3.5" aria-hidden="true" />
      {label}: {countdown.expired ? 'Đã hết hạn' : `còn ${countdown.label}`} (hạn {formatDateTime(deadline)})
    </p>
  );
};

function decisionIcon(status: AppealStatus) {
  if (status === 'ACCEPTED') return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />;
  if (status === 'REJECTED') return <XCircle className="w-3.5 h-3.5 text-red-600" aria-hidden="true" />;
  if (status === 'EXPIRED') return <XCircle className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />;
  return <Clock className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />;
}

const RoundSteps: React.FC<{ appeal: AppealDto }> = ({ appeal }) => {
  const handler = ROLE_LABELS[appeal.assignedRole];
  return (
    <>
      <Step
        testId={`appeal-r${appeal.round}-submitted`}
        icon={<Send className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />}
        title={appeal.round === 1 ? 'Đã gửi khiếu nại vòng 1' : 'Đã gửi phúc khảo vòng 2'}
      >
        <p>Lúc {formatDateTime(appeal.createdAt)} · Người xử lý: {handler}</p>
        <p className="italic text-slate-500">"{appeal.reason}"</p>
      </Step>
      <Step
        testId={`appeal-r${appeal.round}-decision`}
        icon={decisionIcon(appeal.status)}
        title={`Kết quả vòng ${appeal.round}: ${STATUS_LABELS[appeal.status]}`}
      >
        {appeal.status === 'PENDING' ? (
          <p>{handler} đang xem xét đơn của bạn.</p>
        ) : (
          <>
            {appeal.decidedAt && (
              <p>
                Lúc {formatDateTime(appeal.decidedAt)}
                {appeal.decidedRole ? ` · bởi ${ROLE_LABELS[appeal.decidedRole]}` : ''}
              </p>
            )}
            {appeal.decisionNote && <p>Ghi chú: {appeal.decisionNote}</p>}
          </>
        )}
      </Step>
    </>
  );
};

interface AppealTimelineProps {
  /** Các đơn của SV cho MỘT sự kiện (Vòng 1 và nếu có Vòng 2), thứ tự bất kỳ. */
  appeals: AppealDto[];
}

/**
 * Timeline khiếu nại R1 → R2 (QE-156). Mọi hạn chót lấy từ server (deadlineAt, escalateDeadlineAt);
 * FE chỉ đếm ngược để hiển thị.
 */
export const AppealTimeline: React.FC<AppealTimelineProps> = ({ appeals }) => {
  const round1 = appeals.find((a) => a.round === 1);
  const round2 = appeals.find((a) => a.round === 2);
  if (!round1 && !round2) return null;

  return (
    <ol className="relative border-l border-slate-200 ml-3 pl-0" aria-label="Tiến trình khiếu nại">
      {round1 && <RoundSteps appeal={round1} />}
      {round1 && !round2 && round1.canEscalate && round1.escalateDeadlineAt && (
        <Step
          testId="appeal-escalate-window"
          icon={<Hourglass className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />}
          title="Có thể gửi phúc khảo vòng 2 lên Ban tổ chức"
        >
          <Countdown deadline={round1.escalateDeadlineAt} label="Hạn phúc khảo" testId="appeal-escalate-countdown" />
        </Step>
      )}
      {round2 && <RoundSteps appeal={round2} />}
    </ol>
  );
};
