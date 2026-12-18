import React from 'react';
import { CheckCircle2, Clock, PauseCircle, ShieldAlert } from 'lucide-react';
import type { RestrictionStatus } from './types';

interface RestrictionStatusBadgeProps {
  status: RestrictionStatus | string;
  className?: string;
}

const CONFIG: Record<
  string,
  { label: string; icon: React.ReactNode; bg: string; text: string; border: string }
> = {
  ACTIVE: {
    label: 'Đang bị hạn chế',
    icon: <ShieldAlert className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />,
    bg: 'bg-rose-100',
    text: 'text-rose-900',
    border: 'border-rose-300',
  },
  PAUSED: {
    label: 'Đang tạm dừng',
    icon: <PauseCircle className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />,
    bg: 'bg-amber-100',
    text: 'text-amber-900',
    border: 'border-amber-300',
  },
  LIFTED: {
    label: 'Đã gỡ chế tài',
    icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />,
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-200',
  },
  EXPIRED: {
    label: 'Đã hết hạn',
    icon: <Clock className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />,
    bg: 'bg-slate-100',
    text: 'text-slate-700',
    border: 'border-slate-300',
  },
};

export const RestrictionStatusBadge: React.FC<RestrictionStatusBadgeProps> = ({
  status,
  className = '',
}) => {
  const current = CONFIG[status] ?? {
    label: status,
    icon: <Clock className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />,
    bg: 'bg-slate-100',
    text: 'text-slate-700',
    border: 'border-slate-300',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${current.bg} ${current.text} ${current.border} ${className}`}
    >
      {current.icon}
      <span>{current.label}</span>
    </span>
  );
};
