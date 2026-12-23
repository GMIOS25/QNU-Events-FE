import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../components/Toast';
import { AdminUsersPage } from '../features/admin/AdminUsersPage';
import * as adminApi from '../api/admin';
import { ApiErrorException } from '../api/client';
import type { AdminUser, AdminUserPage, AdminUserQuery } from '../features/admin/types';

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
  };
});

const session = vi.hoisted(() => ({ userId: 'admin-1' }));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: session.userId, roles: ['SYSTEM_ADMIN'] } }),
}));

const ADMIN_ID = session.userId;
const FIRST_PAGE = 0;
const SECOND_PAGE = 1;
const CALLS_AFTER_PAGING = 2;
const CALLS_AFTER_SEARCH = 3;
const THIRD_CALL = 2;
const PAGE_SIZE = 20;
const HTTP_SERVER_ERROR = 500;
const FIRST_PAGE_NUMBER = 1;
const SECOND_PAGE_NUMBER = 2;
const TOTAL_PAGES = 4;
const TOTAL_ELEMENTS = 61;
const TWO_PAGES = 2;
const ROWS_ON_FIRST_OF_TWO_PAGES = 21;
const ROWS_LEFT_ON_LAST_PAGE = 2;
const SINGLE_PAGE = 1;
const HEADER_ROWS = 1;
const ADMIN_ROW = 0;
const STUDENT_ROW = 1;
const OWNER_ROW = 2;
const TABLE_NAME = 'Danh sách tài khoản';
const PAGE_INFO_PART = 'tài khoản · Trang';
const EMPTY_CELL = '—';
const ACCOUNT_COLUMN = 0;
const ROLES_COLUMN = 2;
const LAST_CHANGE_COLUMN = 4;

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

const adminAccount = account({
  id: ADMIN_ID,
  loginId: 'admin01',
  fullName: 'Quản trị viên 1',
  studentCode: null,
  email: 'admin01@qnu.edu.vn',
  classId: null,
  className: null,
  roles: ['SYSTEM_ADMIN'],
});

const studentAccount = account({
  lastChange: {
    action: 'GRANT_ROLE',
    at: '2026-12-18T01:00:00Z',
    actorId: ADMIN_ID,
    actorLoginId: 'admin01',
    actorFullName: 'Quản trị viên 1',
  },
});

const ownerAccount = account({
  id: 'owner-1',
  loginId: 'owner01',
  fullName: 'Chủ sự kiện 1',
  studentCode: null,
  email: 'owner01@qnu.edu.vn',
  classId: null,
  className: null,
  roles: ['EVENT_OWNER', 'STUDENT'],
  status: 'LOCKED',
  unitId: 'unit-1',
  unitName: 'Khoa Công nghệ thông tin',
  lastChange: {
    action: 'LOCK',
    at: '2026-12-17T02:30:00Z',
    actorId: ADMIN_ID,
    actorLoginId: 'admin01',
    actorFullName: 'Quản trị viên 1',
  },
});

const accounts = [adminAccount, studentAccount, ownerAccount];

function pageOf(content: AdminUser[], overrides: Partial<AdminUserPage> = {}): AdminUserPage {
  return {
    content,
    totalElements: content.length,
    totalPages: SINGLE_PAGE,
    size: PAGE_SIZE,
    number: FIRST_PAGE,
    ...overrides,
  };
}

// Mỗi lần được hỏi, server trả đúng trang được yêu cầu trong danh sách bốn trang.
function stubFourPages(): void {
  vi.mocked(adminApi.fetchAdminUsers).mockImplementation(async (query) =>
    pageOf(accounts, {
      number: query.page,
      totalElements: TOTAL_ELEMENTS,
      totalPages: TOTAL_PAGES,
    })
  );
}

function listCalls(): AdminUserQuery[] {
  return vi.mocked(adminApi.fetchAdminUsers).mock.calls.map((call) => call[0]);
}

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

function rows(): HTMLElement[] {
  return within(screen.getByRole('table', { name: TABLE_NAME })).getAllByRole('row');
}

function dataRow(index: number): HTMLElement {
  return rows()[index + HEADER_ROWS];
}

function cell(row: HTMLElement, column: number): HTMLElement {
  return within(row).getAllByRole('cell')[column];
}

function lastChangeText(row: HTMLElement): string {
  return cell(row, LAST_CHANGE_COLUMN).textContent ?? '';
}

// Dòng "N tài khoản · Trang i / t" nằm trong một đoạn văn riêng dưới bảng.
function pageInfo(): string | null {
  return (
    screen.getByText(
      (_, element) => element?.tagName === 'P' && Boolean(element.textContent?.includes(PAGE_INFO_PART))
    ).textContent ?? null
  );
}

