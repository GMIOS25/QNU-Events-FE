import React, { useEffect, useState } from 'react';
import { ImageOff, RefreshCw } from 'lucide-react';
import { Button } from '../../../components/Button';
import { ApiErrorException } from '../../../api/client';
import { fetchEvidenceFileBlob } from '../../evidence/reviewApi';

interface EvidenceImageProps {
  evidenceId: string;
  studentName: string;
}

/** Ảnh minh chứng tải qua BE (kiểm quyền), hiển thị bằng object URL; thu hồi URL khi unmount. */
export const EvidenceImage: React.FC<EvidenceImageProps> = ({ evidenceId, studentName }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | null = null;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setUrl(null);

    fetchEvidenceFileBlob(evidenceId, controller.signal)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((err) => {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        if (err instanceof ApiErrorException && (err.status === 403 || err.status === 404)) {
          setError('Bạn không có quyền xem ảnh này hoặc ảnh không còn lưu trữ.');
        } else {
          setError('Không tải được ảnh minh chứng.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [evidenceId, reload]);

  if (loading) {
    return <div className="h-48 rounded-lg bg-slate-100 animate-pulse" aria-label="Đang tải ảnh minh chứng" />;
  }
  if (error || !url) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-slate-200 p-4 text-center text-sm text-slate-600">
        <ImageOff className="w-6 h-6 text-slate-400" aria-hidden="true" />
        <p>{error ?? 'Không tải được ảnh minh chứng.'}</p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          icon={<RefreshCw className="w-3.5 h-3.5" />}
          onClick={() => setReload((n) => n + 1)}
        >
          Tải lại ảnh
        </Button>
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={`Ảnh minh chứng của ${studentName}`}
      draggable={false}
      // Luồng ảnh hỏng (tệp lỗi/không giải mã được): chuyển sang khối lỗi có nút "Tải lại ảnh"
      onError={() => setError('Ảnh minh chứng bị lỗi, không hiển thị được.')}
      className="max-h-72 w-auto max-w-full rounded-lg border border-slate-200 object-contain"
    />
  );
};
