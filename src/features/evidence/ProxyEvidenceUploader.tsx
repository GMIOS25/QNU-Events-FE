import React, { useEffect, useId, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Upload, Image as ImageIcon, X, ShieldCheck, RefreshCw, Users, Hourglass, AlertCircle } from 'lucide-react';
import { ApiErrorException } from '../../api/client';
import { submitProxyEvidence } from '../../api/events';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { createIdempotencyKey } from '../../lib/idempotency';
import type { ProxyEvidenceCheckInResponse } from '../events/types';
import { validateEvidenceFileClient } from './ImageUploader';

export const PROXY_EVIDENCE_MUTATION_KEY = 'proxy-evidence';

export interface PendingProxySubmission {
  studentCode: string;
  file: File;
  idempotencyKey: string;
}

export interface ProxyEvidenceUploaderProps {
  eventId: string;
  disabled?: boolean;
  /** Tách quyền tạo yêu cầu mới khỏi quyền gửi lại yêu cầu đã gửi (pendingSubmission) */
  canCreateNew?: boolean;
  pendingSubmission?: PendingProxySubmission | null;
  onPendingSubmissionChange?: (next: PendingProxySubmission | null) => void;
  onSubmitted?: (response: ProxyEvidenceCheckInResponse, studentCode: string) => void;
  onResetSubmitted?: () => void;
}

