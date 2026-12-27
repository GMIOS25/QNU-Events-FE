import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { GoogleLoginButton } from '../features/auth/GoogleLoginButton';

describe('GoogleLoginButton [QE-74]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    delete window.google;
  });

  afterEach(() => {
    delete window.google;
    vi.unstubAllEnvs();
  });

  it('disables button and shows config note when VITE_GOOGLE_CLIENT_ID is empty', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    render(<GoogleLoginButton onCredential={vi.fn()} />);

    const btn = screen.getByRole('button', { name: /tiếp tục với google \(email qnu\)/i });
    expect(btn).toBeDisabled();
    expect(screen.getByText(/chưa cấu hình VITE_GOOGLE_CLIENT_ID/i)).toBeInTheDocument();
  });

  it('renders official GIS button when renderButton is available, forwards credential, and handles loading state', () => {
    let capturedCallback: ((resp: { credential?: string }) => void) | undefined;
    const initializeSpy = vi.fn((cfg) => {
      capturedCallback = cfg.callback;
    });
    const renderButtonSpy = vi.fn();
    const promptSpy = vi.fn();

    window.google = {
      accounts: {
        id: {
          initialize: initializeSpy,
          renderButton: renderButtonSpy,
          prompt: promptSpy,
        },
      },
    };

    const onCredential = vi.fn();
    const { rerender } = render(
      <GoogleLoginButton clientId="qnu-client-id.apps.googleusercontent.com" onCredential={onCredential} />
    );

    const container = screen.getByTestId('google-signin-button');
    expect(initializeSpy).toHaveBeenCalledTimes(1);
    expect(renderButtonSpy).toHaveBeenCalledTimes(1);
    expect(renderButtonSpy).toHaveBeenCalledWith(container, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      shape: 'rectangular',
      logo_alignment: 'center',
      locale: 'vi',
      width: 360,
    });
    expect(screen.queryByRole('button', { name: /tiếp tục với google \(email qnu\)/i })).not.toBeInTheDocument();
    expect(screen.getByText(/chỉ chấp nhận email qnu/i)).toBeInTheDocument();

    capturedCallback?.({ credential: 'header.payload.sig' });
    expect(onCredential).toHaveBeenCalledWith('header.payload.sig');
    expect(promptSpy).not.toHaveBeenCalled();

    rerender(
      <GoogleLoginButton
        clientId="qnu-client-id.apps.googleusercontent.com"
        onCredential={onCredential}
        loading={true}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent(/đang xác thực tài khoản google qnu/i);
    expect(container.parentElement).toHaveClass('pointer-events-none');
    expect(container.parentElement).toHaveAttribute('aria-disabled', 'true');
  });

  it('falls back to prompt on click when renderButton is unavailable, forwards idToken, and reports notDisplayed', () => {
    let capturedCallback: ((resp: { credential?: string }) => void) | undefined;
    const promptSpy = vi.fn((listener?: (notification: { isNotDisplayed?: () => boolean }) => void) => {
      listener?.({ isNotDisplayed: () => true });
    });

    window.google = {
      accounts: {
        id: {
          initialize: (cfg) => {
            capturedCallback = cfg.callback;
          },
          prompt: promptSpy,
        },
      },
    };

    const onCredential = vi.fn();
    const onError = vi.fn();
    render(
      <GoogleLoginButton
        clientId="qnu-client-id.apps.googleusercontent.com"
        onCredential={onCredential}
        onError={onError}
      />
    );

    const btn = screen.getByRole('button', { name: /tiếp tục với google \(email qnu\)/i });
    expect(btn).toBeEnabled();

    fireEvent.click(btn);
    expect(promptSpy).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(
      'Không thể mở hộp chọn tài khoản Google. Vui lòng thử lại hoặc kiểm tra cài đặt trình duyệt.'
    );

    capturedCallback?.({ credential: 'header.payload.sig' });
    expect(onCredential).toHaveBeenCalledWith('header.payload.sig');
  });
});
