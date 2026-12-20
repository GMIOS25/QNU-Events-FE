import { test, expect } from '@playwright/test';
import type { Locator, Page, Route } from '@playwright/test';
import type { UserRole } from '../src/features/auth/types';
import type {
  AdminUser,
  AdminUserChangeResponse,
  AdminUserPage,
} from '../src/features/admin/types';

// QE-35: màn Tài khoản & quyền của SYSTEM_ADMIN. Mọi API đều được thay bằng câu trả lời giả, không gọi backend thật.

const ADMIN_PAGE_PATH = '/admin/users';
const USERS_API_PATH = '/api/v1/admin/users';
const AUDIT_API_PATH = '/api/v1/admin/audit-logs';
const AUDIT_ACTIONS_API_PATH = '/api/v1/admin/audit-logs/actions';
const AUTH_ME_API_PATH = '/api/v1/auth/me';
const NOTIFICATIONS_API_PATH = '/api/v1/me/notifications';
const EVENTS_API_GLOB = '**/api/v1/events*';
const TOKEN_KEY = 'qnu_events_access_token';
const USER_KEY = 'qnu_events_user_info';
const MOCK_TOKEN = 'mock_admin_users_token';
const JSON_CONTENT_TYPE = 'application/json';
const PAGE_SIZE = 20;
const FIRST_PAGE = 0;
const SECOND_PAGE = 1;
const TWO_PAGES = 2;
const TOTAL_ON_TWO_PAGES = 4;
const LIST_CALLS_AFTER_SEARCH = 2;
const LIST_CALLS_AFTER_PAGING = 2;
const NEXT_PAGE_BUTTON = 'Sau';
const HALF = 2;
const SINGLE_ROLE_NOTE = 'Tài khoản phải giữ ít nhất một vai trò.';
const NO_CHANGE_SENT = 0;
const HTTP_OK = 200;
const HTTP_FORBIDDEN = 403;
const REVOKED_SESSIONS = 2;
const THIN_WIDTH = 390;
const THIN_HEIGHT = 844;
const TABLET_WIDTH = 768;
const MEDIUM_WIDTH = 1024;
const WIDE_WIDTH = 1280;
const WIDE_HEIGHT = 800;
const ADMIN_LOGIN = 'admin01';
const STUDENT_LOGIN = 'sv001';
const OWNER_LOGIN = 'owner01';
const STUDENT_ID = 'sv-1';
const HEADING_NAME = 'Tài khoản & quyền';
const TABLE_NAME = 'Danh sách tài khoản';
const SEARCH_NAME = 'Từ khóa';
const ROLE_NAME = 'Vai trò';
const STATUS_NAME = 'Trạng thái';
const REASON_NAME = 'Lý do';
const SEARCH_BUTTON = 'Tìm';
const GRANT_BUTTON = 'Cấp vai trò';
const REVOKE_BUTTON = 'Gỡ vai trò';
const LOCK_BUTTON = 'Khóa';
const UNLOCK_BUTTON = 'Mở khóa';
const LOCK_CONFIRM = 'Khóa tài khoản';
const HISTORY_LINK = 'Lịch sử';
const OWN_ROW_MARK = '(Bạn)';
const REASON = 'Điều chỉnh lại phân công';
const STUDENT_FULL_NAME = 'Nguyễn Thị Thu Hương';
const GRANTED_TOAST = `Đã cấp vai trò Cố vấn học tập cho ${STUDENT_FULL_NAME}. Đã thu hồi ${REVOKED_SESSIONS} phiên.`;
const DEPARTMENTS_API_PATH = '/api/v1/admin/departments';
const UNIT_FIELD_NAME = 'Đơn vị';
const LOCK_REFUSAL = 'Không thể khóa tài khoản của chính bạn.';
const AUDIT_TARGET_TYPE = 'USER';

interface SessionUser {
  readonly id: string;
  readonly loginId: string;
  readonly fullName: string;
  readonly roles: readonly UserRole[];
  readonly classId: null;
}

interface UsersStub {
  readonly listCalls: URLSearchParams[];
  readonly changes: { path: string; body: string }[];
}

interface TwoPagesStub {
  readonly listCalls: URLSearchParams[];
  // Gọi để server giả trả trang hai.
  readonly releaseSecondPage: () => void;
}

const last = <T>(items: readonly T[]): T => items[items.length - 1];

