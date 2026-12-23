import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SetPasswordPage } from '../features/auth/SetPasswordPage';
import { activateAccount, resetPassword } from '../api/auth';
import { ApiErrorException } from '../api/client';

vi.mock('../api/auth', () => ({
  activateAccount: vi.fn(),
  resetPassword: vi.fn(),
}));

const TOKEN = 'token-mot-lan-keo-dai';
const NEW_PASSWORD = 'Mat-khau-moi-2026';
const HTTP_BAD_REQUEST = 400;
const ACTIVATION_LINK = `/set-password?token=${TOKEN}&purpose=ACTIVATION`;
const RESET_LINK = `/set-password?token=${TOKEN}&purpose=PASSWORD_RESET`;
const INVALID_LINK_MESSAGE = 'Liên kết không hợp lệ hoặc bị cắt bớt.';
const TOO_SHORT_MESSAGE = 'Mật khẩu phải có ít nhất 8 ký tự.';
const TOO_LONG_MESSAGE = 'Mật khẩu không được vượt quá 64 ký tự.';
const PASSWORD_MAX_LENGTH = 64;
const MISMATCH_MESSAGE = 'Mật khẩu nhập lại chưa khớp.';
const NETWORK_MESSAGE = 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng.';
const LINK_NOT_USABLE_MESSAGE = 'Liên kết không hợp lệ, đã hết hạn hoặc đã được sử dụng.';
const RESET_HINT = 'Hãy yêu cầu liên kết mới ở trang';
const ACTIVATION_HINT = 'hãy liên hệ quản trị hệ thống để được cấp liên kết mới';
const HTTP_SERVICE_UNAVAILABLE = 503;
const SERVER_FAILURE_MESSAGE = 'Yêu cầu thất bại với mã trạng thái 503';
const ACTIVATION_DONE_MESSAGE = 'Tài khoản đã được kích hoạt. Hãy đăng nhập bằng mật khẩu vừa đặt.';
const RESET_DONE_MESSAGE = 'Mật khẩu đã được đặt lại. Hãy đăng nhập bằng mật khẩu mới.';
const NEW_PASSWORD_FIELD = 'Mật khẩu mới';
const CONFIRM_FIELD = 'Nhập lại mật khẩu mới';

function renderPage(link: string): ReturnType<typeof render> {
  return render(
    <MemoryRouter initialEntries={[link]}>
      <SetPasswordPage />
    </MemoryRouter>
  );
}

function fillAndSubmit(newPassword: string, confirmPassword: string): void {
  fireEvent.change(screen.getByLabelText(NEW_PASSWORD_FIELD), { target: { value: newPassword } });
  fireEvent.change(screen.getByLabelText(CONFIRM_FIELD), { target: { value: confirmPassword } });
  fireEvent.click(screen.getByRole('button'));
}

