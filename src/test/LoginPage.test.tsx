import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LoginPage } from '../features/auth/LoginPage';
import { ApiErrorException } from '../api/client';

const mockLogin = vi.fn();
const mockClearSessionNotice = vi.fn();
const mockUseAuth = vi.fn();

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

describe('LoginPage Sprint 2 rememberMe & session notices', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLogin.mockResolvedValue(undefined);
    mockUseAuth.mockReturnValue({
      login: mockLogin,
      sessionNotice: null,
      clearSessionNotice: mockClearSessionNotice,
    });
  });

  it('enables rememberMe checkbox and submits rememberMe=true when checked', async () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    const checkbox = screen.getByRole('checkbox', { name: /lưu đăng nhập/i });
    expect(checkbox).toBeEnabled();
    expect(checkbox).not.toBeChecked();

    fireEvent.change(screen.getByPlaceholderText(/sv001/i), { target: { value: 'sv001' } });
    fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'Demo@12345' } });
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /đăng nhập/i }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('sv001', 'Demo@12345', true);
    });
  });

  it('shows SESSION_EXPIRED banner notice and server FORBIDDEN error clearly', async () => {
    mockLogin.mockRejectedValueOnce(
      new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Tài khoản của bạn đã bị khóa.' })
    );
    mockUseAuth.mockReturnValue({
      login: mockLogin,
      sessionNotice: {
        code: 'SESSION_EXPIRED',
        message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
      },
      clearSessionNotice: mockClearSessionNotice,
    });

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    expect(screen.getByText(/phiên đăng nhập đã hết hạn/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/sv001/i), { target: { value: 'sv001' } });
    fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'Demo@12345' } });
    fireEvent.click(screen.getByRole('button', { name: /đăng nhập/i }));

    expect(await screen.findByText(/tài khoản của bạn đã bị khóa/i)).toBeInTheDocument();
  });
});