async function fulfillJson(route: Route, status: number, body: unknown): Promise<void> {
  await route.fulfill({ status, contentType: JSON_CONTENT_TYPE, body: JSON.stringify(body) });
}

async function signInAs(page: Page, roles: readonly UserRole[]): Promise<void> {
  const user: SessionUser = {
    id: 'admin-1',
    loginId: 'e2e_admin',
    fullName: 'Người thử quản trị',
    roles,
    classId: null,
  };
  await page.route((url) => url.pathname === AUTH_ME_API_PATH, (route: Route) =>
    fulfillJson(route, HTTP_OK, user)
  );
  await page.route((url) => url.pathname === NOTIFICATIONS_API_PATH, (route: Route) =>
    fulfillJson(route, HTTP_OK, { content: [], unreadCount: 0 })
  );
  await page.route(EVENTS_API_GLOB, (route: Route) =>
    fulfillJson(route, HTTP_OK, {
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: PAGE_SIZE,
      number: FIRST_PAGE,
    })
  );
  // Script khởi tạo chạy trong trình duyệt nên không thấy hằng của module này: mọi giá trị đều phải truyền vào.
  await page.addInitScript(
    ({ tokenKey, userKey, token, info }) => {
      sessionStorage.setItem(tokenKey, token);
      sessionStorage.setItem(userKey, JSON.stringify(info));
    },
    { tokenKey: TOKEN_KEY, userKey: USER_KEY, token: MOCK_TOKEN, info: user }
  );
}

// Độ dài các trường như dữ liệu thật (tên dài, email trường, tên lớp, tên khoa) để bố cục bị thử đúng mức.
const account = (overrides: Partial<AdminUser>): AdminUser => ({
  id: STUDENT_ID,
  loginId: STUDENT_LOGIN,
  fullName: STUDENT_FULL_NAME,
  studentCode: '4901040001',
  email: 'nguyen-thi-thu-huong@st.qnu.edu.vn',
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

const accounts: AdminUser[] = [
  account({
    id: 'admin-1',
    loginId: ADMIN_LOGIN,
    fullName: 'Quản trị viên Hệ thống Một',
    studentCode: null,
    email: 'admin01@qnu.edu.vn',
    classId: null,
    className: null,
    roles: ['SYSTEM_ADMIN'],
    lastChange: {
      action: 'GRANT_ROLE',
      at: '2026-12-18T01:00:00Z',
      actorId: 'admin-2',
      actorLoginId: 'admin02',
      actorFullName: 'Quản trị viên Hệ thống Hai',
    },
  }),
  account({}),
  account({
    id: 'owner-1',
    loginId: OWNER_LOGIN,
    fullName: 'Trần Ngọc Minh Anh',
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
      actorId: 'admin-1',
      actorLoginId: ADMIN_LOGIN,
      actorFullName: 'Quản trị viên Hệ thống Một',
    },
  }),
];

const STUDENT_ROW = 1;

const secondPageAccount = account({
  id: 'sv-2',
  loginId: 'sv002',
  fullName: 'Lê Thị Bích',
  studentCode: '4901040002',
  email: 'le-thi-bich@st.qnu.edu.vn',
});

const usersPage = (): AdminUserPage => ({
  content: accounts,
  totalElements: accounts.length,
  totalPages: 1,
  size: PAGE_SIZE,
  number: FIRST_PAGE,
});

const granted = (): AdminUserChangeResponse => ({
  user: accounts[STUDENT_ROW],
  changed: true,
  revokedSessions: REVOKED_SESSIONS,
});

async function stubUsers(page: Page, refuseLockWith = ''): Promise<UsersStub> {
  const stub: UsersStub = { listCalls: [], changes: [] };
  await page.route((url) => url.pathname.startsWith(USERS_API_PATH), async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'GET') {
      stub.listCalls.push(new URL(request.url()).searchParams);
      await fulfillJson(route, HTTP_OK, usersPage());
      return;
    }
    stub.changes.push({ path, body: request.postData() ?? '' });
    if (refuseLockWith && path.endsWith('/lock')) {
      await fulfillJson(route, HTTP_FORBIDDEN, {
        code: 'FORBIDDEN',
        message: refuseLockWith,
        details: { reason: 'SELF_LOCK' },
      });
      return;
    }
    await fulfillJson(route, HTTP_OK, granted());
  });
  return stub;
}

function rowOf(page: Page, loginId: string): Locator {
  return page.getByRole('table', { name: TABLE_NAME }).getByRole('row').filter({ hasText: loginId });
}