const HTTP_FORBIDDEN = 403;
const REVOKED_SESSIONS = 2;
const CALLS_AFTER_ACTION = 2;
const SECOND_ADMIN_ROW = 3;
const UNIT_CALLS_AFTER_RETRY = 2;
const REASON = 'Điều chỉnh lại phân công';
const UNIT_ONE = { id: 'unit-1', code: 'K_CNTT', name: 'Khoa Công nghệ thông tin' };
const UNIT_TWO = { id: 'unit-2', code: 'K_KT', name: 'Khoa Kinh tế' };
const UNITS = [UNIT_ONE, UNIT_TWO];
const UNIT_OPTION_PREFIX = 'Chọn đơn vị…';
const UNIT_LABEL_SEPARATOR = ' — ';
const UNITS_LOAD_ERROR_MESSAGE = 'Không tải được danh sách đơn vị.';
const UNITS_EMPTY_MESSAGE =
  'Chưa có khoa/đơn vị nào. Hãy nhập dữ liệu khoa/đơn vị ở màn Nhập dữ liệu trước.';
const ACTION_FAILED_MESSAGE = 'Không thực hiện được thao tác.';
const LOADING_TEXT = 'Đang tải danh sách tài khoản...';
const TOTAL_ON_TWO_PAGES = 4;
const secondAdminAccount = account({
  id: 'admin-2',
  loginId: 'admin02',
  fullName: 'Quản trị viên 2',
  studentCode: null,
  email: 'admin02@qnu.edu.vn',
  classId: null,
  className: null,
  roles: ['STUDENT', 'SYSTEM_ADMIN'],
});

function dialog(): HTMLElement {
  return screen.getByRole('dialog');
}

function dialogButton(name: string): HTMLElement {
  return within(dialog()).getByRole('button', { name });
}

function openAction(row: number, buttonName: string): void {
  fireEvent.click(within(dataRow(row)).getByRole('button', { name: buttonName }));
}

function hasText(part: string): boolean {
  return screen.queryAllByText((content) => content.includes(part)).length > 0;
}

