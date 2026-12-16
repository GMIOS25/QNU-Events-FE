import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X, CheckCircle2 } from 'lucide-react';
import { Button } from '../../components/Button';
import { fetchMyAppeals, submitAppeal, escalateAppeal } from '../../api/appeals';
import type { HistoryItem } from '../events/types';
import { AppealTimeline } from './AppealTimeline';
import {
  CATEGORY_HINTS,
  CATEGORY_LABELS,
  appealErrorMessage,
  eligibleAppealCategories,
} from './appealRules';
import { APPEAL_REASON_MAX, APPEAL_REASON_MIN, type AppealCategory } from './types';

interface AppealModalProps {
  item: HistoryItem;
  onClose: () => void;
}

function validateReason(reason: string): string | null {
  const length = reason.trim().length;
  if (length < APPEAL_REASON_MIN) return `Lý do cần tối thiểu ${APPEAL_REASON_MIN} ký tự.`;
  if (length > APPEAL_REASON_MAX) return `Lý do tối đa ${APPEAL_REASON_MAX} ký tự.`;
  return null;
}

const ReasonField: React.FC<{
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
}> = ({ id, label, value, onChange, error }) => (
  <div className="flex flex-col gap-1">
    <label htmlFor={id} className="text-sm font-medium text-slate-700">
      {label} <span className="text-red-500" aria-hidden="true">*</span>
    </label>
    <textarea
      id={id}
      rows={4}
      value={value}
      maxLength={APPEAL_REASON_MAX}
      onChange={(e) => onChange(e.target.value)}
      aria-invalid={Boolean(error)}
      aria-describedby={`${id}-counter`}
      className={`w-full px-3.5 py-2 rounded-lg border text-sm outline-none focus:ring-2 ${
        error ? 'border-red-400 focus:ring-red-200' : 'border-slate-300 focus:border-blue-500 focus:ring-blue-200'
      }`}
    />
    <div className="flex justify-between text-xs">
      <span className="text-red-600">{error}</span>
      <span id={`${id}-counter`} className="text-slate-500">
        {value.trim().length}/{APPEAL_REASON_MAX} (tối thiểu {APPEAL_REASON_MIN})
      </span>
    </div>
  </div>
);

/**
 * Modal khiếu nại (QE-156): gửi Vòng 1 khi chưa có đơn; khi đã có đơn thì hiện timeline và cho
 * phúc khảo Vòng 2 nếu server trả canEscalate = true.
 */
export const AppealModal: React.FC<AppealModalProps> = ({ item, onClose }) => {
  const queryClient = useQueryClient();
  const categories = useMemo(() => eligibleAppealCategories(item), [item]);

  const [category, setCategory] = useState<AppealCategory | ''>(categories[0] ?? '');
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const appealsQuery = useQuery({
    queryKey: ['appeals', item.eventId],
    queryFn: () => fetchMyAppeals({ eventId: item.eventId, size: 10 }),
  });
  const appeals = appealsQuery.data?.content ?? [];
  const round1 = appeals.find((a) => a.round === 1);
  const round2 = appeals.find((a) => a.round === 2);
  const canEscalate = Boolean(round1?.canEscalate && !round2);
  const showNewAppealForm = !appealsQuery.isLoading && !appealsQuery.isError && !round1;

  const onSuccess = (message: string) => {
    setReason('');
    setSubmitError(null);
    setSuccessMessage(message);
    queryClient.invalidateQueries({ queryKey: ['appeals', item.eventId] });
    queryClient.invalidateQueries({ queryKey: ['my-appeals', 'restrictions'] });
    queryClient.invalidateQueries({ queryKey: ['history'] });
  };

  const onError = (err: unknown) => {
    setSubmitError(appealErrorMessage(err));
    // Đơn đã tồn tại (vd. gửi từ thiết bị khác): tải lại để hiện timeline
    queryClient.invalidateQueries({ queryKey: ['appeals', item.eventId] });
  };

  const submitMutation = useMutation({
    mutationFn: () =>
      submitAppeal(item.eventId, {
        category: category as AppealCategory,
        reason: reason.trim(),
        ...(category === 'EVIDENCE_REJECTED' ? { attendanceId: item.attendanceId } : {}),
      }),
    onSuccess: () => onSuccess('Đã gửi khiếu nại vòng 1.'),
    onError,
  });

  const escalateMutation = useMutation({
    mutationFn: () => escalateAppeal(round1!.id, { reason: reason.trim() }),
    onSuccess: () => onSuccess('Đã gửi phúc khảo vòng 2 lên Ban tổ chức.'),
    onError,
  });

  const handleSubmit = (e: React.FormEvent, kind: 'round1' | 'round2') => {
    e.preventDefault();
    const error = validateReason(reason);
    setReasonError(error);
    setSuccessMessage(null);
    if (error) return;
    if (kind === 'round1') {
      if (!category) return;
      submitMutation.mutate();
    } else {
      escalateMutation.mutate();
    }
  };

  const isPending = submitMutation.isPending || escalateMutation.isPending;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="appeal-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl p-6 shadow-xl border border-slate-200">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h3 id="appeal-modal-title" className="text-lg font-semibold text-slate-900">
              Khiếu nại kết quả điểm danh
            </h3>
            <p className="text-sm text-slate-500">{item.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {appealsQuery.isLoading && <p className="text-sm text-slate-500">Đang tải thông tin khiếu nại...</p>}
        {appealsQuery.isError && (
          <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mb-3">
            Không tải được thông tin khiếu nại.{' '}
            <button type="button" className="underline cursor-pointer" onClick={() => appealsQuery.refetch()}>
              Thử lại
            </button>
          </div>
        )}

        {appeals.length > 0 && (
          <div className="mb-4">
            <AppealTimeline appeals={appeals} />
          </div>
        )}

        {successMessage && (
          <p role="status" className="flex items-center gap-1.5 text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3 mb-3">
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            {successMessage}
          </p>
        )}
        {submitError && (
          <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mb-3">
            {submitError}
          </p>
        )}

        {showNewAppealForm &&
          (categories.length === 0 ? (
            <p className="text-sm text-slate-600">Sự kiện này hiện không có loại khiếu nại phù hợp.</p>
          ) : (
            <form onSubmit={(e) => handleSubmit(e, 'round1')} className="space-y-4" noValidate>
              <div className="flex flex-col gap-1">
                <label htmlFor="appeal-category" className="text-sm font-medium text-slate-700">
                  Loại khiếu nại <span className="text-red-500" aria-hidden="true">*</span>
                </label>
                <select
                  id="appeal-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as AppealCategory)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
                {category && <p className="text-xs text-slate-500">{CATEGORY_HINTS[category]}</p>}
              </div>
              <ReasonField
                id="appeal-reason"
                label="Lý do khiếu nại"
                value={reason}
                onChange={setReason}
                error={reasonError}
              />
              <div className="flex justify-end gap-3">
                <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
                  Hủy
                </Button>
                <Button type="submit" loading={submitMutation.isPending}>
                  Gửi khiếu nại
                </Button>
              </div>
            </form>
          ))}

        {canEscalate && (
          <form onSubmit={(e) => handleSubmit(e, 'round2')} className="space-y-4 border-t border-slate-100 pt-4" noValidate>
            <ReasonField
              id="appeal-escalate-reason"
              label="Lý do phúc khảo vòng 2"
              value={reason}
              onChange={setReason}
              error={reasonError}
            />
            <div className="flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
                Đóng
              </Button>
              <Button type="submit" loading={escalateMutation.isPending}>
                Gửi phúc khảo
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
