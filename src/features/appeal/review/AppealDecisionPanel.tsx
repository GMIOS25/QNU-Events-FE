import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { X, CheckCircle2, XCircle } from 'lucide-react';
import { Button } from '../../../components/Button';
import { ApiErrorException } from '../../../api/client';
import { decideAppeal, type AppealReviewerRole } from '../../../api/appeals';
import { formatDateTime, formatElapsed } from '../../../lib/time';
import { useNow } from '../../../lib/useNow';
import { CATEGORY_LABELS } from '../appealRules';
import { DECISION_NOTE_MAX, type AppealDecision, type AppealDto, type AppealRole } from '../types';
import { SecureEvidenceImage } from '../../evidence/SecureEvidenceImage';

const ROLE_LABELS: Record<AppealRole, string> = { CVHT: 'Cố vấn học tập', EVENT_OWNER: 'Ban tổ chức' };
const STATUS_LABELS = { PENDING: 'Đang chờ xử lý', ACCEPTED: 'Đã chấp nhận', REJECTED: 'Đã bác', EXPIRED: 'Hết hạn' };

/** Hệ quả khi chấp nhận — để người xử lý biết trước (A-REV-02, A-REV-13..17). */
export function acceptEffectText(appeal: AppealDto): string {
  return appeal.category === 'NO_SHOW_WAIVER'
    ? 'Chấp nhận sẽ gỡ chế tài cấm đăng ký 7 ngày; KHÔNG ghi nhận điểm danh.'
    : 'Chấp nhận sẽ ghi nhận sinh viên đã điểm danh và gỡ chế tài no-show của sự kiện này.';
}

/** Lỗi khiến đơn không còn xử lý được ở phiên này: phải khóa cụm nút quyết định. */
export function isFinalDecisionError(err: unknown): boolean {
  return (
    err instanceof ApiErrorException &&
    ['VERSION_CONFLICT', 'FORBIDDEN', 'NOT_FOUND'].includes(err.apiError.code)
  );
}

export function decisionErrorMessage(err: unknown): string {
  if (!(err instanceof ApiErrorException)) return 'Không thể kết nối máy chủ. Vui lòng thử lại.';
  const { code, message, details } = err.apiError;
  if (code === 'VERSION_CONFLICT') return 'Đơn này đã được xử lý trước đó. Danh sách đã được tải lại.';
  if (code === 'FORBIDDEN' || code === 'NOT_FOUND') return 'Bạn không còn quyền xử lý đơn này hoặc đơn không tồn tại.';
  if (code === 'VALIDATION_FAILED') {
    const fields = details?.fields as Record<string, string> | undefined;
    return (fields && Object.values(fields)[0]) || message || 'Dữ liệu không hợp lệ.';
  }
  return message || 'Không thể lưu quyết định. Vui lòng thử lại.';
}

interface AppealDecisionPanelProps {
  role: AppealReviewerRole;
  appeal: AppealDto;
  onClose: () => void;
}