// Hai trang; trang hai chỉ được trả khi phép cầm được nhả, để soi màn hình trong lúc trang đó đang tải.
async function stubTwoPages(page: Page): Promise<TwoPagesStub> {
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const listCalls: URLSearchParams[] = [];
  await page.route((url) => url.pathname === USERS_API_PATH, async (route: Route) => {
    const params = new URL(route.request().url()).searchParams;
    listCalls.push(params);
    const isFirstPage = params.get('page') === String(FIRST_PAGE);
    if (!isFirstPage) await held;
    await fulfillJson(route, HTTP_OK, {
      content: isFirstPage ? accounts : [secondPageAccount],
      totalElements: TOTAL_ON_TWO_PAGES,
      totalPages: TWO_PAGES,
      size: PAGE_SIZE,
      number: isFirstPage ? FIRST_PAGE : SECOND_PAGE,
    });
  });
  return { listCalls, releaseSecondPage: release };
}

const paramsOf = (params: URLSearchParams): Record<string, string> => Object.fromEntries(params);

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

// Đổi độ rộng rồi kiểm tra hộp thoại còn hiện và trang không cuộn ngang.
async function expectFitsAt(page: Page, width: number, dialog: Locator): Promise<void> {
  await page.setViewportSize({ width, height: WIDE_HEIGHT });
  await expect(dialog).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
}

