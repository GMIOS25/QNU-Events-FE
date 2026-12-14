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

  it('initializes GIS, prompts on click, and forwards idToken credential', () => {
    let capturedCallback: ((resp: { credential?: string }) => void) | undefined;
    const promptSpy = vi.fn();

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
    render(<GoogleLoginButton clientId="qnu-client-id.apps.googleusercontent.com" onCredential={onCredential} />);

    const btn = screen.getByRole('button', { name: /tiếp tục với google \(email qnu\)/i });
    expect(btn).toBeEnabled();

    fireEvent.click(btn);
    expect(promptSpy).toHaveBeenCalledTimes(1);

    capturedCallback?.({ credential: 'header.payload.sig' });
    expect(onCredential).toHaveBeenCalledWith('header.payload.sig');
  });
});
