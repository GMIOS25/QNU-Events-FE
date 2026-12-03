import React, { useEffect, useState } from 'react';
import { MapPin, ShieldAlert, Info } from 'lucide-react';

export type GeoPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported' | 'unknown';

export interface GeoPermissionPromptProps {
  /**
   * Trạng thái ghi đè tức thì từ kết quả gọi navigator.geolocation.getCurrentPosition
   * (ví dụ khi người dùng vừa bấm "Từ chối" hoặc trình duyệt không hỗ trợ Permissions API).
   */
  forcedState?: GeoPermissionState | null;
  onPermissionChange?: () => void;
}

export const GeoPermissionPrompt: React.FC<GeoPermissionPromptProps> = ({
  forcedState,
  onPermissionChange,
}) => {
  const [queriedState, setQueriedState] = useState<GeoPermissionState>(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return 'unsupported';
    }
    if (!navigator.permissions || typeof navigator.permissions.query !== 'function') {
      return 'prompt';
    }
    return 'unknown';
  });

  useEffect(() => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.geolocation ||
      !navigator.permissions ||
      typeof navigator.permissions.query !== 'function'
    ) {
      return;
    }

    let cancelled = false;
    let permissionStatus: PermissionStatus | null = null;

    const handleChange = () => {
      if (cancelled || !permissionStatus) return;
      setQueriedState(permissionStatus.state);
      onPermissionChange?.();
    };

    navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (cancelled) return;
        permissionStatus = status;
        status.addEventListener('change', handleChange);
        setQueriedState(status.state);
      })
      .catch(() => {
        if (!cancelled) {
          setQueriedState('prompt');
        }
      });

    return () => {
      cancelled = true;
      permissionStatus?.removeEventListener('change', handleChange);
    };
  }, [onPermissionChange]);

  const effectiveState: GeoPermissionState = forcedState ?? queriedState;

  if (effectiveState === 'granted' || effectiveState === 'unknown') {
    return null;
  }

  if (effectiveState === 'unsupported') {
    return (
      <div
        data-testid="geo-permission-prompt"
        data-permission-state="unsupported"
        role="status"
        aria-live="polite"
        className="flex items-start gap-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg p-3 text-xs"
      >
        <ShieldAlert aria-hidden="true" className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold text-rose-900">Trình duyệt không hỗ trợ định vị GPS</p>
          <p className="text-rose-700 mt-0.5">
            Vui lòng mở bằng trình duyệt hiện đại (Chrome, Safari, Edge) trên thiết bị có GPS để điểm danh.
          </p>
        </div>
      </div>
    );
  }

  if (effectiveState === 'denied') {
    return (
      <div
        data-testid="geo-permission-prompt"
        data-permission-state="denied"
        role="status"
        aria-live="polite"
        className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-3 text-xs"
      >
        <ShieldAlert aria-hidden="true" className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Quyền truy cập vị trí đang bị chặn</p>
          <p className="text-amber-800 mt-0.5">
            Để điểm danh GPS, hãy bấm biểu tượng ổ khóa cạnh thanh địa chỉ trình duyệt → chọn{' '}
            <strong>Quyền trang web / Vị trí (Location)</strong> → chuyển sang <strong>Cho phép</strong>, sau đó thử lại. Thao tác này không làm mất lượt điểm danh của bạn.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="geo-permission-prompt"
      data-permission-state="prompt"
      role="status"
      aria-live="polite"
      className="flex items-start gap-2.5 bg-blue-50/70 border border-blue-200 text-blue-900 rounded-lg p-3 text-xs"
    >
      <Info aria-hidden="true" className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
      <div className="flex-1">
        <p className="font-semibold flex items-center gap-1.5">
          <MapPin aria-hidden="true" className="w-3.5 h-3.5 text-blue-600" />
          Cần cấp quyền truy cập vị trí để điểm danh GPS
        </p>
        <p className="text-blue-800 mt-0.5">
          Khi bấm nút điểm danh, trình duyệt sẽ hỏi quyền <strong>Vị trí (Location)</strong>. Tọa độ của bạn chỉ được gửi lên máy chủ để xác nhận bạn đang có mặt tại địa điểm sự kiện.
        </p>
      </div>
    </div>
  );
};