describe('SetPasswordPage [QE-73]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(activateAccount).mockResolvedValue(undefined);
    vi.mocked(resetPassword).mockResolvedValue(undefined);
  });

  it('refuses a link without a token and sends nothing', async () => {
    renderPage('/set-password?purpose=ACTIVATION');

    expect(await screen.findByRole('alert')).toHaveTextContent(INVALID_LINK_MESSAGE);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(activateAccount).not.toHaveBeenCalled();
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('refuses a link whose purpose is unknown', async () => {
    renderPage(`/set-password?token=${TOKEN}&purpose=SOMETHING_ELSE`);

    expect(await screen.findByRole('alert')).toHaveTextContent(INVALID_LINK_MESSAGE);
    expect(activateAccount).not.toHaveBeenCalled();
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('checks the length of the new password and the confirmation before sending', async () => {
    renderPage(RESET_LINK);

    fillAndSubmit('ngan', 'ngan');

    expect(await screen.findByText(TOO_SHORT_MESSAGE)).toBeInTheDocument();
    expect(resetPassword).not.toHaveBeenCalled();

    fillAndSubmit(NEW_PASSWORD, `${NEW_PASSWORD}-khac`);

    expect(await screen.findByText(MISMATCH_MESSAGE)).toBeInTheDocument();
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('rejects a password longer than the contract allows before sending', async () => {
    renderPage(RESET_LINK);

    const tooLong = 'a'.repeat(PASSWORD_MAX_LENGTH + 1);
    fillAndSubmit(tooLong, tooLong);

    expect(await screen.findByText(TOO_LONG_MESSAGE)).toBeInTheDocument();
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('activates the account with the token carried by the link and never prints the token', async () => {
    renderPage(ACTIVATION_LINK);

    fillAndSubmit(NEW_PASSWORD, NEW_PASSWORD);

    await waitFor(() => expect(activateAccount).toHaveBeenCalledWith(TOKEN, NEW_PASSWORD));
    expect(resetPassword).not.toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent(ACTIVATION_DONE_MESSAGE);
    expect(screen.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute('href', '/login');
    expect(document.body.textContent).not.toContain(TOKEN);
  });

  it('resets the password when the link is for a password reset', async () => {
    renderPage(RESET_LINK);

    fillAndSubmit(NEW_PASSWORD, NEW_PASSWORD);

    await waitFor(() => expect(resetPassword).toHaveBeenCalledWith(TOKEN, NEW_PASSWORD));
    expect(activateAccount).not.toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent(RESET_DONE_MESSAGE);
  });

  it('keeps the link usable when the server rejects the password', async () => {
    vi.mocked(resetPassword).mockRejectedValue(
      new ApiErrorException(HTTP_BAD_REQUEST, {
        code: 'VALIDATION_FAILED',
        message: 'Mật khẩu quá yếu.',
        details: { fields: { newPassword: 'Mật khẩu quá yếu. Hãy chọn mật khẩu khác.' } },
      })
    );
    renderPage(RESET_LINK);

    fillAndSubmit(NEW_PASSWORD, NEW_PASSWORD);

    expect(await screen.findByText('Mật khẩu quá yếu. Hãy chọn mật khẩu khác.')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button')).toBeEnabled();
  });

  it('explains when the link can no longer be used and points to a new link for a password reset', async () => {
    vi.mocked(resetPassword).mockRejectedValue(
      new ApiErrorException(HTTP_BAD_REQUEST, { code: 'VALIDATION_FAILED', message: LINK_NOT_USABLE_MESSAGE })
    );
    renderPage(RESET_LINK);

    fillAndSubmit(NEW_PASSWORD, NEW_PASSWORD);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(LINK_NOT_USABLE_MESSAGE);
    expect(alert).toHaveTextContent(`${RESET_HINT} Quên mật khẩu.`);
    expect(screen.getByRole('link', { name: 'Quên mật khẩu' })).toHaveAttribute('href', '/forgot-password');
    // Liên kết đã chết thì không còn gì để thử lại trên trang này.
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Quay lại đăng nhập' })).toHaveAttribute('href', '/login');
  });

  it('tells an activation holder to ask the administrator when the link can no longer be used', async () => {
    vi.mocked(activateAccount).mockRejectedValue(
      new ApiErrorException(HTTP_BAD_REQUEST, { code: 'VALIDATION_FAILED', message: LINK_NOT_USABLE_MESSAGE })
    );
    renderPage(ACTIVATION_LINK);

    fillAndSubmit(NEW_PASSWORD, NEW_PASSWORD);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(LINK_NOT_USABLE_MESSAGE);
    expect(alert).toHaveTextContent(ACTIVATION_HINT);
    expect(screen.queryByRole('link', { name: 'Quên mật khẩu' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('reports a connection failure and keeps the form', async () => {
    vi.mocked(activateAccount).mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage(ACTIVATION_LINK);

    fillAndSubmit(NEW_PASSWORD, NEW_PASSWORD);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(NETWORK_MESSAGE);
    // Lỗi mạng không nói gì về liên kết: liên kết còn dùng được, xin liên kết mới sẽ làm nó mất hiệu lực.
    expect(alert).not.toHaveTextContent(ACTIVATION_HINT);
    expect(screen.getByRole('button')).toBeEnabled();
  });

  it('keeps the form and says nothing about the link when the server fails for another reason', async () => {
    vi.mocked(resetPassword).mockRejectedValue(
      new ApiErrorException(HTTP_SERVICE_UNAVAILABLE, { code: 'UNKNOWN_ERROR', message: SERVER_FAILURE_MESSAGE })
    );
    renderPage(RESET_LINK);

    fillAndSubmit(NEW_PASSWORD, NEW_PASSWORD);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(SERVER_FAILURE_MESSAGE);
    expect(alert).not.toHaveTextContent(RESET_HINT);
    expect(screen.getByRole('button')).toBeEnabled();
  });
});
