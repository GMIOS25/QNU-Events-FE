import React, { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Upload, Image as ImageIcon, X, ShieldCheck, RefreshCw, CloudUpload } from 'lucide-react';
import { ApiErrorException } from '../../api/client';
import { submitEvidence } from '../../api/events';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { createIdempotencyKey } from '../../lib/idempotency';
import { isIndexedDbAvailable } from '../attendance/offline/offlineQueueDb';
import { enqueueOfflineEvidenceItem } from '../attendance/offline/offlineSyncEngine';
import { OfflineQueueStorageError } from '../attendance/offline/types';
import {
  readOnlineStatus,
  readStoredSessionUserId,
  useOnlineStatus,
} from '../attendance/offline/useOfflineQueue';
import type { EvidenceCheckInResponse } from '../events/types';

export const MAX_EVIDENCE_FILE_BYTES_EXCLUSIVE = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png']);

interface PendingEvidenceSubmission {
  file: File;
  idempotencyKey: string;
}

export interface ImageUploaderProps {
  eventId: string;
  eventTitle?: string;
  allowOfflineSync?: boolean;
  disabled?: boolean;
  onSubmitted?: (response: EvidenceCheckInResponse) => void;
}

async function detectImageMagicBytes(file: File): Promise<'image/jpeg' | 'image/png' | null> {
  if (typeof file.slice !== 'function') {
    return ALLOWED_MIME_TYPES.has(file.type) ? (file.type as 'image/jpeg' | 'image/png') : null;
  }
  const head = file.slice(0, 8);
  if (typeof head.arrayBuffer !== 'function') {
    return ALLOWED_MIME_TYPES.has(file.type) ? (file.type as 'image/jpeg' | 'image/png') : null;
  }
  try {
    const buffer = await head.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
    if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return 'image/png';
    }
    return null;
  } catch {
    return ALLOWED_MIME_TYPES.has(file.type) ? (file.type as 'image/jpeg' | 'image/png') : null;
  }
}

export async function validateEvidenceFileClient(file: File): Promise<string | null> {
  if (!file || file.size <= 0) {
    return 'Ảnh minh chứng không hợp lệ hoặc tệp rỗng.';
  }
  if (file.size >= MAX_EVIDENCE_FILE_BYTES_EXCLUSIVE) {
    return 'Dung lượng ảnh phải nhỏ hơn 5 MB (tối đa dưới 5,0 MB).';
  }
  if (file.type && !ALLOWED_MIME_TYPES.has(file.type)) {
    return 'Chỉ chấp nhận ảnh định dạng JPEG hoặc PNG (không hỗ trợ video hoặc định dạng khác).';
  }
  const magic = await detectImageMagicBytes(file);
  if (!magic) {
    return 'Tệp không phải ảnh JPEG/PNG hợp lệ. Vui lòng chọn ảnh chụp thật.';
  }
  return null;
}