describe('AdminUsersPage: cấp, gỡ vai trò, khóa và mở khóa', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(adminApi.fetchAdminUsers).mockResolvedValue(pageOf(accounts));
    vi.mocked(adminApi.fetchAdminUnits).mockResolvedValue(UNITS);
  });

  it('offers only the roles the account does not have yet', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Cấp vai trò');

    expect(within(dialog()).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Chọn vai trò…',
      'Ban cán sự',
      'Cố vấn học tập',
      'Ban tổ chức',
      'Quản trị hệ thống',
    ]);
  });

  it('grants a role with the reason, reloads the list and reports the revoked sessions', async () => {
    vi.mocked(adminApi.grantUserRole).mockResolvedValue({
      user: { ...studentAccount, roles: ['CVHT', 'STUDENT'] },
      changed: true,
      revokedSessions: REVOKED_SESSIONS,
    });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Cấp vai trò');
    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'CVHT' },
    });
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: `  ${REASON}  ` },
    });
    fireEvent.click(dialogButton('Cấp vai trò'));

    await waitFor(() =>
      expect(adminApi.grantUserRole).toHaveBeenCalledWith('sv-1', { role: 'CVHT', reason: REASON })
    );
    expect(
      await screen.findByText(
        `Đã cấp vai trò Cố vấn học tập cho Trần Sinh Viên 1. Đã thu hồi ${REVOKED_SESSIONS} phiên.`
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(listCalls()).toHaveLength(CALLS_AFTER_ACTION);
  });

  it('keeps the confirm button off until both a role and a reason are given', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Cấp vai trò');
    const confirm = (): HTMLElement => dialogButton('Cấp vai trò');
    expect(confirm()).toBeDisabled();
    // Chỉ "Ban tổ chức" mới cần đơn vị, nên các vai trò khác không hỏi danh sách đơn vị.
    expect(adminApi.fetchAdminUnits).not.toHaveBeenCalled();

    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'CVHT' },
    });
    expect(confirm()).toBeDisabled();
    expect(adminApi.fetchAdminUnits).not.toHaveBeenCalled();

    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: '   ' },
    });
    expect(confirm()).toBeDisabled();

    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    expect(confirm()).toBeEnabled();
  });

  it('warns the signed-in admin that they will be signed out when changing their own roles', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(ADMIN_ROW, 'Cấp vai trò');

    expect(within(dialog()).getByText((content) => content.includes('của chính mình'))).toBeInTheDocument();
    expect(hasText('người dùng phải đăng nhập lại')).toBe(false);
  });

  it('keeps the general warning for the account of someone else', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Cấp vai trò');

    expect(hasText('của chính mình')).toBe(false);
    expect(
      within(dialog()).getByText((content) => content.includes('người dùng phải đăng nhập lại'))
    ).toBeInTheDocument();
  });

  it('marks the role, the unit and the reason as required for assistive technology', async () => {
    vi.mocked(adminApi.fetchAdminUnits).mockResolvedValue([UNIT_ONE]);
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Cấp vai trò');
    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'EVENT_OWNER' },
    });

    expect(within(dialog()).getByRole('combobox', { name: 'Vai trò' })).toBeRequired();
    expect(await within(dialog()).findByRole('combobox', { name: 'Đơn vị' })).toBeRequired();
    expect(within(dialog()).getByRole('textbox', { name: 'Lý do' })).toBeRequired();
  });

  it('counts the reason the way the browser enforces its limit, spaces included', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Khóa');
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: '  lý do  ' },
    });

    expect(within(dialog()).getByText('9/500')).toBeInTheDocument();
  });

  it('loads the unit list only for "Ban tổ chức" and offers each unit as "code — name"', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Cấp vai trò');
    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'EVENT_OWNER' },
    });

    const unitSelect = await within(dialog()).findByRole('combobox', { name: 'Đơn vị' });
    expect(within(unitSelect).getAllByRole('option').map((option) => option.textContent)).toEqual([
      UNIT_OPTION_PREFIX,
      `${UNIT_ONE.code}${UNIT_LABEL_SEPARATOR}${UNIT_ONE.name}`,
      `${UNIT_TWO.code}${UNIT_LABEL_SEPARATOR}${UNIT_TWO.name}`,
    ]);
    expect(adminApi.fetchAdminUnits).toHaveBeenCalledTimes(1);
    expect(within(dialog()).queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    // Đã có danh sách đơn vị nhưng chưa chọn đơn vị nào: vẫn chưa được xác nhận.
    expect(dialogButton('Cấp vai trò')).toBeDisabled();

    fireEvent.change(unitSelect, { target: { value: UNIT_TWO.id } });

    expect(dialogButton('Cấp vai trò')).toBeEnabled();
  });

  it('sends the chosen unit once the unit list is available', async () => {
    vi.mocked(adminApi.fetchAdminUnits).mockResolvedValue(UNITS);
    vi.mocked(adminApi.grantUserRole).mockResolvedValue({
      user: studentAccount,
      changed: true,
      revokedSessions: 0,
    });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Cấp vai trò');
    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'EVENT_OWNER' },
    });
    fireEvent.change(await within(dialog()).findByRole('combobox', { name: 'Đơn vị' }), {
      target: { value: 'unit-2' },
    });
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    fireEvent.click(dialogButton('Cấp vai trò'));

    await waitFor(() =>
      expect(adminApi.grantUserRole).toHaveBeenCalledWith('sv-1', {
        role: 'EVENT_OWNER',
        unitId: 'unit-2',
        reason: REASON,
      })
    );
    expect(
      await screen.findByText('Đã cấp vai trò Ban tổ chức cho Trần Sinh Viên 1.')
    ).toBeInTheDocument();
    expect(hasText('Đã thu hồi')).toBe(false);
  });

  it('drops the chosen unit when the role is switched away from "Ban tổ chức"', async () => {
    vi.mocked(adminApi.fetchAdminUnits).mockResolvedValue(UNITS);
    vi.mocked(adminApi.grantUserRole).mockResolvedValue({
      user: studentAccount,
      changed: true,
      revokedSessions: 0,
    });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Cấp vai trò');
    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'EVENT_OWNER' },
    });
    fireEvent.change(await within(dialog()).findByRole('combobox', { name: 'Đơn vị' }), {
      target: { value: 'unit-2' },
    });
    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'CVHT' },
    });
    expect(within(dialog()).queryByRole('combobox', { name: 'Đơn vị' })).not.toBeInTheDocument();
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    fireEvent.click(dialogButton('Cấp vai trò'));

    await waitFor(() =>
      expect(adminApi.grantUserRole).toHaveBeenCalledWith('sv-1', { role: 'CVHT', reason: REASON })
    );
  });

  it('offers only the roles the account has when revoking, and sends the reason', async () => {
    vi.mocked(adminApi.revokeUserRole).mockResolvedValue({
      user: { ...ownerAccount, roles: ['STUDENT'] },
      changed: true,
      revokedSessions: REVOKED_SESSIONS,
    });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(OWNER_ROW, 'Gỡ vai trò');
    expect(within(dialog()).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Chọn vai trò…',
      'Ban tổ chức',
      'Sinh viên',
    ]);
    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'EVENT_OWNER' },
    });
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    fireEvent.click(dialogButton('Gỡ vai trò'));

    await waitFor(() =>
      expect(adminApi.revokeUserRole).toHaveBeenCalledWith('owner-1', {
        role: 'EVENT_OWNER',
        reason: REASON,
      })
    );
    expect(
      await screen.findByText(
        `Đã gỡ vai trò Ban tổ chức của Chủ sự kiện 1. Đã thu hồi ${REVOKED_SESSIONS} phiên.`
      )
    ).toBeInTheDocument();
  });

  it('warns before locking that every session of the account is revoked', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Khóa');

    expect(within(dialog()).getByText((content) => content.includes('mọi phiên đăng nhập'))).toBeInTheDocument();
    expect(hasText('Đã thu hồi')).toBe(false);
  });

  it('locks an account with the reason and reports the revoked sessions', async () => {
    vi.mocked(adminApi.lockUser).mockResolvedValue({
      user: { ...studentAccount, status: 'LOCKED' },
      changed: true,
      revokedSessions: REVOKED_SESSIONS,
    });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Khóa');
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    fireEvent.click(dialogButton('Khóa tài khoản'));

    await waitFor(() => expect(adminApi.lockUser).toHaveBeenCalledWith('sv-1', { reason: REASON }));
    expect(
      await screen.findByText(
        `Đã khóa tài khoản Trần Sinh Viên 1. Đã thu hồi ${REVOKED_SESSIONS} phiên.`
      )
    ).toBeInTheDocument();
  });

  it('unlocks an account with the reason and does not mention revoked sessions', async () => {
    vi.mocked(adminApi.unlockUser).mockResolvedValue({
      user: { ...ownerAccount, status: 'ACTIVE' },
      changed: true,
      revokedSessions: 0,
    });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(OWNER_ROW, 'Mở khóa');
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    fireEvent.click(dialogButton('Mở khóa tài khoản'));

    await waitFor(() =>
      expect(adminApi.unlockUser).toHaveBeenCalledWith('owner-1', { reason: REASON })
    );
    expect(await screen.findByText('Đã mở khóa tài khoản Chủ sự kiện 1.')).toBeInTheDocument();
    expect(hasText('Đã thu hồi')).toBe(false);
  });

  it('says that nothing changed when the account was already in that state', async () => {
    vi.mocked(adminApi.lockUser).mockResolvedValue({
      user: { ...studentAccount, status: 'LOCKED' },
      changed: false,
      revokedSessions: 0,
    });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Khóa');
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    fireEvent.click(dialogButton('Khóa tài khoản'));

    expect(
      await screen.findByText('Không có thay đổi: Trần Sinh Viên 1 đã bị khóa trước đó.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(hasText('Đã thu hồi')).toBe(false);
  });

  it('shows the server message and stays open when the server refuses', async () => {
    const refusal = 'Không thể gỡ vai trò Quản trị hệ thống của admin cuối cùng.';
    vi.mocked(adminApi.fetchAdminUsers).mockResolvedValue(pageOf([...accounts, secondAdminAccount]));
    vi.mocked(adminApi.revokeUserRole).mockRejectedValue(
      new ApiErrorException(HTTP_FORBIDDEN, { code: 'FORBIDDEN', message: refusal })
    );
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(SECOND_ADMIN_ROW, 'Gỡ vai trò');
    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'SYSTEM_ADMIN' },
    });
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    fireEvent.click(dialogButton('Gỡ vai trò'));

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(refusal);
    expect(within(dialog()).getByRole('textbox', { name: 'Lý do' })).toHaveValue(REASON);
    expect(hasText('Đã gỡ vai trò')).toBe(false);
  });

  it('closes on Escape and on a click outside the panel, without sending anything', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Khóa');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    openAction(STUDENT_ROW, 'Khóa');
    fireEvent.click(dialog());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    openAction(STUDENT_ROW, 'Khóa');
    fireEvent.click(within(dialog()).getByRole('textbox', { name: 'Lý do' }));
    expect(dialog()).toBeInTheDocument();
    expect(adminApi.lockUser).not.toHaveBeenCalled();
  });

  it('moves focus into the dialog, keeps it there and returns it to the button that opened it', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    const opener = within(dataRow(STUDENT_ROW)).getByRole('button', { name: 'Cấp vai trò' });
    opener.focus();
    fireEvent.click(opener);
    const roleSelect = within(dialog()).getByRole('combobox', { name: 'Vai trò' });
    expect(roleSelect).toHaveFocus();

    fireEvent.change(roleSelect, { target: { value: 'CVHT' } });
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    const confirm = dialogButton('Cấp vai trò');
    confirm.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(roleSelect).toHaveFocus();
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(confirm).toHaveFocus();

    fireEvent.click(dialogButton('Hủy'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('offers a retry when the unit list fails to load, then lets the unit be chosen', async () => {
    const unit = UNIT_ONE;
    vi.mocked(adminApi.fetchAdminUnits)
      .mockRejectedValueOnce(
        new ApiErrorException(HTTP_SERVER_ERROR, { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ.' })
      )
      .mockResolvedValueOnce([unit]);
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Cấp vai trò');
    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'EVENT_OWNER' },
    });
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(UNITS_LOAD_ERROR_MESSAGE);
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    expect(dialogButton('Cấp vai trò')).toBeDisabled();

    fireEvent.click(dialogButton('Thử lại'));

    expect(await within(dialog()).findByRole('combobox', { name: 'Đơn vị' })).toBeInTheDocument();
    expect(within(dialog()).queryByRole('alert')).not.toBeInTheDocument();
    expect(adminApi.fetchAdminUnits).toHaveBeenCalledTimes(UNIT_CALLS_AFTER_RETRY);
  });

  it('says so when there is no unit to choose from, and keeps the confirm button off', async () => {
    vi.mocked(adminApi.fetchAdminUnits).mockResolvedValue([]);
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Cấp vai trò');
    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'EVENT_OWNER' },
    });
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(UNITS_EMPTY_MESSAGE);
    expect(within(dialog()).queryByRole('combobox', { name: 'Đơn vị' })).not.toBeInTheDocument();
    expect(dialogButton('Cấp vai trò')).toBeDisabled();
  });

  it('shows a fallback message when the request fails without a server answer', async () => {
    vi.mocked(adminApi.lockUser).mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Khóa');
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    fireEvent.click(dialogButton('Khóa tài khoản'));

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(ACTION_FAILED_MESSAGE);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('says that nothing changed when the account already has the role being granted', async () => {
    vi.mocked(adminApi.grantUserRole).mockResolvedValue({
      user: studentAccount,
      changed: false,
      revokedSessions: 0,
    });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Cấp vai trò');
    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'CVHT' },
    });
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    fireEvent.click(dialogButton('Cấp vai trò'));

    expect(
      await screen.findByText('Không có thay đổi: Trần Sinh Viên 1 đã có vai trò Cố vấn học tập này.')
    ).toBeInTheDocument();
    expect(hasText('Đã cấp vai trò')).toBe(false);
    expect(hasText('Đã thu hồi')).toBe(false);
  });

  it('says that nothing changed when the account no longer has the role being revoked', async () => {
    vi.mocked(adminApi.revokeUserRole).mockResolvedValue({
      user: ownerAccount,
      changed: false,
      revokedSessions: 0,
    });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(OWNER_ROW, 'Gỡ vai trò');
    fireEvent.change(within(dialog()).getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'EVENT_OWNER' },
    });
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    fireEvent.click(dialogButton('Gỡ vai trò'));

    expect(
      await screen.findByText('Không có thay đổi: Chủ sự kiện 1 không có vai trò Ban tổ chức.')
    ).toBeInTheDocument();
    expect(hasText('Đã gỡ vai trò')).toBe(false);
    expect(hasText('Đã thu hồi')).toBe(false);
  });

  it('does not show the error of a cancelled action in the dialog opened next', async () => {
    const refusal = 'Không thể khóa tài khoản này.';
    vi.mocked(adminApi.lockUser).mockRejectedValue(
      new ApiErrorException(HTTP_FORBIDDEN, { code: 'FORBIDDEN', message: refusal })
    );
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Khóa');
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    fireEvent.click(dialogButton('Khóa tài khoản'));
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(refusal);

    fireEvent.click(dialogButton('Hủy'));
    openAction(OWNER_ROW, 'Mở khóa');

    expect(dialog()).toHaveTextContent('Mở khóa tài khoản Chủ sự kiện 1');
    expect(within(dialog()).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('closes without sending anything when cancelled', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    openAction(STUDENT_ROW, 'Khóa');
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Lý do' }), {
      target: { value: REASON },
    });
    fireEvent.click(dialogButton('Hủy'));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(adminApi.lockUser).not.toHaveBeenCalled();
    expect(adminApi.grantUserRole).not.toHaveBeenCalled();
  });
});

