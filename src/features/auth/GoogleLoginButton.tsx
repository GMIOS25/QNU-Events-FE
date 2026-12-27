import React, { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/Button';

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleButtonConfiguration {
  type?: 'standard' | 'icon';
  theme?: 'outline' | 'filled_blue' | 'filled_black';
  size?: 'large' | 'medium' | 'small';
  text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
  shape?: 'rectangular' | 'pill' | 'circle' | 'square';
  logo_alignment?: 'left' | 'center';
  width?: number;
  locale?: string;
}

interface GooglePromptMomentNotification {
  isNotDisplayed?: () => boolean;
  getNotDisplayedReason?: () => string;
  isSkippedMoment?: () => boolean;
  getSkippedReason?: () => string;
}

interface GoogleIdentityApi {
  accounts?: {
    id?: {
      initialize: (config: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
        ux_mode?: 'popup' | 'redirect';
      }) => void;
      renderButton?: (parent: HTMLElement, options: GoogleButtonConfiguration) => void;
      prompt: (momentListener?: (notification: GooglePromptMomentNotification) => void) => void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentityApi;
  }
}

const GIS_SCRIPT_ID = 'google-identity-services-sdk';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

export interface GoogleLoginButtonProps {
  onCredential: (idToken: string) => void | Promise<void>;
  onError?: (message: string) => void;
  disabled?: boolean;
  loading?: boolean;
  clientId?: string;
}

const GoogleIcon: React.FC = () => (
  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.13H1.03v3.14C3.04 21.17 7.19 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.03 14.04A7.18 7.18 0 0 1 4.65 12c0-.71.13-1.4.38-2.04V6.82H1.03A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.03 5.18l4-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.19 0 3.04 2.83 1.03 6.82l4 3.14C6.01 6.94 8.76 4.75 12 4.75Z"
    />
  </svg>
);

export const GoogleLoginButton: React.FC<GoogleLoginButtonProps> = ({
  onCredential,
  onError,
  disabled = false,
  loading = false,
  clientId,
}) => {
  const effectiveClientId = (clientId ?? import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim();
  const isConfigured = effectiveClientId.length > 0;
  const [sdkReady, setSdkReady] = useState<boolean>(() => Boolean(window.google?.accounts?.id));
  const [officialButtonRendered, setOfficialButtonRendered] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const buttonContainerRef = useRef<HTMLDivElement | null>(null);
  const onCredentialRef = useRef(onCredential);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    if (!isConfigured) return;

    let disposed = false;
    const container = buttonContainerRef.current;

    const initGis = () => {
      if (disposed) return false;
      const idApi = window.google?.accounts?.id;
      if (!idApi) return false;

      idApi.initialize({
        client_id: effectiveClientId,
        ux_mode: 'popup',
        callback: (response: GoogleCredentialResponse) => {
          if (response?.credential) {
            void onCredentialRef.current(response.credential);
          } else {
            onErrorRef.current?.('Không nhận được mã xác thực từ Google.');
          }
        },
      });

      const target = buttonContainerRef.current;
      if (typeof idApi.renderButton === 'function' && target) {
        target.innerHTML = '';
        const measured = wrapperRef.current?.getBoundingClientRect().width ?? 0;
        const width = measured >= 200 ? Math.min(Math.round(measured), 400) : 360;
        idApi.renderButton(target, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'center',
          locale: 'vi',
          width,
        });
        if (!disposed) {
          setOfficialButtonRendered(true);
        }
      } else if (!disposed) {
        setOfficialButtonRendered(false);
      }

      if (!disposed) {
        setSdkReady(true);
      }
      return true;
    };

    if (initGis()) {
      return () => {
        disposed = true;
        if (container) {
          container.innerHTML = '';
        }
      };
    }

    let script = document.getElementById(GIS_SCRIPT_ID) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = GIS_SCRIPT_ID;
      script.src = GIS_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    const handleLoad = () => {
      initGis();
    };
    const handleScriptError = () => {
      if (!disposed) {
        onErrorRef.current?.('Không thể tải thư viện xác thực Google. Vui lòng kiểm tra kết nối mạng.');
      }
    };

    script.addEventListener('load', handleLoad);
    script.addEventListener('error', handleScriptError);
    return () => {
      disposed = true;
      script?.removeEventListener('load', handleLoad);
      script?.removeEventListener('error', handleScriptError);
      if (container) {
        container.innerHTML = '';
      }
    };
  }, [effectiveClientId, isConfigured]);

  const handleClick = () => {
    if (!isConfigured) return;
    const idApi = window.google?.accounts?.id;
    if (!idApi) {
      onErrorRef.current?.('Dịch vụ Google Identity chưa sẵn sàng. Vui lòng thử lại sau giây lát.');
      return;
    }
    idApi.prompt((notification) => {
      if (notification?.isNotDisplayed?.() || notification?.isSkippedMoment?.()) {
        onErrorRef.current?.(
          'Không thể mở hộp chọn tài khoản Google. Vui lòng thử lại hoặc kiểm tra cài đặt trình duyệt.'
        );
      }
    });
  };

  return (
    <div ref={wrapperRef} data-testid="google-login-section" className="space-y-1.5">
      {isConfigured && (
        <div
          className={`${
            officialButtonRendered ? 'min-h-[44px] flex justify-center' : 'h-0 overflow-hidden'
          } ${disabled || loading ? 'pointer-events-none opacity-60' : ''}`}
          aria-disabled={disabled || loading || undefined}
        >
          <div
            ref={buttonContainerRef}
            data-testid="google-signin-button"
            className="w-full flex justify-center"
          />
        </div>
      )}

      {(!isConfigured || !officialButtonRendered) && (
        <Button
          type="button"
          variant="outline"
          disabled={disabled || !isConfigured}
          loading={loading}
          onClick={handleClick}
          aria-describedby="google-qnu-domain-note"
          icon={<GoogleIcon />}
          className="w-full !border-[#DCE5EE] !text-[#25435E] hover:!bg-[#F3F8FC] hover:!border-[#0789B7]/40 font-semibold"
        >
          Tiếp tục với Google (Email QNU)
        </Button>
      )}

      {isConfigured && officialButtonRendered && loading && (
        <p role="status" className="text-xs text-center font-medium text-[#0789B7]">
          Đang xác thực tài khoản Google QNU...
        </p>
      )}

      <p id="google-qnu-domain-note" className="text-[11px] text-center text-[#73899B]">
        {isConfigured
          ? sdkReady
            ? 'Chỉ chấp nhận email QNU (@st.qnu.edu.vn, @qnu.edu.vn) đã cấp trước.'
            : 'Đang kết nối dịch vụ Google cho email @st.qnu.edu.vn, @qnu.edu.vn...'
          : 'Chưa cấu hình VITE_GOOGLE_CLIENT_ID cho môi trường này.'}
      </p>
    </div>
  );
};
