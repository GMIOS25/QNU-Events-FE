import React, { useEffect, useState } from 'react';
import { ImageOff, RefreshCw, Shield } from 'lucide-react';
import { Button } from '../../components/Button';
import { ApiErrorException } from '../../api/client';
import { fetchEvidenceFileBlob } from './reviewApi';

/** BE chỉ trả JPEG/PNG dạng inline; kiểu khác bị ép tải về nên FE không hiển thị (QE-161/162). */
export const ALLOWED_EVIDENCE_MIME_TYPES = ['image/jpeg', 'image/png'];

export function isDisplayableEvidenceBlob(blob: Blob): boolean {
  // Bỏ tham số (vd. "image/png; charset=binary") trước khi so khớp
  const mime = blob.type.split(';')[0].trim().toLowerCase();
  return ALLOWED_EVIDENCE_MIME_TYPES.includes(mime);
}

export function evidenceErrorMessage(err: unknown): string {
  if (err instanceof ApiErrorException) {
    if (err.status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để xem ảnh.';
    if (err.status === 403) return 'Bạn không có quyền xem tệp ảnh minh chứng này.';
    if (err.status === 404) return 'Tệp ảnh minh chứng chưa khả dụng hoặc đã được dọn theo thời hạn lưu trữ.';
    return err.apiError.message || 'Không thể tải ảnh minh chứng.';
  }
  return 'Không thể tải ảnh minh chứng. Vui lòng thử lại.';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface SecureEvidenceImageProps {
  evidenceId: string;
  /** Mô tả ảnh cho trình đọc màn hình, ví dụ "Ảnh minh chứng điểm danh của Nguyễn Văn A". */
  alt: string;
  /** Thông tin tệp do API danh sách trả về (nếu có) để hiện ở thanh tiêu đề. */
  mimeType?: string;
  fileSizeBytes?: number;
}

/**
 * Trình xem ảnh minh chứng bảo mật (QE-162, UC029 / NFR-SEC-007), dùng chung cho SV, BCS, CVHT, Owner:
 * - Chỉ tải qua API proxy có kiểm quyền (`apiClientBlob`: Bearer, `cache: 'no-store'`, tự làm mới phiên);
 *   không bao giờ dùng URL tĩnh/công khai.
 * - Chỉ hiển thị JPEG/PNG; tệp khác không render và không cho tải về.
 * - Ảnh hiển thị bằng object URL tạm, thu hồi ngay khi đổi ảnh/đóng; chặn kéo-thả và menu chuột phải.
 */
export const SecureEvidenceImage: React.FC<SecureEvidenceImageProps> = ({
  evidenceId,
  alt,
  mimeType,
  fileSizeBytes,
}) => {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  useEffect(() => {
    const controller = new AbortController();
    let createdObjectUrl: string | null = null;
    let cancelled = false;

    const loadImage = async () => {
      setIsLoading(true);
      setErrorMessage(null);
      setImageUrl(null);
      try {
        const blob = await fetchEvidenceFileBlob(evidenceId, controller.signal);
        if (cancelled) return;
        if (!isDisplayableEvidenceBlob(blob)) {
          setErrorMessage('Tệp minh chứng không phải ảnh JPEG/PNG nên không thể hiển thị.');
          return;
        }
        createdObjectUrl = URL.createObjectURL(blob);
        setImageUrl(createdObjectUrl);
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setErrorMessage(evidenceErrorMessage(err));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void loadImage();

    return () => {
      cancelled = true;
      controller.abort();
      if (createdObjectUrl) URL.revokeObjectURL(createdObjectUrl);
    };
  }, [evidenceId, reloadNonce]);

  return (
    <div className="rounded-xl border border-[#DCE5EE] bg-[#F8FBFD] overflow-hidden">
      <div className="px-3.5 py-2 border-b border-[#DCE5EE] bg-white flex items-center justify-between gap-2 text-xs text-[#73899B]">
        <span className="inline-flex items-center gap-1.5 font-medium text-[#25435E]">
          <Shield className="w-3.5 h-3.5 text-[#0789B7]" aria-hidden="true" />
          Ảnh minh chứng bảo mật
        </span>
        {mimeType && (
          <span>
            {mimeType}
            {fileSizeBytes !== undefined ? ` · ${formatBytes(fileSizeBytes)}` : ''}
          </span>
        )}
      </div>

      <div className="p-3 flex items-center justify-center min-h-[220px]">
        {isLoading ? (
          <div
            data-testid="evidence-image-loading"
            className="w-full h-52 rounded-lg bg-slate-200/70 animate-pulse flex items-center justify-center text-xs text-[#73899B]"
          >
            Đang tải ảnh minh chứng...
          </div>
        ) : imageUrl ? (
          <img
            src={imageUrl}
            alt={alt}
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            onContextMenu={(e) => e.preventDefault()}
            onError={() => {
              setImageUrl(null);
              setErrorMessage('Không thể hiển thị ảnh minh chứng (tệp ảnh có thể bị hỏng).');
            }}
            className="max-h-80 w-auto max-w-full rounded-lg object-contain border border-[#DCE5EE] bg-white select-none"
          />
        ) : (
          <div
            data-testid="evidence-image-error"
            className="flex flex-col items-center justify-center text-center py-6 px-4 gap-2"
          >
            <ImageOff className="w-8 h-8 text-slate-400" aria-hidden="true" />
            <p className="text-sm font-medium text-[#25435E]">{errorMessage || 'Không thể tải ảnh minh chứng.'}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
              onClick={() => setReloadNonce((n) => n + 1)}
            >
              Tải lại ảnh
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
