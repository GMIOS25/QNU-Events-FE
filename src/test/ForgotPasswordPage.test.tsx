import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { forgotPassword } from '../api/auth';
import { ApiErrorException } from '../api/client';

vi.mock('../api/auth', () => ({
  forgotPassword: vi.fn(),
}));

const EMAIL = 'sv001@st.qnu.edu.vn';
const EMAIL_REQUIRED_MESSAGE = 'Vui lòng nhập email.';
const EMAIL_FORMAT_MESSAGE = 'Email chưa đúng định dạng.';
const HTTP_BAD_REQUEST = 400;
const SERVER_MESSAGE =
  'Nếu email khớp với một tài khoản đang hoạt động, hệ thống đã gửi liên kết đặt lại mật khẩu.';
const NETWORK_MESSAGE = 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng.';

function renderPage(): ReturnType<typeof render> {
  return render(
    <MemoryRouter>
      <ForgotPasswordPage />
    </MemoryRouter>
  );
}

// Mỗi test tự đợi kết quả (thông báo, lỗi) sau khi gửi; form có thể được thay bằng thông báo thành công.
function submitEmail(email: string): void {
  fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi liên kết' }));
}

describe('ForgotPasswordPage [QE-73]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(forgotPassword).mockResolvedValue({ message: SERVER_MESSAGE });
  });

  it('asks for an email before sending anything', async () => {
    renderPage();

    submitEmail('   ');

    expect(await screen.findByText(EMAIL_REQUIRED_MESSAGE)).toBeInTheDocument();
    expect(forgotPassword).not.toHaveBeenCalled();
  });

  it('rejects an email that is not well-formed', async () => {
    renderPage();

    submitEmail('sv001');

    expect(await screen.findByText(EMAIL_FORMAT_MESSAGE)).toBeInTheDocument();
    expect(forgotPassword).not.toHaveBeenCalled();
  });

  it('sends the trimmed email and shows the server message word for word', async () => {
    renderPage();

    submitEmail(`  ${EMAIL}  `);

    await waitFor(() => expect(forgotPassword).toHaveBeenCalledWith(EMAIL));
    expect(await screen.findByRole('status')).toHaveTextContent(SERVER_MESSAGE);
    expect(screen.queryByRole('button', { name: 'Gửi liên kết' })).not.toBeInTheDocument();
  });

  it('shows the server message for the email field under the field', async () => {
    vi.mocked(forgotPassword).mockRejectedValue(
      new ApiErrorException(HTTP_BAD_REQUEST, {
        code: 'VALIDATION_FAILED',
        message: 'Email không hợp lệ.',
        details: { fields: { email: 'Email phải là thư của nhà trường.' } },
      })
    );
    renderPage();

    submitEmail(EMAIL);

    expect(await screen.findByText('Email phải là thư của nhà trường.')).toBeInTheDocument();
    // Lỗi thuộc về ô nhập, không phải banner của cả biểu mẫu.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('reports a connection failure without sending the form again on its own', async () => {
    vi.mocked(forgotPassword).mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();

    submitEmail(EMAIL);

    expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK_MESSAGE);
    expect(forgotPassword).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Gửi liên kết' })).toBeEnabled();
  });

  it('always offers the way back to the login page', async () => {
    renderPage();
    submitEmail(EMAIL);
    await screen.findByRole('status');

    const back = screen.getByRole('link', { name: 'Quay lại đăng nhập' });

    expect(back).toHaveAttribute('href', '/login');
  });
});