describe('AdminUsersPage: nút thao tác trên mỗi dòng', () => {
  const ONLY_ROW = 0;
  const EVERY_ROLE: AdminUser['roles'] = [
    'STUDENT',
    'CLASS_REPRESENTATIVE',
    'CVHT',
    'EVENT_OWNER',
    'SYSTEM_ADMIN',
  ];
  const AUDIT_TARGET_TYPE = 'USER';

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(adminApi.fetchAdminUsers).mockResolvedValue(pageOf(accounts));
  });

  it('hides "Khóa" on the row of the signed-in admin and marks that row', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    const adminRow = dataRow(ADMIN_ROW);
    expect(within(adminRow).getByText('(Bạn)')).toBeInTheDocument();
    expect(within(adminRow).queryByRole('button', { name: 'Khóa' })).not.toBeInTheDocument();
    expect(within(adminRow).queryByRole('button', { name: 'Mở khóa' })).not.toBeInTheDocument();
    expect(within(dataRow(STUDENT_ROW)).getByRole('button', { name: 'Khóa' })).toBeInTheDocument();
    expect(within(dataRow(STUDENT_ROW)).queryByText('(Bạn)')).not.toBeInTheDocument();
  });

  it('offers "Mở khóa" instead of "Khóa" for a locked account', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    const ownerRow = dataRow(OWNER_ROW);
    expect(within(ownerRow).getByRole('button', { name: 'Mở khóa' })).toBeInTheDocument();
    expect(within(ownerRow).queryByRole('button', { name: 'Khóa' })).not.toBeInTheDocument();
  });

  it('disables "Gỡ vai trò" while the account has only one role, and says why', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    const revoke = within(dataRow(STUDENT_ROW)).getByRole('button', { name: 'Gỡ vai trò' });
    expect(revoke).toBeDisabled();
    expect(revoke).toHaveAccessibleDescription('Tài khoản phải giữ ít nhất một vai trò.');
    expect(within(dataRow(OWNER_ROW)).getByRole('button', { name: 'Gỡ vai trò' })).toBeEnabled();
  });

  it('disables "Cấp vai trò" when the account already has every role, and says why', async () => {
    vi.mocked(adminApi.fetchAdminUsers).mockResolvedValue(
      pageOf([account({ id: 'sv-9', loginId: 'sv009', fullName: 'Nguyễn Văn Chín', roles: EVERY_ROLE })])
    );

    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    const grant = within(dataRow(ONLY_ROW)).getByRole('button', { name: 'Cấp vai trò' });
    expect(grant).toBeDisabled();
    expect(grant).toHaveAccessibleDescription('Tài khoản đã có đủ mọi vai trò.');
  });

  it('links each account to its own history in the audit log', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    const history = within(dataRow(STUDENT_ROW)).getByRole('link', { name: 'Lịch sử' });
    expect(history).toHaveAttribute(
      'href',
      `/admin/audit-logs?targetType=${AUDIT_TARGET_TYPE}&targetId=sv-1`
    );
  });
});