export const ProxyEvidenceUploader: React.FC<ProxyEvidenceUploaderProps> = ({
  eventId,
  disabled = false,
  canCreateNew,
  pendingSubmission,
  onPendingSubmissionChange,
  onSubmitted,
  onResetSubmitted,
}) => {
  const codeInputId = useId();
  const codeErrorId = `${codeInputId}-error`;
  const fileInputId = useId();
  const fileErrorId = `${fileInputId}-error`;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isControlledPending = onPendingSubmissionChange !== undefined;
  const [internalPendingSubmission, setInternalPendingSubmission] = useState<PendingProxySubmission | null>(null);
  const activePendingSubmission = isControlledPending ? (pendingSubmission ?? null) : internalPendingSubmission;

  const updatePendingSubmission = (next: PendingProxySubmission | null) => {
    if (isControlledPending) {
      onPendingSubmissionChange(next);
    } else {
      setInternalPendingSubmission(next);
    }
  };

  const [studentCode, setStudentCode] = useState(() => activePendingSubmission?.studentCode ?? '');
  const [selectedFile, setSelectedFile] = useState<File | null>(() => activePendingSubmission?.file ?? null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(() => {
    const initialFile = activePendingSubmission?.file ?? null;
    if (initialFile && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      return URL.createObjectURL(initialFile);
    }
    return null;
  });
  const selectionSeqRef = useRef(0);
  const isMountedRef = useRef(true);
  const [isValidatingFile, setIsValidatingFile] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedSummary, setSubmittedSummary] = useState<{
    studentCode: string;
    evidenceId: string;
  } | null>(null);

  const allowNewSubmission = !disabled && (canCreateNew ?? true);

  const replacePreviewUrl = (nextFile: File | null) => {
    if (nextFile && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      setPreviewUrl(URL.createObjectURL(nextFile));
    } else {
      setPreviewUrl(null);
    }
  };

  useEffect(() => {
    return () => {
      if (previewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      selectionSeqRef.current += 1;
    };
  }, []);

  const uploadMutation = useMutation({
    mutationKey: [PROXY_EVIDENCE_MUTATION_KEY, eventId],
    mutationFn: ({ studentCode: code, file, idempotencyKey }: PendingProxySubmission) =>
      submitProxyEvidence(eventId, code, file, idempotencyKey),
    onSuccess: (data, variables) => {
      setCodeError(null);
      setFileError(null);
      setSubmitError(null);
      updatePendingSubmission(null);
      setSelectedFile(null);
      replacePreviewUrl(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setSubmittedSummary({
        studentCode: variables.studentCode,
        evidenceId: data.evidenceId,
      });
      onSubmitted?.(data, variables.studentCode);
    },
    onError: (err: unknown, submission) => {
      const status = err instanceof ApiErrorException ? err.status : undefined;
      if (status !== undefined && status >= 400 && status < 500) {
        updatePendingSubmission(null);
        const code = err instanceof ApiErrorException ? err.apiError.code : undefined;
        const reason = err instanceof ApiErrorException ? err.apiError.details?.reason : undefined;
        let msg =
          err instanceof ApiErrorException && err.apiError.message
            ? err.apiError.message
            : 'Nộp minh chứng hộ không thành công.';

        if (code === 'VALIDATION_FAILED' && reason === 'SELF_PROXY_NOT_ALLOWED') {
          msg = 'Không thể tự điểm danh hộ cho chính mình. Vui lòng dùng mục nộp ảnh minh chứng cá nhân.';
        } else if (code === 'VALIDATION_FAILED' && reason === 'IDEMPOTENCY_PAYLOAD_MISMATCH') {
          msg = 'Yêu cầu trước sử dụng thông tin sinh viên hoặc tệp ảnh khác. Vui lòng bấm gửi lại yêu cầu mới.';
        } else if (code === 'NOT_FOUND') {
          msg = 'Không tìm thấy sinh viên đã đăng ký chính thức cho sự kiện này. Vui lòng kiểm tra lại MSSV.';
        } else if (code === 'NOT_REGISTERED') {
          msg =
            reason === 'SUBMITTER_NOT_REGISTERED'
              ? 'Bạn chưa có suất đăng ký chính thức cho sự kiện này nên không thể điểm danh hộ.'
              : 'Sinh viên được điểm danh hộ chưa có suất đăng ký chính thức cho sự kiện này.';
        } else if (code === 'ALREADY_CHECKED_IN') {
          msg = 'Sinh viên này đã được ghi nhận điểm danh hợp lệ cho sự kiện rồi.';
        } else if (code === 'VERSION_CONFLICT') {
          msg = 'Sinh viên này đã có một hồ sơ minh chứng đang chờ Ban cán sự duyệt.';
        } else if (code === 'ATTENDANCE_NOT_OPEN') {
          msg = 'Chưa đến giờ mở điểm danh hoặc đã quá thời hạn nộp minh chứng hộ.';
        } else if (code === 'INVALID_EVIDENCE_FILE') {
          msg = 'Ảnh không hợp lệ (chỉ chấp nhận JPEG/PNG đọc được và dưới 5 MB).';
        }
        setSubmitError(msg);
        return;
      }

      updatePendingSubmission(submission);
      const networkPrefix =
        status === undefined
          ? 'Mất kết nối mạng khi gửi ảnh minh chứng hộ.'
          : 'Máy chủ chưa xác nhận yêu cầu điểm danh hộ.';
      setSubmitError(`${networkPrefix} Bấm “Gửi lại yêu cầu trước” để thử lại an toàn mà không tạo trùng hồ sơ.`);
    },
  });

  const handleStudentCodeChange = (value: string) => {
    setStudentCode(value);
    setCodeError(null);
    setSubmitError(null);
    updatePendingSubmission(null);
    setSubmittedSummary(null);
  };

  const handleFileSelected = async (file: File | null) => {
    const seq = ++selectionSeqRef.current;
    setSubmitError(null);
    updatePendingSubmission(null);
    setSubmittedSummary(null);
    setFileError(null);
    setSelectedFile(null);
    replacePreviewUrl(null);

    if (!file) {
      setIsValidatingFile(false);
      return;
    }

    setIsValidatingFile(true);
    const validationError = await validateEvidenceFileClient(file);
    if (!isMountedRef.current || seq !== selectionSeqRef.current) {
      return;
    }

    setIsValidatingFile(false);
    if (validationError) {
      setFileError(validationError);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      return;
    }

    setSelectedFile(file);
    replacePreviewUrl(file);
  };

  const handleClearFile = () => {
    selectionSeqRef.current += 1;
    setIsValidatingFile(false);
    setSelectedFile(null);
    replacePreviewUrl(null);
    setFileError(null);
    setSubmitError(null);
    updatePendingSubmission(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleResetForAnotherFriend = () => {
    selectionSeqRef.current += 1;
    setIsValidatingFile(false);
    setStudentCode('');
    setSelectedFile(null);
    replacePreviewUrl(null);
    setCodeError(null);
    setFileError(null);
    setSubmitError(null);
    updatePendingSubmission(null);
    setSubmittedSummary(null);
    onResetSubmitted?.();
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRetryPrevious = () => {
    // Cho phép gửi lại yêu cầu cũ ngay cả khi vừa hết hạn nộp mới (server tra cache Idempotency-Key trước)
    if (disabled || isValidatingFile || uploadMutation.isPending || !activePendingSubmission) return;
    setSubmitError(null);
    uploadMutation.mutate(activePendingSubmission);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!allowNewSubmission || isValidatingFile || uploadMutation.isPending || activePendingSubmission) return;

    const trimmedCode = studentCode.trim();
    if (!trimmedCode) {
      setCodeError('Vui lòng nhập MSSV của sinh viên được điểm danh hộ.');
      return;
    }
    if (!selectedFile) {
      setFileError('Vui lòng chọn ảnh chụp chung rõ mặt cả hai người.');
      return;
    }

    setCodeError(null);
    setFileError(null);
    setSubmitError(null);
    const submission = {
      studentCode: trimmedCode,
      file: selectedFile,
      idempotencyKey: createIdempotencyKey(),
    };
    updatePendingSubmission(submission);
    uploadMutation.mutate(submission);
  };

  if (submittedSummary) {
    return (
      <div
        data-testid="proxy-submitted-card"
        className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-4 space-y-3"
      >
        <div className="flex items-start gap-3">
          <Hourglass className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-xs sm:text-sm space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="font-semibold text-amber-900">
                Đã nộp minh chứng hộ cho MSSV {submittedSummary.studentCode}
              </h4>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                <Users className="w-3 h-3" aria-hidden="true" />
                Điểm danh thay
              </span>
            </div>
            <p className="text-amber-800">
              Hồ sơ được ghi nhận với trạng thái ban đầu <strong>Chờ duyệt (PENDING)</strong>. Sinh viên được điểm danh hộ có thể xem kết quả hiện tại trong mục điểm danh của mình.
            </p>
          </div>
        </div>
        {allowNewSubmission && (
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleResetForAnotherFriend}
            >
              Nộp hộ cho bạn khác
            </Button>
          </div>
        )}
      </div>
    );
  }

  const displayedFile = selectedFile ?? activePendingSubmission?.file ?? null;

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 bg-white border border-indigo-200 rounded-lg p-4"
      data-testid="proxy-evidence-uploader"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
          <Users className="w-3.5 h-3.5" aria-hidden="true" />
          Điểm danh thay (Proxy)
        </span>
        <span className="text-[11px] text-slate-500">Luôn ở trạng thái Chờ duyệt (PENDING)</span>
      </div>

      <div className="bg-indigo-50/70 border border-indigo-200 rounded-lg p-3 text-xs text-indigo-950 space-y-1.5">
        <p className="leading-relaxed">
          <strong>Yêu cầu ảnh điểm danh thay:</strong> Ảnh chụp phải thể hiện rõ khuôn mặt của{' '}
          <strong>cả hai người</strong> (bạn và sinh viên được điểm danh hộ) tại sự kiện.
        </p>
        <p className="leading-relaxed text-indigo-900/90 flex items-start gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>Quyền riêng tư:</strong> Chỉ Ban cán sự lớp, Cố vấn học tập và Ban tổ chức có quyền xem; hệ thống lưu trữ tối đa{' '}
            <strong>150 ngày</strong> sau khi sự kiện kết thúc.
          </span>
        </p>
      </div>

      {activePendingSubmission && !allowNewSubmission && (
        <div
          data-testid="proxy-retry-after-close-notice"
          className="flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-3 text-xs"
        >
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Đã hết hạn nộp minh chứng mới. Bạn vẫn có thể bấm <strong>“Gửi lại yêu cầu trước”</strong> cho MSSV{' '}
            <strong>{activePendingSubmission.studentCode}</strong> để kiểm tra kết quả yêu cầu đã gửi mà không tạo trùng hồ sơ.
          </span>
        </div>
      )}

      {activePendingSubmission && allowNewSubmission && !uploadMutation.isPending && !submitError && (
        <div
          data-testid="proxy-pending-retry-notice"
          className="flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-3 text-xs"
        >
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Yêu cầu nộp minh chứng hộ cho MSSV <strong>{activePendingSubmission.studentCode}</strong> trước đó chưa nhận được phản hồi. Bấm{' '}
            <strong>“Gửi lại yêu cầu trước”</strong> để thử lại an toàn mà không tạo trùng hồ sơ.
          </span>
        </div>
      )}

      {submitError && (
        <ErrorBanner message={submitError} onDismiss={() => setSubmitError(null)} />
      )}

      <div>
        <label htmlFor={codeInputId} className="block text-xs font-medium text-slate-700 mb-1.5">
          Mã số sinh viên (MSSV) của bạn được điểm danh hộ
        </label>
        <input
          id={codeInputId}
          type="text"
          value={studentCode}
          onChange={(e) => handleStudentCodeChange(e.target.value)}
          disabled={!allowNewSubmission || uploadMutation.isPending}
          aria-invalid={Boolean(codeError)}
          aria-describedby={codeError ? codeErrorId : undefined}
          placeholder="Ví dụ: 4901040002"
          data-testid="proxy-student-code-input"
          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 disabled:bg-slate-100 disabled:text-slate-400"
        />
        {codeError && (
          <p
            id={codeErrorId}
            role="alert"
            data-testid="proxy-code-error"
            className="mt-1 text-xs font-medium text-rose-600"
          >
            {codeError}
          </p>
        )}
      </div>

      <div>
        <label htmlFor={fileInputId} className="block text-xs font-medium text-slate-700 mb-1.5">
          Chọn hoặc chụp ảnh chụp chung hai người (JPEG/PNG, nhỏ hơn 5 MB)
        </label>
        <input
          id={fileInputId}
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png"
          disabled={!allowNewSubmission || uploadMutation.isPending}
          aria-invalid={Boolean(fileError)}
          aria-describedby={fileError ? fileErrorId : undefined}
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            void handleFileSelected(file);
          }}
          data-testid="proxy-file-input"
          className="block w-full text-xs text-slate-700 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-300 file:text-xs file:font-medium file:bg-white file:text-slate-700 hover:file:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 rounded-lg border border-slate-200 bg-white p-1.5 disabled:opacity-50"
        />
        {fileError && (
          <p
            id={fileErrorId}
            role="alert"
            data-testid="proxy-file-error"
            className="mt-1.5 text-xs font-medium text-rose-600"
          >
            {fileError}
          </p>
        )}
      </div>

      {displayedFile && (
        <div
          className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-3"
          data-testid="proxy-preview-card"
        >
          <div className="flex items-center gap-3 min-w-0">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Xem trước ảnh minh chứng hộ"
                className="w-14 h-14 object-cover rounded-lg border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                <ImageIcon className="w-5 h-5" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-900 truncate">{displayedFile.name}</p>
              <p className="text-[11px] text-slate-500">{(displayedFile.size / 1024).toFixed(1)} KB</p>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleClearFile}
            disabled={!allowNewSubmission || uploadMutation.isPending}
            aria-label="Xóa ảnh minh chứng hộ đã chọn"
            icon={<X className="w-4 h-4" />}
          >
            Xóa
          </Button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
        {activePendingSubmission ? (
          <Button
            type="button"
            variant="primary"
            onClick={handleRetryPrevious}
            disabled={disabled || isValidatingFile || uploadMutation.isPending}
            loading={uploadMutation.isPending}
            icon={<RefreshCw className="w-4 h-4" />}
          >
            {uploadMutation.isPending ? 'Đang gửi minh chứng hộ...' : 'Gửi lại yêu cầu trước'}
          </Button>
        ) : (
          <Button
            type="submit"
            variant="primary"
            disabled={!allowNewSubmission || isValidatingFile || !selectedFile || !studentCode.trim() || uploadMutation.isPending}
            loading={uploadMutation.isPending || isValidatingFile}
            icon={<Upload className="w-4 h-4" />}
          >
            {isValidatingFile
              ? 'Đang kiểm tra ảnh...'
              : uploadMutation.isPending
                ? 'Đang gửi minh chứng hộ...'
                : 'Nộp minh chứng hộ'}
          </Button>
        )}
      </div>
    </form>
  );
};
