import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../components/Toast';
import { AdminUsersPage } from '../features/admin/AdminUsersPage';
import * as adminApi from '../api/admin';
import { ApiErrorException } from '../api/client';
import type { AdminCredentialLinkResponse, AdminUser, AdminUserPage } from '../features/admin/types';

vi.mock('../api/admin', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/admin')>();
  return {
    ...actual,
    fetchAdminUnits: vi.fn(),
    fetchAdminUsers: vi.fn(),
    grantUserRole: vi.fn(),
    lockUser: vi.fn(),
    revokeUserRole: vi.fn(),
    unlockUser: vi.fn(),
    issueActivationLink: vi.fn(),
    issueResetLink: vi.fn(),
  };
});

const session = vi.hoisted(() => ({ userId: 'admin-1' }));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: session.userId, roles: ['SYSTEM_ADMIN'] } }),
}));

const HTTP_BAD_REQUEST = 400;
const HTTP_CONFLICT = 409;
const HTTP_SERVER_ERROR = 500;
const NEUTRAL_FAILURE_MESSAGE = 'Không phát được liên kết. Vui lòng thử lại.';
const UNKNOWN_REFUSAL_MESSAGE = 'Yêu cầu trùng với một yêu cầu đang xử lý.';
const FIRST_PAGE = 0;
const PAGE_SIZE = 20;
const SINGLE_PAGE = 1;
const TABLE_NAME = 'Danh sách tài khoản';
const HEADER_ROWS = 1;
const STUDENT_ROW = 0;
const OWNER_ROW = 1;
const ISSUE_BUTTON = 'Phát liên kết';
const CONFIRM_BUTTON = 'Phát liên kết';
const CANCEL_BUTTON = 'Hủy';
const CLOSE_BUTTON = 'Đóng';
const ACTIVATION_CHOICE = 'Kích hoạt tài khoản';
const RESET_CHOICE = 'Đặt lại mật khẩu';
const LINK = 'http://localhost:5173/set-password?token=abc&purpose=ACTIVATION';
const EXPIRY_TEXT = 'Hiệu lực tới 07:30:00 20/12/2026';
const EMAIL_NOTE = 'Liên kết cũng đã được gửi tới sv001@st.qnu.edu.vn.';
const NO_EMAIL_NOTE = 'Tài khoản không có email nên liên kết chỉ hiện ở đây.';
const ALREADY_SET_MESSAGE = 'Tài khoản này đã có mật khẩu nên không phát được liên kết kích hoạt.';

const account = (overrides: Partial<AdminUser> = {}): AdminUser => ({
  id: 'sv-1',
  loginId: 'sv001',
  fullName: 'Trần Sinh Viên 1',
  studentCode: '4901040001',
  email: 'sv001@st.qnu.edu.vn',
  classId: 'cls-1',
  className: 'K49 Công nghệ thông tin 1',
  roles: ['STUDENT'],
  status: 'ACTIVE',
  unitId: null,
  unitName: null,
  updatedAt: '2026-12-18T01:00:00Z',
  lastChange: null,
  ...overrides,
});

const studentAccount = account();
const lockedAccount = account({
  id: 'owner-1',
  loginId: 'owner01',
  fullName: 'Chủ sự kiện 1',
  studentCode: null,
  roles: ['EVENT_OWNER', 'STUDENT'],
  status: 'LOCKED',
});

const accounts = [studentAccount, lockedAccount];

const activationLink: AdminCredentialLinkResponse = {
  userId: 'sv-1',
  purpose: 'ACTIVATION',
  link: LINK,
  expiresAt: '2026-12-20T00:30:00Z',
  email: 'sv001@st.qnu.edu.vn',
};

function renderPage(): ReturnType<typeof render> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter>
          <AdminUsersPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

// Thứ tự của dòng trong phần thân bảng, không tính dòng tiêu đề.
function row(bodyIndex: number): HTMLElement {
  return within(screen.getByRole('table', { name: TABLE_NAME })).getAllByRole('row')[bodyIndex + HEADER_ROWS];
}

function shownLink(): Promise<HTMLInputElement> {
  return within(dialog()).findByDisplayValue(LINK) as Promise<HTMLInputElement>;
}

function dialog(): HTMLElement {
  return screen.getByRole('dialog');
}