describe('AdminUsersPage: danh sách, lọc và phân trang', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(adminApi.fetchAdminUsers).mockResolvedValue(pageOf(accounts));
  });

  it('asks for the first page on open and shows each account as the server sent it', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    expect(listCalls()).toEqual([{ page: FIRST_PAGE, size: PAGE_SIZE }]);
    // Sáu cột: MSSV và email nằm dưới tên trong cột tài khoản để bảng còn đọc được trên màn hình laptop.
    expect(
      within(screen.getByRole('table', { name: TABLE_NAME }))
        .getAllByRole('columnheader')
        .map((header) => header.textContent)
    ).toEqual([
      'Tài khoản',
      'Lớp',
      'Vai trò',
      'Trạng thái',
      'Thao tác gần nhất',
      'Thao tác',
    ]);

    const adminRow = dataRow(ADMIN_ROW);
    expect(within(adminRow).getByText('Quản trị viên 1')).toBeInTheDocument();
    expect(within(adminRow).getByText('admin01')).toBeInTheDocument();
    expect(within(adminRow).getAllByText(EMPTY_CELL).length).toBeGreaterThan(0);
    expect(lastChangeText(adminRow)).toBe(EMPTY_CELL);

    const studentRow = dataRow(STUDENT_ROW);
    expect(within(studentRow).getByText('Trần Sinh Viên 1')).toBeInTheDocument();
    expect(within(studentRow).getByText('sv001 · 4901040001')).toBeInTheDocument();
    expect(within(studentRow).getByText('sv001@st.qnu.edu.vn')).toBeInTheDocument();
    expect(within(studentRow).getByText('K49 Công nghệ thông tin 1')).toBeInTheDocument();
    expect(within(studentRow).getByText('Sinh viên')).toBeInTheDocument();
    expect(within(studentRow).getByText('Hoạt động')).toBeInTheDocument();
    // Thư viện định dạng giờ Việt Nam: "giờ:phút:giây ngày/tháng/năm".
    expect(lastChangeText(studentRow)).toContain('Cấp vai trò');
    expect(lastChangeText(studentRow)).toContain('Quản trị viên 1');
    expect(lastChangeText(studentRow)).toContain('08:00:00 18/12/2026');

    const ownerRow = dataRow(OWNER_ROW);
    const ownerRoles = cell(ownerRow, ROLES_COLUMN);
    expect(within(ownerRoles).getByText('Ban tổ chức')).toBeInTheDocument();
    expect(within(ownerRoles).getByText('Sinh viên')).toBeInTheDocument();
    expect(within(ownerRoles).getByText('Khoa Công nghệ thông tin')).toBeInTheDocument();
    expect(within(ownerRow).getByText('Đã khóa')).toBeInTheDocument();
    expect(lastChangeText(ownerRow)).toContain('Khóa tài khoản');
    expect(lastChangeText(ownerRow)).toContain('09:30:00 17/12/2026');
  });

  it('keeps name, student code and email of an account together in one cell', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    const accountCell = cell(dataRow(STUDENT_ROW), ACCOUNT_COLUMN);
    expect(accountCell.textContent).toContain('Trần Sinh Viên 1');
    expect(accountCell.textContent).toContain('sv001');
    expect(accountCell.textContent).toContain('4901040001');
    expect(accountCell.textContent).toContain('sv001@st.qnu.edu.vn');
    expect(cell(dataRow(OWNER_ROW), ACCOUNT_COLUMN).textContent).toContain('owner01@qnu.edu.vn');
  });

  it('does not print source comments on the page', async () => {
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    // Chú thích viết bằng `//` trong JSX sẽ thành chữ trên trang, nên soi các nút chữ trực tiếp của mọi phần tử.
    const ownTextOf = (element: Element): string =>
      Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join('');
    const commentLines = screen.queryAllByText(
      (_, element) => element !== null && ownTextOf(element).trimStart().startsWith('//')
    );
    expect(commentLines).toHaveLength(0);
  });

  it('sends the keyword, role and status filters only after "Tìm" and starts again from the first page', async () => {
    stubFourPages();
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });
    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    await waitFor(() => expect(listCalls()).toHaveLength(CALLS_AFTER_PAGING));

    fireEvent.change(screen.getByRole('searchbox', { name: 'Từ khóa' }), {
      target: { value: '  tran  ' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Vai trò' }), {
      target: { value: 'EVENT_OWNER' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Trạng thái' }), {
      target: { value: 'LOCKED' },
    });
    expect(listCalls()).toHaveLength(CALLS_AFTER_PAGING);

    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));

    await waitFor(() => expect(listCalls()).toHaveLength(CALLS_AFTER_SEARCH));
    expect(listCalls()[THIRD_CALL]).toEqual({
      q: 'tran',
      role: 'EVENT_OWNER',
      status: 'LOCKED',
      page: FIRST_PAGE,
      size: PAGE_SIZE,
    });
  });

  it('clears the filters with "Đặt lại"', async () => {
    stubFourPages();
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Từ khóa' }), {
      target: { value: 'tran' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));
    await waitFor(() => expect(listCalls()).toHaveLength(CALLS_AFTER_PAGING));

    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' }));

    await waitFor(() => expect(listCalls()).toHaveLength(CALLS_AFTER_SEARCH));
    expect(listCalls()[THIRD_CALL]).toEqual({ page: FIRST_PAGE, size: PAGE_SIZE });
    expect(screen.getByRole('searchbox', { name: 'Từ khóa' })).toHaveValue('');
  });

  it('shows the page the server returned and how many accounts match', async () => {
    stubFourPages();
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });
    const firstPageInfo = `${TOTAL_ELEMENTS} tài khoản · Trang ${FIRST_PAGE_NUMBER} / ${TOTAL_PAGES}`;

    expect(pageInfo()).toBe(firstPageInfo);
    expect(screen.getByRole('button', { name: 'Trước' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Sau' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));

    await waitFor(() =>
      expect(pageInfo()).toBe(`${TOTAL_ELEMENTS} tài khoản · Trang ${SECOND_PAGE_NUMBER} / ${TOTAL_PAGES}`)
    );
    expect(listCalls()[SECOND_PAGE]).toMatchObject({ page: SECOND_PAGE });
    expect(screen.getByRole('button', { name: 'Trước' })).toBeEnabled();
  });

  it('keeps the table and the pager on screen while the next page is loading', async () => {
    const secondPage = pageOf([studentAccount], {
      number: SECOND_PAGE,
      totalElements: TOTAL_ON_TWO_PAGES,
      totalPages: TWO_PAGES,
    });
    let finishLoading = (): void => {};
    vi.mocked(adminApi.fetchAdminUsers).mockImplementation((query) => {
      if (query.page === FIRST_PAGE) {
        return Promise.resolve(
          pageOf(accounts, { totalElements: TOTAL_ON_TWO_PAGES, totalPages: TWO_PAGES })
        );
      }
      return new Promise<AdminUserPage>((resolve) => {
        finishLoading = () => resolve(secondPage);
      });
    });
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });
    const next = screen.getByRole('button', { name: 'Sau' });
    next.focus();

    fireEvent.click(next);
    await waitFor(() => expect(listCalls()).toHaveLength(CALLS_AFTER_PAGING));

    // Trang cũ ở lại nên nút vừa bấm không bị tháo ra: người dùng bàn phím không mất chỗ đứng.
    const table = screen.getByRole('table', { name: TABLE_NAME });
    expect(screen.getByRole('button', { name: 'Sau' })).toBe(next);
    expect(next).toHaveFocus();
    expect(table).toHaveAttribute('aria-busy', 'true');
    expect(within(table).getByText('Chủ sự kiện 1')).toBeInTheDocument();

    finishLoading();

    await waitFor(() =>
      expect(pageInfo()).toBe(
        `${TOTAL_ON_TWO_PAGES} tài khoản · Trang ${SECOND_PAGE_NUMBER} / ${TWO_PAGES}`
      )
    );
    expect(table).not.toHaveAttribute('aria-busy');
    expect(within(table).queryByText('Chủ sự kiện 1')).not.toBeInTheDocument();
    expect(within(table).getByText('Trần Sinh Viên 1')).toBeInTheDocument();
  });

  it('does not show the previous results under a new filter while it is loading', async () => {
    let finishLoading = (): void => {};
    vi.mocked(adminApi.fetchAdminUsers)
      .mockResolvedValueOnce(pageOf(accounts))
      .mockImplementationOnce(
        () =>
          new Promise<AdminUserPage>((resolve) => {
            finishLoading = () => resolve(pageOf([studentAccount]));
          })
      );
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Từ khóa' }), {
      target: { value: 'tran' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));
    await waitFor(() => expect(listCalls()).toHaveLength(CALLS_AFTER_PAGING));

    expect(await screen.findByText(LOADING_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: TABLE_NAME })).not.toBeInTheDocument();

    finishLoading();

    expect(await screen.findByText('Trần Sinh Viên 1')).toBeInTheDocument();
    expect(screen.queryByText('Chủ sự kiện 1')).not.toBeInTheDocument();
  });

  it('turns "Sau" off on the last page', async () => {
    vi.mocked(adminApi.fetchAdminUsers).mockResolvedValue(
      pageOf(accounts, {
        number: SECOND_PAGE,
        totalElements: TOTAL_ON_TWO_PAGES,
        totalPages: TWO_PAGES,
      })
    );

    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    expect(screen.getByRole('button', { name: 'Sau' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Trước' })).toBeEnabled();
  });

  it('says so when no account matches', async () => {
    vi.mocked(adminApi.fetchAdminUsers).mockResolvedValue(
      pageOf([], { totalElements: 0, totalPages: 0 })
    );

    renderPage();

    expect(await screen.findByText('Không tìm thấy tài khoản nào')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('offers a retry when the list cannot be loaded', async () => {
    vi.mocked(adminApi.fetchAdminUsers).mockRejectedValueOnce(
      new ApiErrorException(HTTP_SERVER_ERROR, { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ.' })
    );

    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Không thể tải danh sách tài khoản.'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByRole('table', { name: TABLE_NAME })).toBeInTheDocument();
  });

  it('returns to the last page that still has accounts when the page being shown has run empty', async () => {
    vi.mocked(adminApi.fetchAdminUsers)
      .mockResolvedValueOnce(
        pageOf(accounts, {
          number: FIRST_PAGE,
          totalElements: ROWS_ON_FIRST_OF_TWO_PAGES,
          totalPages: TWO_PAGES,
        })
      )
      .mockResolvedValueOnce(
        pageOf([], { number: SECOND_PAGE, totalElements: ROWS_LEFT_ON_LAST_PAGE, totalPages: SINGLE_PAGE })
      )
      .mockResolvedValue(
        pageOf(accounts.slice(0, ROWS_LEFT_ON_LAST_PAGE), {
          number: FIRST_PAGE,
          totalElements: ROWS_LEFT_ON_LAST_PAGE,
          totalPages: SINGLE_PAGE,
        })
      );
    renderPage();
    await screen.findByRole('table', { name: TABLE_NAME });

    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));

    await waitFor(() =>
      expect(listCalls().map((call) => call.page)).toEqual([FIRST_PAGE, SECOND_PAGE, FIRST_PAGE])
    );
    await waitFor(() =>
      expect(pageInfo()).toBe(
        `${ROWS_LEFT_ON_LAST_PAGE} tài khoản · Trang ${FIRST_PAGE_NUMBER} / ${SINGLE_PAGE}`
      )
    );
    expect(screen.queryByText('Chủ sự kiện 1')).not.toBeInTheDocument();
  });
});