export const ImageUploader: React.FC<ImageUploaderProps> = ({
  eventId,
  eventTitle,
  allowOfflineSync = true,
  disabled = false,
  onSubmitted,
}) => {
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const queryClient = useQueryClient();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const selectionSeqRef = useRef(0);
  const isMountedRef = useRef(true);
  const [isValidatingFile, setIsValidatingFile] = useState(false);
  const [isQueueingOffline, setIsQueueingOffline] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [offlineSavedNotice, setOfflineSavedNotice] = useState<string | null>(null);
  const [pendingSubmission, setPendingSubmission] = useState<PendingEvidenceSubmission | null>(null);
  const currentUserId = readStoredSessionUserId();
  const isOnline = useOnlineStatus();

  const replacePreviewUrl = (nextFile: File | null) => {
    if (previewUrlRef.current && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    if (nextFile && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const nextUrl = URL.createObjectURL(nextFile);
      previewUrlRef.current = nextUrl;
      setPreviewUrl(nextUrl);
    } else {
      setPreviewUrl(null);
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      selectionSeqRef.current += 1;
      if (previewUrlRef.current && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  const uploadMutation = useMutation({
    mutationFn: ({ file, idempotencyKey }: PendingEvidenceSubmission) =>
      submitEvidence(eventId, file, idempotencyKey),
    onSuccess: (data) => {
      setFieldError(null);
      setSubmitError(null);
      setPendingSubmission(null);
      setSelectedFile(null);
      replacePreviewUrl(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      queryClient.invalidateQueries({ queryKey: ['my-attendance', eventId] });
      queryClient.invalidateQueries({ queryKey: ['history'] });
      queryClient.invalidateQueries({ queryKey: ['event', eventId] });
      onSubmitted?.(data);
    },
    onError: (err: unknown, submission) => {
      const status = err instanceof ApiErrorException ? err.status : undefined;
      if (status !== undefined && status >= 400 && status < 500) {
        setPendingSubmission(null);
        if (status === 409) {
          queryClient.invalidateQueries({ queryKey: ['my-attendance', eventId] });
          queryClient.invalidateQueries({ queryKey: ['event', eventId] });
        }
        const code = err instanceof ApiErrorException ? err.apiError.code : undefined;
        let msg =
          err instanceof ApiErrorException && err.apiError.message
            ? err.apiError.message
            : 'Nộp ảnh minh chứng không thành công.';
        if (code === 'INVALID_EVIDENCE_FILE') {
          msg = 'Ảnh không hợp lệ (chỉ chấp nhận JPEG/PNG đọc được và dưới 5 MB).';
        } else if (code === 'ATTENDANCE_NOT_OPEN') {
          msg = 'Chưa đến giờ mở điểm danh hoặc đã quá thời hạn nộp minh chứng.';
        } else if (code === 'ALREADY_CHECKED_IN') {
          msg = 'Bạn đã điểm danh hợp lệ cho sự kiện này rồi.';
        } else if (code === 'VERSION_CONFLICT') {
          msg = 'Bạn đã có một hồ sơ minh chứng đang chờ Ban cán sự duyệt.';
        } else if (code === 'NOT_REGISTERED') {
          msg = 'Bạn chưa có suất đăng ký chính thức cho sự kiện này.';
        } else if (code === 'VALIDATION_FAILED') {
          const reason = err instanceof ApiErrorException ? err.apiError.details?.reason : undefined;
          if (reason === 'IDEMPOTENCY_PAYLOAD_MISMATCH') {
            msg = 'Yêu cầu trước sử dụng tệp ảnh khác. Vui lòng bấm Nộp minh chứng để gửi yêu cầu mới.';
          }
        }
        setSubmitError(msg);
        return;
      }

      setPendingSubmission(submission);
      const networkPrefix =
        status === undefined
          ? 'Mất kết nối mạng khi gửi ảnh minh chứng.'
          : 'Máy chủ chưa xác nhận yêu cầu nộp ảnh minh chứng.';
      setSubmitError(`${networkPrefix} Bấm “Gửi lại yêu cầu trước” để thử lại an toàn mà không tạo trùng hồ sơ.`);
    },
  });

  const handleFileSelected = async (file: File | null) => {
    const seq = ++selectionSeqRef.current;
    setSubmitError(null);
    setPendingSubmission(null);
    setFieldError(null);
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
      setFieldError(validationError);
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
    setFieldError(null);
    setSubmitError(null);
    setPendingSubmission(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const queueEvidenceOffline = async (file: File) => {
    if (!allowOfflineSync) {
      setOfflineSavedNotice(null);
      setSubmitError('Sự kiện này không cho phép lưu minh chứng ngoại tuyến.');
      return;
    }
    if (!currentUserId) {
      setOfflineSavedNotice(null);
      setSubmitError('Không xác định được tài khoản sinh viên. Chưa lưu được ảnh minh chứng ngoại tuyến.');
      return;
    }
    setIsQueueingOffline(true);
    setSubmitError(null);
    setOfflineSavedNotice(null);
    try {
      await enqueueOfflineEvidenceItem({
        userId: currentUserId,
        eventId,
        eventTitle,
        file,
      });
      if (!isMountedRef.current) return;
      setPendingSubmission(null);
      setSelectedFile(null);
      replacePreviewUrl(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setOfflineSavedNotice(
        'Đã lưu ảnh minh chứng vào hàng đợi ngoại tuyến — Chờ đồng bộ để gửi Ban cán sự duyệt.'
      );
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      const msg =
        err instanceof OfflineQueueStorageError
          ? err.message
          : 'Chưa lưu được ảnh minh chứng vào bộ nhớ ngoại tuyến trên thiết bị.';
      setSubmitError(msg);
    } finally {
      if (isMountedRef.current) {
        setIsQueueingOffline(false);
      }
    }
  };

  const handleRetryPrevious = () => {
    if (disabled || isValidatingFile || isQueueingOffline || uploadMutation.isPending || !pendingSubmission) return;
    setSubmitError(null);
    setOfflineSavedNotice(null);
    uploadMutation.mutate(pendingSubmission);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pendingSubmission) {
      handleRetryPrevious();
      return;
    }
    if (disabled || isValidatingFile || isQueueingOffline || uploadMutation.isPending || !selectedFile) return;
    setSubmitError(null);
    setOfflineSavedNotice(null);
    if (!readOnlineStatus()) {
      void queueEvidenceOffline(selectedFile);
      return;
    }
    uploadMutation.mutate({
      file: selectedFile,
      idempotencyKey: createIdempotencyKey(),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3" data-testid="evidence-uploader">
      <div className="bg-sky-50 border border-sky-200 rounded-lg p-3 text-xs text-sky-900 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong>Quyền riêng tư:</strong> Ảnh minh chứng chỉ dùng để xác minh tham dự sự kiện; chỉ{' '}
          <strong>Ban cán sự lớp, Cố vấn học tập và Ban tổ chức</strong> có quyền xem và hệ thống lưu trữ tối đa{' '}
          <strong>150 ngày</strong> sau khi sự kiện kết thúc.
        </p>
      </div>

      {!isOnline && (
        <div
          role="status"
          data-testid="evidence-offline-mode-banner"
          className={`rounded-lg border p-3 text-xs flex items-start gap-2.5 ${
            allowOfflineSync
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <CloudUpload className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {allowOfflineSync
              ? 'Đang mất kết nối mạng: ảnh minh chứng sẽ được lưu tạm trong bộ nhớ thiết bị gắn với tài khoản của bạn (Chờ đồng bộ) và tự động gửi vào hàng chờ Ban cán sự duyệt (PENDING) khi có mạng trở lại.'
              : 'Đang mất kết nối mạng và sự kiện này không cho phép lưu ảnh minh chứng ngoại tuyến.'}
          </span>
        </div>
      )}

      {submitError && (
        <ErrorBanner message={submitError} onDismiss={() => setSubmitError(null)} />
      )}

      {offlineSavedNotice && (
        <div
          role="status"
          data-testid="evidence-offline-saved-notice"
          className="bg-sky-50 border border-sky-200 rounded-lg p-3 text-xs text-sky-900 flex items-start gap-2"
        >
          <CloudUpload className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{offlineSavedNotice}</span>
        </div>
      )}

      <div>
        <label
          htmlFor={inputId}
          className="block text-xs font-medium text-slate-700 mb-1.5"
        >
          Chọn hoặc chụp ảnh minh chứng (JPEG/PNG, nhỏ hơn 5 MB)
        </label>

        <input
          id={inputId}
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png"
          disabled={disabled || uploadMutation.isPending}
          aria-invalid={Boolean(fieldError)}
          aria-describedby={fieldError ? errorId : undefined}
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            void handleFileSelected(file);
          }}
          className="block w-full text-xs text-slate-700 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-300 file:text-xs file:font-medium file:bg-white file:text-slate-700 hover:file:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-teal-500 rounded-lg border border-slate-200 bg-white p-1.5 disabled:opacity-50"
          data-testid="evidence-file-input"
        />

        {fieldError && (
          <p
            id={errorId}
            role="alert"
            data-testid="evidence-field-error"
            className="mt-1.5 text-xs font-medium text-rose-600"
          >
            {fieldError}
          </p>
        )}
      </div>

      {selectedFile && (
        <div
          className="bg-white border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-3"
          data-testid="evidence-preview-card"
        >
          <div className="flex items-center gap-3 min-w-0">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Xem trước ảnh minh chứng"
                className="w-14 h-14 object-cover rounded-lg border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                <ImageIcon className="w-5 h-5" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-900 truncate">{selectedFile.name}</p>
              <p className="text-[11px] text-slate-500">
                {(selectedFile.size / 1024).toFixed(1)} KB
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleClearFile}
            disabled={uploadMutation.isPending}
            aria-label="Xóa ảnh đã chọn"
            icon={<X className="w-4 h-4" />}
          >
            Xóa
          </Button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
        {pendingSubmission ? (
          <>
            <Button
              type="button"
              variant="primary"
              onClick={handleRetryPrevious}
              disabled={disabled || isValidatingFile || isQueueingOffline || uploadMutation.isPending}
              loading={uploadMutation.isPending}
              icon={<RefreshCw className="w-4 h-4" />}
            >
              {uploadMutation.isPending ? 'Đang gửi lại...' : 'Gửi lại yêu cầu trước'}
            </Button>
            {allowOfflineSync && currentUserId && isIndexedDbAvailable() && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => void queueEvidenceOffline(pendingSubmission.file)}
                disabled={disabled || isValidatingFile || isQueueingOffline || uploadMutation.isPending}
                loading={isQueueingOffline}
                icon={<CloudUpload className="w-4 h-4" />}
              >
                Lưu chờ đồng bộ
              </Button>
            )}
          </>
        ) : (
          <Button
            type="submit"
            variant="primary"
            disabled={disabled || isValidatingFile || isQueueingOffline || !selectedFile || uploadMutation.isPending}
            loading={uploadMutation.isPending || isValidatingFile || isQueueingOffline}
            icon={<Upload className="w-4 h-4" />}
          >
            {isValidatingFile
              ? 'Đang kiểm tra ảnh...'
              : isQueueingOffline
                ? 'Đang lưu ngoại tuyến...'
                : uploadMutation.isPending
                  ? 'Đang tải lên...'
                  : 'Nộp ảnh minh chứng'}
          </Button>
        )}
      </div>
    </form>
  );
};