test.describe('Admin user management (QE-35)', () => {
  test('lists accounts as the server sent them and sends the filters only on search', async ({
    page,
  }) => {
    await signInAs(page, ['SYSTEM_ADMIN']);
    const stub = await stubUsers(page);

    await page.goto(ADMIN_PAGE_PATH);

    await expect(page.getByRole('heading', { name: HEADING_NAME })).toBeVisible();
    const table = page.getByRole('table', { name: TABLE_NAME });
    await expect(table.getByText(STUDENT_FULL_NAME)).toBeVisible();
    await expect(table.getByText('Khoa Công nghệ thông tin')).toBeVisible();
    expect(paramsOf(last(stub.listCalls))).toEqual({ page: String(FIRST_PAGE), size: String(PAGE_SIZE) });

    await page.getByRole('searchbox', { name: SEARCH_NAME }).fill('  huong  ');
    await page.getByRole('combobox', { name: ROLE_NAME }).selectOption('EVENT_OWNER');
    await page.getByRole('combobox', { name: STATUS_NAME }).selectOption('LOCKED');
    expect(stub.listCalls).toHaveLength(1);

    await page.getByRole('button', { name: SEARCH_BUTTON, exact: true }).click();

    await expect.poll(() => stub.listCalls.length).toBe(LIST_CALLS_AFTER_SEARCH);
    expect(paramsOf(last(stub.listCalls))).toEqual({
      q: 'huong',
      role: 'EVENT_OWNER',
      status: 'LOCKED',
      page: String(FIRST_PAGE),
      size: String(PAGE_SIZE),
    });
  });

  test('grants a role with a reason and reports the revoked sessions', async ({ page }) => {
    await signInAs(page, ['SYSTEM_ADMIN']);
    const stub = await stubUsers(page);

    await page.goto(ADMIN_PAGE_PATH);
    await rowOf(page, STUDENT_LOGIN).getByRole('button', { name: GRANT_BUTTON }).click();

    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('heading', { name: `Cấp vai trò cho ${STUDENT_FULL_NAME}` })
    ).toBeVisible();
    await expect(dialog.getByRole('button', { name: GRANT_BUTTON })).toBeDisabled();

    await dialog.getByLabel(ROLE_NAME).selectOption('CVHT');
    await dialog.getByLabel(REASON_NAME).fill(REASON);
    await dialog.getByRole('button', { name: GRANT_BUTTON }).click();

    await expect(page.getByText(GRANTED_TOAST)).toBeVisible();
    await expect(dialog).toHaveCount(0);
    expect(stub.changes).toEqual([
      {
        path: `${USERS_API_PATH}/${STUDENT_ID}/grant-role`,
        body: JSON.stringify({ role: 'CVHT', reason: REASON }),
      },
    ]);
    await expect.poll(() => stub.listCalls.length).toBe(LIST_CALLS_AFTER_SEARCH);
  });

  test('lets the admin pick a unit when granting "Ban tổ chức" and sends it with the request', async ({
    page,
  }) => {
    await signInAs(page, ['SYSTEM_ADMIN']);
    const stub = await stubUsers(page);
    await page.route((url) => url.pathname === DEPARTMENTS_API_PATH, (route: Route) =>
      fulfillJson(route, HTTP_OK, [
        { id: 'dep-1', code: 'K_CNTT', name: 'Khoa Công nghệ thông tin', parentId: null, isAcademicFaculty: true },
        { id: 'dep-2', code: 'K_KT', name: 'Khoa Kinh tế', parentId: null, isAcademicFaculty: true },
      ])
    );

    await page.goto(ADMIN_PAGE_PATH);
    await rowOf(page, STUDENT_LOGIN).getByRole('button', { name: GRANT_BUTTON }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(ROLE_NAME).selectOption('EVENT_OWNER');
    await dialog.getByLabel(REASON_NAME).fill(REASON);

    // Đơn vị hiện dạng "mã — tên" để phân biệt các đơn vị trùng tên; chưa chọn thì chưa được xác nhận.
    const unit = dialog.getByLabel(UNIT_FIELD_NAME);
    await expect(unit.locator('option')).toHaveText([
      'Chọn đơn vị…',
      'K_CNTT — Khoa Công nghệ thông tin',
      'K_KT — Khoa Kinh tế',
    ]);
    await expect(dialog.getByRole('button', { name: GRANT_BUTTON })).toBeDisabled();

    await unit.selectOption('dep-2');
    await dialog.getByRole('button', { name: GRANT_BUTTON }).click();

    await expect(dialog).toHaveCount(0);
    expect(stub.changes).toEqual([
      {
        path: `${USERS_API_PATH}/${STUDENT_ID}/grant-role`,
        body: JSON.stringify({ role: 'EVENT_OWNER', unitId: 'dep-2', reason: REASON }),
      },
    ]);
  });

  test('hides lock on the admin\'s own row and keeps revoke off for single-role accounts', async ({
    page,
  }) => {
    await signInAs(page, ['SYSTEM_ADMIN']);
    await stubUsers(page);

    await page.goto(ADMIN_PAGE_PATH);

    const adminRow = rowOf(page, ADMIN_LOGIN);
    await expect(adminRow.getByText(OWN_ROW_MARK)).toBeVisible();
    await expect(adminRow.getByRole('button', { name: LOCK_BUTTON, exact: true })).toHaveCount(0);
    const studentRow = rowOf(page, STUDENT_LOGIN);
    await expect(studentRow.getByRole('button', { name: LOCK_BUTTON, exact: true })).toBeVisible();
    await expect(studentRow.getByRole('button', { name: REVOKE_BUTTON })).toBeDisabled();
    await expect(
      rowOf(page, OWNER_LOGIN).getByRole('button', { name: UNLOCK_BUTTON, exact: true })
    ).toBeVisible();
  });

  test('lets the mouse reach the explanation of a disabled rule', async ({ page }) => {
    await signInAs(page, ['SYSTEM_ADMIN']);
    await stubUsers(page);

    await page.goto(ADMIN_PAGE_PATH);
    const revoke = rowOf(page, STUDENT_LOGIN).getByRole('button', { name: REVOKE_BUTTON });
    await expect(revoke).toBeDisabled();

    // Con trỏ chuột trên nút vô hiệu phải rơi vào phần tử mang `title`, nếu không trình duyệt không hiện được lý do.
    const hovered = await revoke.evaluate((button, half) => {
      const box = button.getBoundingClientRect();
      const element = document.elementFromPoint(
        box.left + box.width / half,
        box.top + box.height / half
      );
      return {
        isButton: element === button,
        title: element?.closest('[title]')?.getAttribute('title') ?? '',
      };
    }, HALF);
    expect(hovered).toEqual({ isButton: false, title: SINGLE_ROLE_NOTE });
  });

  test('keeps focus on the pager while the next page loads and turns "Sau" off on the last page', async ({
    page,
  }) => {
    await signInAs(page, ['SYSTEM_ADMIN']);
    const stub = await stubTwoPages(page);

    await page.goto(ADMIN_PAGE_PATH);
    const next = page.getByRole('button', { name: NEXT_PAGE_BUTTON });
    await next.click();
    await expect.poll(() => stub.listCalls.length).toBe(LIST_CALLS_AFTER_PAGING);

    // Trong lúc trang hai đang tải: bảng và nút vừa bấm vẫn ở nguyên chỗ nên focus không rơi xuống thân trang.
    const table = page.getByRole('table', { name: TABLE_NAME });
    await expect(table).toHaveAttribute('aria-busy', 'true');
    await expect(next).toBeFocused();
    await expect(table.getByText(STUDENT_FULL_NAME)).toBeVisible();

    stub.releaseSecondPage();

    await expect(table).not.toHaveAttribute('aria-busy');
    await expect(table.getByText(secondPageAccount.fullName)).toBeVisible();
    await expect(table.getByText(STUDENT_FULL_NAME)).toHaveCount(0);
    await expect(next).toBeDisabled();
  });

  test('shows the server message and stays open when the server refuses', async ({ page }) => {
    await signInAs(page, ['SYSTEM_ADMIN']);
    await stubUsers(page, LOCK_REFUSAL);

    await page.goto(ADMIN_PAGE_PATH);
    await rowOf(page, STUDENT_LOGIN).getByRole('button', { name: LOCK_BUTTON, exact: true }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(REASON_NAME).fill(REASON);
    await dialog.getByRole('button', { name: LOCK_CONFIRM }).click();

    await expect(dialog.getByRole('alert')).toHaveText(LOCK_REFUSAL);
    await expect(dialog.getByLabel(REASON_NAME)).toHaveValue(REASON);
    await expect(page.getByText(`Đã ${LOCK_CONFIRM.toLowerCase()} ${STUDENT_FULL_NAME}.`)).toHaveCount(
      0
    );
  });

  test('opens the audit log filtered to the account from the history link', async ({ page }) => {
    await signInAs(page, ['SYSTEM_ADMIN']);
    await stubUsers(page);
    const auditCalls: URLSearchParams[] = [];
    await page.route((url) => url.pathname === AUDIT_API_PATH, async (route: Route) => {
      auditCalls.push(new URL(route.request().url()).searchParams);
      await fulfillJson(route, HTTP_OK, {
        content: [],
        totalElements: 0,
        totalPages: 0,
        size: PAGE_SIZE,
        number: FIRST_PAGE,
      });
    });
    await page.route((url) => url.pathname === AUDIT_ACTIONS_API_PATH, (route: Route) =>
      fulfillJson(route, HTTP_OK, [])
    );

    await page.goto(ADMIN_PAGE_PATH);
    await rowOf(page, STUDENT_LOGIN).getByRole('link', { name: HISTORY_LINK }).click();

    await expect(page).toHaveURL(
      `/admin/audit-logs?targetType=${AUDIT_TARGET_TYPE}&targetId=${STUDENT_ID}`
    );
    await expect(page.getByRole('heading', { name: 'Nhật ký kiểm toán' })).toBeVisible();
    await expect.poll(() => auditCalls.length).toBeGreaterThan(0);
    expect(paramsOf(last(auditCalls))).toMatchObject({
      targetType: AUDIT_TARGET_TYPE,
      targetId: STUDENT_ID,
    });
  });

  test('never asks for accounts when the visitor is not a system admin', async ({ page }) => {
    await signInAs(page, ['STUDENT']);
    const stub = await stubUsers(page);

    await page.goto(ADMIN_PAGE_PATH);
    await page.waitForURL((url) => url.pathname !== ADMIN_PAGE_PATH);

    expect(stub.listCalls).toHaveLength(NO_CHANGE_SENT);
    await expect(page.getByRole('heading', { name: HEADING_NAME })).toHaveCount(0);
  });

  test('keeps the page and the dialog from scrolling sideways at every layout width', async ({
    page,
  }) => {
    await page.setViewportSize({ width: THIN_WIDTH, height: THIN_HEIGHT });
    await signInAs(page, ['SYSTEM_ADMIN']);
    await stubUsers(page);

    await page.goto(ADMIN_PAGE_PATH);
    await expect(page.getByRole('table', { name: TABLE_NAME })).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    await rowOf(page, STUDENT_LOGIN).getByRole('button', { name: GRANT_BUTTON }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    if (!box) throw new Error('Hộp thoại không hiện trên màn hình.');
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(THIN_WIDTH);

    // Mỗi độ rộng chạm một bước ngắt của bố cục: hai cột, thanh bên hiện ra, bốn cột.
    await expectFitsAt(page, TABLET_WIDTH, dialog);
    await expectFitsAt(page, MEDIUM_WIDTH, dialog);
    await expectFitsAt(page, WIDE_WIDTH, dialog);
  });
});
