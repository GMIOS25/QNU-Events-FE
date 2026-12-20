import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChangePasswordPage } from '../features/auth/ChangePasswordPage';
import { changePassword } from '../api/auth';
import { ApiErrorException } from '../api/client';
import { passwordChangeNotice } from '../features/auth/passwordForm';

vi.mock('../api/auth', () => ({
  changePassword: vi.fn(),
}));

const auth = vi.hoisted(() => ({ mustChangePassword: false }));
const mockClearSession = vi.fn();
const mockLogout = vi.fn();

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'u-1',
      loginId: 'sv001',
      fullName: 'Trần Sinh Viên 1',
      roles: ['STUDENT'],
      mustChangePassword: auth.mustChangePassword,
    },
    clearSession: mockClearSession,
    logout: mockLogout,
  }),
}));

const NEW_PASSWORD = 'Mat-khau-moi-2026';
const CURRENT_PASSWORD = 'Mat-khau-cu-2026';
const HTTP_BAD_REQUEST = 400;
const CURRENT_FIELD = 'Mật khẩu hiện tại';
const NEW_FIELD = 'Mật khẩu mới';
const CONFIRM_FIELD = 'Nhập lại mật khẩu mới';
const CURRENT_REQUIRED_MESSAGE = 'Vui lòng nhập mật khẩu hiện tại.';
const PASSWORD_REQUIRED_MESSAGE = 'Vui lòng nhập mật khẩu.';
const WRONG_CURRENT_MESSAGE = 'Mật khẩu hiện tại không đúng.';
const UNCHANGED_MESSAGE = 'Mật khẩu mới phải khác mật khẩu hiện tại.';
const NETWORK_MESSAGE = 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng.';
const LOGIN_NOTICE = 'Đổi mật khẩu thành công. Hãy đăng nhập bằng mật khẩu mới.';
const NO_NOTICE = null;
const FORCED_NOTICE =
  'Tài khoản của bạn cần đổi mật khẩu trước khi tiếp tục sử dụng. Sau khi đổi, bạn phải đăng nhập lại.';

function renderPage(): void {
  render(
    <MemoryRouter initialEntries={['/change-password']}>
      <ChangePasswordPage />
    </MemoryRouter>
  );
}

function fillAndSubmit(fields: {
  newPassword: string;
  confirmPassword: string;
  currentPassword?: string;
}): void {
  if (fields.currentPassword !== undefined) {
    fireEvent.change(screen.getByLabelText(CURRENT_FIELD), { target: { value: fields.currentPassword } });
  }
  fireEvent.change(screen.getByLabelText(NEW_FIELD), { target: { value: fields.newPassword } });
  fireEvent.change(screen.getByLabelText(CONFIRM_FIELD), { target: { value: fields.confirmPassword } });
  fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
}

describe('ChangePasswordPage [QE-73]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
    auth.mustChangePassword = false;
    vi.mocked(changePassword).mockResolvedValue(undefined);
  });

  it('asks for the current password and the new password twice, and sends nothing while they are blank', async () => {
    renderPage();

    expect(screen.getByLabelText(CURRENT_FIELD)).toBeInTheDocument();
    fillAndSubmit({ newPassword: '', confirmPassword: '' });

    expect(await screen.findByText(CURRENT_REQUIRED_MESSAGE)).toBeInTheDocument();
    expect(screen.getByText(PASSWORD_REQUIRED_MESSAGE)).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('sends the current password together with the new password', async () => {
    renderPage();

    fillAndSubmit({ currentPassword: CURRENT_PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });

    await waitFor(() =>
      expect(changePassword).toHaveBeenCalledWith({ currentPassword: CURRENT_PASSWORD, newPassword: NEW_PASSWORD })
    );
  });

  it('needs only the new password while the account must change its password', async () => {
    auth.mustChangePassword = true;
    renderPage();

    expect(screen.queryByLabelText(CURRENT_FIELD)).not.toBeInTheDocument();
    expect(screen.getByText(FORCED_NOTICE)).toBeInTheDocument();
    fillAndSubmit({ newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });

    await waitFor(() => expect(changePassword).toHaveBeenCalledTimes(1));
    expect(Object.keys(vi.mocked(changePassword).mock.calls[0][0])).toEqual(['newPassword']);
    expect(vi.mocked(changePassword).mock.calls[0][0].newPassword).toBe(NEW_PASSWORD);
  });

  it('ends the session with a notice left for the login page, without calling the logout endpoint', async () => {
    renderPage();

    fillAndSubmit({ currentPassword: CURRENT_PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });

    await waitFor(() => expect(mockClearSession).toHaveBeenCalledTimes(1));
    // RequireRole mới là nơi đưa người về trang đăng nhập và lần chuyển hướng ấy không mang theo state,
    // nên thông báo phải nằm ở nơi trang đăng nhập đọc được.
    expect(passwordChangeNotice()).toBe(LOGIN_NOTICE);
    expect(mockLogout).not.toHaveBeenCalled();
  });

  it('keeps the session and leaves no notice while the password is not changed', async () => {
    vi.mocked(changePassword).mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();

    fillAndSubmit({ currentPassword: CURRENT_PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });

    expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK_MESSAGE);
    expect(passwordChangeNotice()).toBe(NO_NOTICE);
    expect(mockClearSession).not.toHaveBeenCalled();
  });

  it('shows the server message under the current password field and keeps the session', async () => {
    vi.mocked(changePassword).mockRejectedValue(
      new ApiErrorException(HTTP_BAD_REQUEST, {
        code: 'VALIDATION_FAILED',
        message: WRONG_CURRENT_MESSAGE,
        details: { fields: { currentPassword: WRONG_CURRENT_MESSAGE } },
      })
    );
    renderPage();

    fillAndSubmit({ currentPassword: 'sai-mat-khau', newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });

    expect(await screen.findByText(WRONG_CURRENT_MESSAGE)).toBeInTheDocument();
    // Lỗi thuộc về ô mật khẩu hiện tại, không phải banner của cả biểu mẫu.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText(CURRENT_FIELD)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Đổi mật khẩu' })).toBeEnabled();
    expect(mockClearSession).not.toHaveBeenCalled();
  });

  it('says when the new password equals the current one', async () => {
    vi.mocked(changePassword).mockRejectedValue(
      new ApiErrorException(HTTP_BAD_REQUEST, {
        code: 'VALIDATION_FAILED',
        message: 'Mật khẩu mới trùng mật khẩu hiện tại.',
        details: { reason: 'PASSWORD_UNCHANGED' },
      })
    );
    renderPage();

    fillAndSubmit({ currentPassword: CURRENT_PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });

    expect(await screen.findByText(UNCHANGED_MESSAGE)).toBeInTheDocument();
    expect(mockClearSession).not.toHaveBeenCalled();
  });

  it('reports a connection failure and keeps the person signed in', async () => {
    vi.mocked(changePassword).mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();

    fillAndSubmit({ currentPassword: CURRENT_PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });

    expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK_MESSAGE);
    expect(screen.getByRole('button', { name: 'Đổi mật khẩu' })).toBeEnabled();
    expect(mockClearSession).not.toHaveBeenCalled();
  });

  it('lets a person who must change the password sign out instead', async () => {
    auth.mustChangePassword = true;
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    expect(mockLogout).toHaveBeenCalledTimes(1);
  });
});