export const AppealDecisionPanel: React.FC<AppealDecisionPanelProps> = ({ role, appeal, onClose }) => {
  const queryClient = useQueryClient();
  const now = useNow(60000);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [decided, setDecided] = useState<AppealDto | null>(null);
  // Đơn đã được người khác xử lý / mất quyền: khóa nút, chờ dữ liệu mới từ hàng chờ (review FE #34)
  const [locked, setLocked] = useState(false);
  const current = decided ?? appeal;
  const canDecide = current.status === 'PENDING' && !locked;
  const studentName = current.student?.fullName ?? 'Sinh viên';

  const mutation = useMutation({
    mutationFn: (decision: AppealDecision) =>
      decideAppeal(role, appeal.id, { decision, ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: (result) => {
      setDecided(result);
      setSubmitError(null);
      queryClient.invalidateQueries({ queryKey: ['review-appeals', role] });
    },
    onError: (err) => {
      setSubmitError(decisionErrorMessage(err));
      if (isFinalDecisionError(err)) setLocked(true);
      queryClient.invalidateQueries({ queryKey: ['review-appeals', role] });
    },
  });

  const submit = (decision: AppealDecision) => {
    const length = note.trim().length;
    if (decision === 'REJECTED' && length === 0) {
      setNoteError('Cần nhập lý do khi bác đơn.');
      return;
    }
    if (length > DECISION_NOTE_MAX) {
      setNoteError(`Lý do tối đa ${DECISION_NOTE_MAX} ký tự.`);
      return;
    }
    setNoteError(null);
    mutation.mutate(decision);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="appeal-review-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl p-6 shadow-xl border border-slate-200 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="appeal-review-title" className="text-lg font-semibold text-slate-900">
              {current.round === 2 ? 'Phúc khảo vòng 2' : 'Khiếu nại vòng 1'} · {CATEGORY_LABELS[current.category]}
            </h3>
            <p className="text-sm text-slate-600">
              {studentName}
              {current.student?.studentCode ? ` (${current.student.studentCode})` : ''} ·{' '}
              {role === 'EVENT_OWNER' ? (
                <Link to={`/events/${current.eventId}`} className="text-blue-600 hover:underline">
                  {current.eventTitle}
                </Link>
              ) : (
                <span className="font-medium text-slate-800">{current.eventTitle}</span>
              )}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
          <dt className="text-slate-500">Gửi lúc</dt>
          <dd>{formatDateTime(current.createdAt)}</dd>
          <dt className="text-slate-500">Đã chờ</dt>
          <dd data-testid="appeal-waiting">{current.status === 'PENDING' ? formatElapsed(current.createdAt, now) : '—'}</dd>
          <dt className="text-slate-500">Trạng thái</dt>
          <dd data-testid="appeal-review-status">{STATUS_LABELS[current.status]}</dd>
        </dl>

        <section>
          <h4 className="text-sm font-semibold text-slate-800 mb-1">Lý do của sinh viên</h4>
          <p className="text-sm text-slate-700 whitespace-pre-line bg-slate-50 border border-slate-200 rounded-lg p-3">
            {current.reason}
          </p>
        </section>

        {current.round === 2 && (current.parentReason || current.parentDecisionNote) && (
          // Vòng 2 chỉ tồn tại khi Cố vấn học tập đã bác Vòng 1 (sprint2-contract §6)
          <section data-testid="appeal-parent-summary" className="rounded-lg border border-slate-200 p-3 text-sm space-y-1">
            <h4 className="font-semibold text-slate-800">Vòng 1 · {ROLE_LABELS.CVHT} đã bác</h4>
            {current.parentReason && <p className="text-slate-700">Lý do vòng 1: {current.parentReason}</p>}
            {current.parentDecisionNote && (
              <p className="text-slate-700">Kết luận của {ROLE_LABELS.CVHT}: {current.parentDecisionNote}</p>
            )}
            {current.parentDecidedAt && (
              <p className="text-xs text-slate-500">Quyết định lúc {formatDateTime(current.parentDecidedAt)}</p>
            )}
          </section>
        )}

        {current.evidenceId && (
          <section>
            <h4 className="text-sm font-semibold text-slate-800 mb-1">Minh chứng</h4>
            <SecureEvidenceImage evidenceId={current.evidenceId} alt={`Ảnh minh chứng của ${studentName}`} />
          </section>
        )}

        {submitError && (
          <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
            {submitError}
          </p>
        )}

        {canDecide ? (
          <section className="space-y-3 border-t border-slate-100 pt-4">
            <p className="text-xs text-slate-600">{acceptEffectText(current)}</p>
            <div className="flex flex-col gap-1">
              <label htmlFor="decision-note" className="text-sm font-medium text-slate-700">
                Lý do / ghi chú quyết định <span className="text-slate-500 font-normal">(bắt buộc khi bác)</span>
              </label>
              <textarea
                id="decision-note"
                rows={3}
                value={note}
                maxLength={DECISION_NOTE_MAX}
                onChange={(e) => setNote(e.target.value)}
                aria-invalid={Boolean(noteError)}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm outline-none focus:ring-2 focus:ring-blue-200"
              />
              <div className="flex justify-between text-xs">
                <span className="text-red-600">{noteError}</span>
                <span className="text-slate-500">
                  {note.trim().length}/{DECISION_NOTE_MAX}
                </span>
              </div>
            </div>
            <div className="flex justify-end gap-3">
              <Button
                type="button"
                variant="danger"
                loading={mutation.isPending && mutation.variables === 'REJECTED'}
                disabled={mutation.isPending}
                icon={<XCircle className="w-4 h-4" />}
                onClick={() => submit('REJECTED')}
              >
                Bác đơn
              </Button>
              <Button
                type="button"
                loading={mutation.isPending && mutation.variables === 'ACCEPTED'}
                disabled={mutation.isPending}
                icon={<CheckCircle2 className="w-4 h-4" />}
                onClick={() => submit('ACCEPTED')}
              >
                Chấp nhận
              </Button>
            </div>
          </section>
        ) : current.status === 'PENDING' ? (
          // locked nhưng chưa nhận được bản mới (vd. đơn đã rời hàng chờ đang lọc "Chờ xử lý")
          <p data-testid="appeal-review-locked" className="border-t border-slate-100 pt-4 text-sm text-slate-600">
            Không thể ra quyết định cho đơn này nữa. Đóng cửa sổ để xem danh sách đã cập nhật.
          </p>
        ) : (
          <section data-testid="appeal-review-result" className="border-t border-slate-100 pt-4 text-sm space-y-1">
            <p className="font-semibold text-slate-800">
              Kết quả: {STATUS_LABELS[current.status]}
              {current.decidedRole ? ` · bởi ${ROLE_LABELS[current.decidedRole]}` : ''}
            </p>
            {current.decidedAt && <p className="text-slate-600">Lúc {formatDateTime(current.decidedAt)}</p>}
            {current.decisionNote && <p className="text-slate-700">Ghi chú: {current.decisionNote}</p>}
          </section>
        )}
      </div>
    </div>
  );
};
