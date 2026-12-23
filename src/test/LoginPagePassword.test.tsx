import { StrictMode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginPage } from '../features/auth/LoginPage';
import { leavePasswordChangeNotice } from '../features/auth/passwordForm';
import { ApiErrorException } from '../api/client';

const auth = vi.hoisted(() => ({ login: vi.fn(), loginWithGoogle: vi.fn() }));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    login: auth.login,
    loginWithGoogle: auth.loginWithGoogle,
    sessionNotice: null,
    clearSessionNotice: vi.fn(),
  }),
}));

const LOGIN_NOTICE = 'Đổi mật khẩu thành công. Hãy đăng nhập bằng mật khẩu mới.';
const HTTP_UNAUTHORIZED = 401;
const WRONG_CREDENTIALS_MESSAGE = 'Tên đăng nhập hoặc mật khẩu không chính xác.';
const LOGIN_ID = 'sv001';
const PASSWORD = 'Mat-khau-moi-2026';
const SIGN_IN_BUTTON = 'Đăng nhập';

// StrictMode như ở bản dev: phần khởi tạo state của trang có thể được gọi hai lần.
function renderLogin(): ReturnType<typeof render> {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={['/login']}>
        <LoginPage />
      </MemoryRouter>
    </StrictMode>
  );
}

describe('LoginPage: liên kết quên mật khẩu và thông báo sau khi đổi mật khẩu [QE-73]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it('links to the forgot password page', () => {
    renderLogin();

    expect(screen.getByRole('link', { name: 'Quên mật khẩu?' })).toHaveAttribute('href', '/forgot-password');
  });

  it('shows the notice left by the change password page', () => {
    leavePasswordChangeNotice();

    renderLogin();

    expect(screen.getByRole('status')).toHaveTextContent(LOGIN_NOTICE);
  });

  it('shows the notice only to the visit that follows the change', () => {
    leavePasswordChangeNotice();
    const firstVisit = renderLogin();
    expect(screen.getByRole('status')).toHaveTextContent(LOGIN_NOTICE);

    firstVisit.unmount();
    renderLogin();

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText(LOGIN_NOTICE)).not.toBeInTheDocument();
  });

  it('shows no notice when the page is opened directly', () => {
    renderLogin();

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText(LOGIN_NOTICE)).not.toBeInTheDocument();
  });

  it('hides the notice as soon as the person tries to sign in', async () => {
    auth.login.mockRejectedValue(
      new ApiErrorException(HTTP_UNAUTHORIZED, { code: 'INVALID_CREDENTIALS', message: WRONG_CREDENTIALS_MESSAGE })
    );
    leavePasswordChangeNotice();
    renderLogin();
    expect(screen.getByRole('status')).toHaveTextContent(LOGIN_NOTICE);

    // Nhập sai mật khẩu mới: thông báo thành công không được đứng cạnh lỗi đăng nhập ở mọi lần thử.
    fireEvent.change(screen.getByLabelText('Tên đăng nhập / Mã sinh viên'), { target: { value: LOGIN_ID } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole('button', { name: SIGN_IN_BUTTON }));

    expect(await screen.findByRole('alert')).toHaveTextContent(WRONG_CREDENTIALS_MESSAGE);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText(LOGIN_NOTICE)).not.toBeInTheDocument();
  });
});