function dialogButton(name: string): HTMLElement {
  return within(dialog()).getByRole('button', { name });
}

describe('AdminUsersPage: phát liên kết [QE-73]', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    const page: AdminUserPage = { content: accounts, totalElements: accounts.length, totalPages: SINGLE_PAGE, size: PAGE_SIZE, number: FIRST_PAGE };
    vi.mocked(adminApi.fetchAdminUsers).mockResolvedValue(page);
    vi.mocked(adminApi.issueActivationLink).mockResolvedValue(activationLink);
  });

  // jsdom không có clipboard: trả lại như cũ để các test khác không kế thừa bản giả.
  afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
  });

  it('offers "Phát liên kết" on active rows and hides it on locked rows', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    expect(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON })).toBeInTheDocument();
    expect(within(row(OWNER_ROW)).queryByRole('button', { name: ISSUE_BUTTON })).not.toBeInTheDocument();
  });

  it('asks which kind of link to issue and sends nothing before a choice', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));

    expect(dialog()).toHaveTextContent('Phát liên kết cho Trần Sinh Viên 1');
    expect(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE })).toBeInTheDocument();
    expect(within(dialog()).getByRole('radio', { name: RESET_CHOICE })).toBeInTheDocument();
    expect(dialogButton(CONFIRM_BUTTON)).toBeDisabled();
    expect(adminApi.issueActivationLink).not.toHaveBeenCalled();
    expect(adminApi.issueResetLink).not.toHaveBeenCalled();
  });

  it('issues an activation link and shows it once with its expiry and the email note', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));

    await waitFor(() => expect(adminApi.issueActivationLink).toHaveBeenCalledTimes(1));
    expect(vi.mocked(adminApi.issueActivationLink).mock.calls[0][0]).toBe('sv-1');
    expect(adminApi.issueResetLink).not.toHaveBeenCalled();
    const shown = await within(dialog()).findByDisplayValue(LINK);
    expect(shown).toHaveAttribute('readonly');
    expect(dialog()).toHaveTextContent(EXPIRY_TEXT);
    expect(dialog()).toHaveTextContent(EMAIL_NOTE);
  });

  it('issues a password reset link when that kind is chosen', async () => {
    vi.mocked(adminApi.issueResetLink).mockResolvedValue({ ...activationLink, purpose: 'PASSWORD_RESET' });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: RESET_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));

    await waitFor(() => expect(adminApi.issueResetLink).toHaveBeenCalledWith('sv-1'));
    expect(adminApi.issueActivationLink).not.toHaveBeenCalled();
  });

  it('says the link is only shown here when the account has no email', async () => {
    vi.mocked(adminApi.issueActivationLink).mockResolvedValue({ ...activationLink, email: null });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));

    expect(await within(dialog()).findByText(NO_EMAIL_NOTE)).toBeInTheDocument();
    expect(within(dialog()).queryByText(EMAIL_NOTE)).not.toBeInTheDocument();
  });

  it('copies the link for the administrator', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));
    await within(dialog()).findByDisplayValue(LINK);

    fireEvent.click(dialogButton('Sao chép'));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LINK));
    expect(await within(dialog()).findByText('Đã sao chép')).toBeInTheDocument();
  });

  it('shows the server message when the link cannot be issued and lets the administrator go back', async () => {
    vi.mocked(adminApi.issueActivationLink).mockRejectedValue(
      new ApiErrorException(HTTP_BAD_REQUEST, {
        code: 'VALIDATION_FAILED',
        message: ALREADY_SET_MESSAGE,
        details: { reason: 'PASSWORD_ALREADY_SET' },
      })
    );
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(ALREADY_SET_MESSAGE);
    expect(within(dialog()).queryByDisplayValue(LINK)).not.toBeInTheDocument();

    fireEvent.click(dialogButton('Chọn lại'));

    expect(within(dialog()).queryByRole('alert')).not.toBeInTheDocument();
    expect(dialogButton(CONFIRM_BUTTON)).toBeDisabled();
  });

  it('closes on Escape without sending anything and returns focus to the button that opened it', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });
    const opener = within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON });
    opener.focus();
    fireEvent.click(opener);
    expect(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE })).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(adminApi.issueActivationLink).not.toHaveBeenCalled();
    expect(opener).toHaveFocus();
  });

  it('closes the result with "Đóng"', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));
    await within(dialog()).findByDisplayValue(LINK);

    fireEvent.click(dialogButton(CLOSE_BUTTON));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps the dialog open while the link is being issued', async () => {
    let finishIssue: (link: AdminCredentialLinkResponse) => void = () => undefined;
    vi.mocked(adminApi.issueActivationLink).mockReturnValue(
      new Promise((resolve) => {
        finishIssue = resolve;
      })
    );
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));
    await waitFor(() => expect(adminApi.issueActivationLink).toHaveBeenCalledTimes(1));

    // Đang gửi thì không có cách nào đóng hộp thoại và làm mất liên kết một lần này.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(dialog()).toBeInTheDocument();
    expect(dialogButton(CANCEL_BUTTON)).toBeDisabled();
    fireEvent.click(dialog());

    expect(dialog()).toBeInTheDocument();

    await act(async () => {
      finishIssue(activationLink);
    });

    expect(await within(dialog()).findByDisplayValue(LINK)).toBeInTheDocument();
  });

  it('does not let a backdrop click close the result, because the link is shown only once', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));
    await within(dialog()).findByDisplayValue(LINK);

    fireEvent.click(dialog());

    expect(dialog()).toBeInTheDocument();
    expect(await within(dialog()).findByDisplayValue(LINK)).toBeInTheDocument();
  });

  it('closes on "Hủy" without sending anything and returns focus to the button that opened it', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });
    const opener = within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON });
    fireEvent.click(opener);

    fireEvent.click(dialogButton(CANCEL_BUTTON));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(adminApi.issueActivationLink).not.toHaveBeenCalled();
    expect(adminApi.issueResetLink).not.toHaveBeenCalled();
    expect(opener).toHaveFocus();
  });

  it('closes when the backdrop is clicked before a link is issued', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });
    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));

    fireEvent.click(dialog());

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(adminApi.issueActivationLink).not.toHaveBeenCalled();
  });

  it('reports a connection failure with a neutral message', async () => {
    vi.mocked(adminApi.issueActivationLink).mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(NEUTRAL_FAILURE_MESSAGE);
  });

  it('says the neutral message when the server sends none', async () => {
    vi.mocked(adminApi.issueActivationLink).mockRejectedValue(
      new ApiErrorException(HTTP_SERVER_ERROR, { code: 'INTERNAL_ERROR', message: '' })
    );
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(NEUTRAL_FAILURE_MESSAGE);
  });

  it('does not reword a refusal it does not know', async () => {
    // Mã lỗi 409 này chỉ có ở màn phân công lớp; ở đây phải hiện đúng câu server gửi.
    vi.mocked(adminApi.issueActivationLink).mockRejectedValue(
      new ApiErrorException(HTTP_CONFLICT, {
        code: 'VERSION_CONFLICT',
        message: UNKNOWN_REFUSAL_MESSAGE,
      })
    );
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));

    const alert = await within(dialog()).findByRole('alert');
    expect(alert).toHaveTextContent(UNKNOWN_REFUSAL_MESSAGE);
    expect(alert).not.toHaveTextContent('phân công còn hiệu lực với lớp');
  });

  it('does not let Escape close the result, because the link is shown only once', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));
    await within(dialog()).findByDisplayValue(LINK);

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(dialog()).toBeInTheDocument();
  });

  it('moves focus to the issued link and selects it', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));
    const shown = await shownLink();

    await waitFor(() => expect(shown).toHaveFocus());
    expect(shown.selectionStart).toBe(0);
    expect(shown.selectionEnd).toBe(LINK.length);
  });

  it('selects the link when the browser refuses clipboard access', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('NotAllowed'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(within(row(STUDENT_ROW)).getByRole('button', { name: ISSUE_BUTTON }));
    fireEvent.click(within(dialog()).getByRole('radio', { name: ACTIVATION_CHOICE }));
    fireEvent.click(dialogButton(CONFIRM_BUTTON));
    const shown = await shownLink();
    const copyButton = dialogButton('Sao chép');
    copyButton.focus();

    fireEvent.click(copyButton);

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LINK));
    await waitFor(() => expect(shown).toHaveFocus());
    expect(within(dialog()).queryByText('Đã sao chép')).not.toBeInTheDocument();
  });
});
