import { test, expect } from '@playwright/test';
import type { Locator, Page, Route } from '@playwright/test';
import type { UserRole } from '../src/features/auth/types';
import type {
  AdminCredentialLinkResponse,
  AdminUser,
  AdminUserPage,
} from '../src/features/admin/types';

// QE-73: quên mật khẩu, đặt mật khẩu bằng liên kết, đổi mật khẩu và phát liên kết từ màn Tài khoản & quyền.
// Mọi API đều được thay bằng câu trả lời giả, không gọi backend thật.

const AUTH_API_PATH = '/api/v1/auth';
const FORGOT_API_PATH = `${AUTH_API_PATH}/forgot-password`;
const RESET_API_PATH = `${AUTH_API_PATH}/reset-password`;
const ACTIVATE_API_PATH = `${AUTH_API_PATH}/activate`;
const CHANGE_API_PATH = `${AUTH_API_PATH}/change-password`;
const AUTH_ME_API_PATH = `${AUTH_API_PATH}/me`;
const LOGOUT_API_PATH = `${AUTH_API_PATH}/logout`;
const NOTIFICATIONS_API_PATH = '/api/v1/me/notifications';
const USERS_API_PATH = '/api/v1/admin/users';
const ACTIVATION_LINK_API_PATH = `${USERS_API_PATH}/sv-1/activation-link`;
const RESET_LINK_API_PATH = `${USERS_API_PATH}/sv-1/reset-link`;
const EVENTS_API_GLOB = '**/api/v1/events*';
const FORGOT_PAGE_PATH = '/forgot-password';
const SET_PAGE_PATH = '/set-password';
const CHANGE_PAGE_PATH = '/change-password';
const LOGIN_PAGE_PATH = '/login';
const EVENTS_PAGE_PATH = '/events';
const ADMIN_PAGE_PATH = '/admin/users';
const TOKEN_KEY = 'qnu_events_access_token';
const USER_KEY = 'qnu_events_user_info';
const MOCK_TOKEN = 'mock_password_token';
const JSON_CONTENT_TYPE = 'application/json';
const PAGE_SIZE = 20;
const FIRST_PAGE = 0;
const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;
const HTTP_NO_CONTENT = 204;
const HTTP_BAD_REQUEST = 400;
const PHONE_WIDTH = 390;
const PHONE_HEIGHT = 844;
const LAST_REPLY_INDEX_OFFSET = 1;
const NO_REQUESTS = 0;
const CALLS_AFTER_RETRY = 2;
const RESET_TOKEN = 'reset-token-0001';
const ACTIVATION_TOKEN = 'activation-token-0001';
const PURPOSE_RESET = 'PASSWORD_RESET';
const PURPOSE_ACTIVATION = 'ACTIVATION';
const CURRENT_PASSWORD = 'CurrentPass#2026';
const WRONG_PASSWORD = 'WrongPass#2026';
const NEW_PASSWORD = 'NewPass#2027';
const WEAK_PASSWORD = 'aaaaaaaa';
const NEW_PASSWORD_LABEL = 'Mật khẩu mới';
const CONFIRM_PASSWORD_LABEL = 'Nhập lại mật khẩu mới';
const CURRENT_PASSWORD_LABEL = 'Mật khẩu hiện tại';
const EMAIL_LABEL = 'Email';
const EMAIL = 'sv001@st.qnu.edu.vn';
const CHANGE_BUTTON = 'Đổi mật khẩu';
const FORGOT_LINK = 'Quên mật khẩu?';
const FORGOT_TITLE = 'Quên mật khẩu';
const SEND_BUTTON = 'Gửi liên kết';
const RESET_TITLE = 'Đặt lại mật khẩu';
const ACTIVATION_TITLE = 'Kích hoạt tài khoản';
const RESET_DONE = 'Mật khẩu đã được đặt lại. Hãy đăng nhập bằng mật khẩu mới.';
const ACTIVATION_DONE = 'Tài khoản đã được kích hoạt. Hãy đăng nhập bằng mật khẩu vừa đặt.';
const INVALID_LINK_MESSAGE = 'Liên kết không hợp lệ hoặc bị cắt bớt.';
const UNUSABLE_LINK_MESSAGE = 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.';
const WEAK_PASSWORD_MESSAGE = 'Mật khẩu phải có ít nhất một chữ cái và một số.';
const WRONG_CURRENT_MESSAGE = 'Mật khẩu hiện tại không đúng.';
const FORGOT_MESSAGE =
  'Nếu email đã được đăng ký, liên kết đặt lại mật khẩu sẽ được gửi tới hộp thư của bạn.';
const EMAIL_FORMAT_MESSAGE = 'Email chưa đúng định dạng.';
const CHANGE_NOTICE = 'Đổi mật khẩu thành công. Hãy đăng nhập bằng mật khẩu mới.';
const FORCED_NOTICE = 'Tài khoản của bạn cần đổi mật khẩu trước khi tiếp tục sử dụng.';
const BACK_TO_LOGIN_LINK = 'Quay lại đăng nhập';
const LOGIN_LINK = 'Đăng nhập';
const STUDENT_ID = 'sv-1';
const STUDENT_LOGIN = 'sv001';
const OWNER_LOGIN = 'owner01';
const STUDENT_FULL_NAME = 'Nguyễn Thị Thu Hương';
const TABLE_NAME = 'Danh sách tài khoản';
const ISSUE_BUTTON = 'Phát liên kết';
const RETRY_BUTTON = 'Chọn lại';
const CLOSE_BUTTON = 'Đóng';
const COPY_BUTTON = 'Sao chép';
const COPIED_BUTTON = 'Đã sao chép';
const LINK_FIELD_NAME = 'Liên kết';
const ACTIVATION_CHOICE = 'Kích hoạt tài khoản';
const RESET_CHOICE = 'Đặt lại mật khẩu';
const LINK_TOKEN = '9f2c4e7a1b3d5f608a9c2e4b6d8f0a1c3e5b7d9f2a4c6e8b0d1f3a5c7e9b2d4f';
const LINK_PREFIX = 'http://localhost:5173/set-password?token=';
const ACTIVATION_LINK = `${LINK_PREFIX}${LINK_TOKEN}&purpose=ACTIVATION`;
const RESET_LINK = `${LINK_PREFIX}${LINK_TOKEN}&purpose=PASSWORD_RESET`;
const LINK_EXPIRY_TEXT = 'Hiệu lực tới 08:30:00 23/12/2026';
const EMAIL_NOTE = `Liên kết cũng đã được gửi tới ${EMAIL}.`;
const NO_EMAIL_NOTE = 'Tài khoản không có email nên liên kết chỉ hiện ở đây.';
const ALREADY_SET_MESSAGE = 'Tài khoản này đã có mật khẩu nên không phát được liên kết kích hoạt.';

interface Reply {
  readonly status: number;
  // `undefined` nghĩa là phản hồi không có thân (204).
  readonly body?: unknown;
}

interface CallStub {
  readonly path: string;
  readonly body: string;
}

interface SessionUser {
  readonly id: string;
  readonly loginId: string;
  readonly fullName: string;
  readonly roles: readonly UserRole[];
  readonly classId: string;
  readonly mustChangePassword?: boolean;
}

const NO_CONTENT: Reply = { status: HTTP_NO_CONTENT };

async function fulfillJson(route: Route, reply: Reply): Promise<void> {
  if (reply.body === undefined) {
    await route.fulfill({ status: reply.status });
    return;
  }
  await route.fulfill({
    status: reply.status,
    contentType: JSON_CONTENT_TYPE,
    body: JSON.stringify(reply.body),
  });
}

// Mọi POST tới `path` đều được ghi lại và trả `replies` theo thứ tự; hết danh sách thì trả phần tử cuối.
async function stubPost(
  page: Page,
  path: string,
  replies: readonly Reply[] = [NO_CONTENT]
): Promise<CallStub[]> {
  const calls: CallStub[] = [];
  await page.route((url) => url.pathname === path, async (route: Route) => {
    if (route.request().method() !== 'POST') {
      await route.continue();
      return;
    }
    calls.push({ path, body: route.request().postData() ?? '' });
    const lastReplyIndex = replies.length - LAST_REPLY_INDEX_OFFSET;
    await fulfillJson(route, replies[Math.min(calls.length - LAST_REPLY_INDEX_OFFSET, lastReplyIndex)]);
  });
  return calls;
}

const admin = (): SessionUser => ({
  id: 'admin-1',
  loginId: 'admin01',
  fullName: 'Quản trị viên Hệ thống Một',
  roles: ['SYSTEM_ADMIN'],
  classId: 'cls-1',
});

const student = (mustChangePassword: boolean): SessionUser => ({
  id: STUDENT_ID,
  loginId: STUDENT_LOGIN,
  fullName: STUDENT_FULL_NAME,
  roles: ['STUDENT'],
  classId: 'cls-1',
  mustChangePassword,
});

async function signInAs(page: Page, user: SessionUser): Promise<void> {
  // Đăng ký trước nên chạy sau các route cụ thể bên dưới: request API nào spec không giả lập thì bị ngắt
  // như khi backend tắt. Nếu không, backend thật đang bật sẽ trả 401 cho token giả và app tự đăng xuất.
  await page.route((url) => url.pathname.startsWith('/api/'), (route: Route) =>
    route.abort('connectionrefused')
  );
  await page.route((url) => url.pathname === AUTH_ME_API_PATH, (route: Route) =>
    fulfillJson(route, { status: HTTP_OK, body: user })
  );
  await page.route((url) => url.pathname === NOTIFICATIONS_API_PATH, (route: Route) =>
    fulfillJson(route, { status: HTTP_OK, body: { content: [], unreadCount: 0 } })
  );
  await page.route(EVENTS_API_GLOB, (route: Route) =>
    fulfillJson(route, {
      status: HTTP_OK,
      body: { content: [], totalElements: 0, totalPages: 0, size: PAGE_SIZE, number: FIRST_PAGE },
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

const sessionItem = (page: Page, key: string): Promise<string | null> =>
  page.evaluate((itemKey) => sessionStorage.getItem(itemKey), key);

const isAt = (path: string) => (url: URL): boolean => url.pathname === path;

async function fillNewPassword(scope: Page | Locator, password: string): Promise<void> {
  await scope.getByLabel(NEW_PASSWORD_LABEL, { exact: true }).fill(password);
  await scope.getByLabel(CONFIRM_PASSWORD_LABEL).fill(password);
}

// Độ dài các trường như dữ liệu thật (tên dài, email trường, tên lớp) để bố cục bị thử đúng mức.
const account = (overrides: Partial<AdminUser>): AdminUser => ({
  id: STUDENT_ID,
  loginId: STUDENT_LOGIN,
  fullName: STUDENT_FULL_NAME,
  studentCode: '4901040001',
  email: EMAIL,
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
  account({}),
  account({
    id: 'owner-1',
    loginId: OWNER_LOGIN,
    fullName: 'Trần Ngọc Minh Anh',
    studentCode: null,
    roles: ['EVENT_OWNER', 'STUDENT'],
    status: 'LOCKED',
    lastChange: {
      action: 'LOCK',
      at: '2026-12-17T02:30:00Z',
      actorId: 'admin-1',
      actorLoginId: 'admin01',
      actorFullName: 'Quản trị viên Hệ thống Một',
    },
  }),
];

const usersPage = (): AdminUserPage => ({
  content: accounts,
  totalElements: accounts.length,
  totalPages: 1,
  size: PAGE_SIZE,
  number: FIRST_PAGE,
});

const credentialLink = (purpose: 'ACTIVATION' | 'PASSWORD_RESET', email: string | null): AdminCredentialLinkResponse => ({
  userId: STUDENT_ID,
  purpose,
  link: purpose === 'ACTIVATION' ? ACTIVATION_LINK : RESET_LINK,
  expiresAt: '2026-12-23T01:30:00Z',
  email,
});

// Danh sách tài khoản trả về nguyên trạng; các endpoint phát liên kết trả `replies` theo đường dẫn.
async function stubUsers(page: Page, replies: Readonly<Record<string, Reply>> = {}): Promise<CallStub[]> {
  const calls: CallStub[] = [];
  await page.route((url) => url.pathname.startsWith(USERS_API_PATH), async (route: Route) => {
    if (route.request().method() === 'GET') {
      await fulfillJson(route, { status: HTTP_OK, body: usersPage() });
      return;
    }
    const path = new URL(route.request().url()).pathname;
    calls.push({ path, body: route.request().postData() ?? '' });
    await fulfillJson(route, replies[path] ?? NO_CONTENT);
  });
  return calls;
}

function rowOf(page: Page, loginId: string): Locator {
  return page.getByRole('table', { name: TABLE_NAME }).getByRole('row').filter({ hasText: loginId });
}

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

// Hộp thoại nằm gọn trong màn hình và trang không cuộn ngang.
async function expectFits(page: Page, dialog: Locator, width: number): Promise<void> {
  await expect(dialog).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(NO_REQUESTS);
  const box = await dialog.boundingBox();
  if (!box) throw new Error('Hộp thoại không hiện trên màn hình.');
  expect(box.x).toBeGreaterThanOrEqual(NO_REQUESTS);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
}

const weakPasswordRefusal: Reply = {
  status: HTTP_BAD_REQUEST,
  body: {
    code: 'VALIDATION_FAILED',
    message: WEAK_PASSWORD_MESSAGE,
    details: { fields: { newPassword: WEAK_PASSWORD_MESSAGE } },
  },
};

test.describe('Password pages and routes (QE-73)', () => {
  test('opens the public password pages without a session and sends /change-password to login', async ({
    page,
  }) => {
    await page.goto(FORGOT_PAGE_PATH);
    await expect(page.getByRole('heading', { name: FORGOT_TITLE })).toBeVisible();
    await expect(page).toHaveURL(isAt(FORGOT_PAGE_PATH));

    await page.goto(`${SET_PAGE_PATH}?token=${ACTIVATION_TOKEN}&purpose=${PURPOSE_ACTIVATION}`);
    await expect(page.getByRole('heading', { name: ACTIVATION_TITLE })).toBeVisible();
    await expect(page).toHaveURL(isAt(SET_PAGE_PATH));

    await page.goto(CHANGE_PAGE_PATH);
    await expect(page).toHaveURL(isAt(LOGIN_PAGE_PATH));
  });

  test('links to forgot-password from the login page', async ({ page }) => {
    await page.goto(LOGIN_PAGE_PATH);

    await page.getByRole('link', { name: FORGOT_LINK }).click();

    await expect(page).toHaveURL(isAt(FORGOT_PAGE_PATH));
    await expect(page.getByRole('heading', { name: FORGOT_TITLE })).toBeVisible();
  });
});

test.describe('Forgot password (QE-73)', () => {
  test('sends the trimmed email and shows the server message', async ({ page }) => {
    const calls = await stubPost(page, FORGOT_API_PATH, [
      { status: HTTP_ACCEPTED, body: { message: FORGOT_MESSAGE } },
    ]);

    await page.goto(FORGOT_PAGE_PATH);
    await page.getByLabel(EMAIL_LABEL, { exact: true }).fill(`  ${EMAIL}  `);
    await page.getByRole('button', { name: SEND_BUTTON }).click();

    await expect(page.getByRole('status')).toHaveText(FORGOT_MESSAGE);
    expect(calls).toEqual([
      { path: FORGOT_API_PATH, body: JSON.stringify({ email: EMAIL }) },
    ]);
    await expect(page.getByRole('button', { name: SEND_BUTTON })).toHaveCount(NO_REQUESTS);

    await page.getByRole('link', { name: BACK_TO_LOGIN_LINK }).click();
    await expect(page).toHaveURL(isAt(LOGIN_PAGE_PATH));
  });

  test('rejects a malformed email before sending anything', async ({ page }) => {
    const calls = await stubPost(page, FORGOT_API_PATH, [
      { status: HTTP_ACCEPTED, body: { message: FORGOT_MESSAGE } },
    ]);

    await page.goto(FORGOT_PAGE_PATH);
    await page.getByLabel(EMAIL_LABEL, { exact: true }).fill(STUDENT_LOGIN);
    await page.getByRole('button', { name: SEND_BUTTON }).click();

    await expect(page.getByText(EMAIL_FORMAT_MESSAGE)).toBeVisible();
    expect(calls).toHaveLength(NO_REQUESTS);
  });
});

test.describe('Set password from a link (QE-73)', () => {
  test('sets a new password with a reset link and leads to the login page', async ({ page }) => {
    const resetCalls = await stubPost(page, RESET_API_PATH);
    const activateCalls = await stubPost(page, ACTIVATE_API_PATH);

    await page.goto(`${SET_PAGE_PATH}?token=${RESET_TOKEN}&purpose=${PURPOSE_RESET}`);
    await expect(page.getByRole('heading', { name: RESET_TITLE })).toBeVisible();

    await fillNewPassword(page, NEW_PASSWORD);
    await page.getByRole('button', { name: RESET_TITLE }).click();

    await expect(page.getByRole('status')).toHaveText(RESET_DONE);
    await expect(page.getByLabel(NEW_PASSWORD_LABEL, { exact: true })).toHaveCount(NO_REQUESTS);
    expect(resetCalls).toEqual([
      { path: RESET_API_PATH, body: JSON.stringify({ token: RESET_TOKEN, newPassword: NEW_PASSWORD }) },
    ]);
    expect(activateCalls).toHaveLength(NO_REQUESTS);

    await page.getByRole('link', { name: LOGIN_LINK }).click();
    await expect(page).toHaveURL(isAt(LOGIN_PAGE_PATH));
  });

  test('activates an account with an activation link', async ({ page }) => {
    const resetCalls = await stubPost(page, RESET_API_PATH);
    const activateCalls = await stubPost(page, ACTIVATE_API_PATH);

    await page.goto(`${SET_PAGE_PATH}?token=${ACTIVATION_TOKEN}&purpose=${PURPOSE_ACTIVATION}`);
    await expect(page.getByRole('heading', { name: ACTIVATION_TITLE })).toBeVisible();

    await fillNewPassword(page, NEW_PASSWORD);
    await page.getByRole('button', { name: ACTIVATION_TITLE }).click();

    await expect(page.getByRole('status')).toHaveText(ACTIVATION_DONE);
    expect(activateCalls).toEqual([
      {
        path: ACTIVATE_API_PATH,
        body: JSON.stringify({ token: ACTIVATION_TOKEN, newPassword: NEW_PASSWORD }),
      },
    ]);
    expect(resetCalls).toHaveLength(NO_REQUESTS);
  });

  test('refuses a link without a token and sends nothing', async ({ page }) => {
    const resetCalls = await stubPost(page, RESET_API_PATH);

    await page.goto(`${SET_PAGE_PATH}?purpose=${PURPOSE_RESET}`);

    await expect(page.getByRole('alert')).toHaveText(INVALID_LINK_MESSAGE);
    await expect(page.getByLabel(NEW_PASSWORD_LABEL, { exact: true })).toHaveCount(NO_REQUESTS);
    expect(resetCalls).toHaveLength(NO_REQUESTS);
  });

  test('keeps the link usable when the server rejects a weak password', async ({ page }) => {
    // Lần đầu server trả lỗi yếu; lần thứ hai trả 204.
    const resetCalls = await stubPost(page, RESET_API_PATH, [weakPasswordRefusal, NO_CONTENT]);

    await page.goto(`${SET_PAGE_PATH}?token=${RESET_TOKEN}&purpose=${PURPOSE_RESET}`);

    // Mật khẩu yếu không tiêu thụ token: báo dưới ô nhập để nhập lại trên cùng liên kết.
    await fillNewPassword(page, WEAK_PASSWORD);
    await page.getByRole('button', { name: RESET_TITLE }).click();

    const newPassword = page.getByLabel(NEW_PASSWORD_LABEL, { exact: true });
    await expect(page.getByText(WEAK_PASSWORD_MESSAGE)).toBeVisible();
    await expect(newPassword).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('alert')).toHaveCount(NO_REQUESTS);
    expect(resetCalls).toHaveLength(1);

    await fillNewPassword(page, NEW_PASSWORD);
    await page.getByRole('button', { name: RESET_TITLE }).click();

    await expect(page.getByRole('status')).toHaveText(RESET_DONE);
    expect(resetCalls).toHaveLength(CALLS_AFTER_RETRY);
  });

  test('explains an unusable link and points to forgot password', async ({ page }) => {
    const unusableLink: Reply = {
      status: HTTP_BAD_REQUEST,
      body: { code: 'VALIDATION_FAILED', message: UNUSABLE_LINK_MESSAGE, details: {} },
    };
    await stubPost(page, RESET_API_PATH, [unusableLink]);

    await page.goto(`${SET_PAGE_PATH}?token=${RESET_TOKEN}&purpose=${PURPOSE_RESET}`);
    await fillNewPassword(page, NEW_PASSWORD);
    await page.getByRole('button', { name: RESET_TITLE }).click();

    const alert = page.getByRole('alert');
    await expect(alert).toContainText(UNUSABLE_LINK_MESSAGE);
    // Token đã chết thì không còn gì để gửi lại ở trang này.
    await expect(page.getByRole('button', { name: RESET_TITLE })).toHaveCount(NO_REQUESTS);
    await alert.getByRole('link', { name: FORGOT_TITLE }).click();
    await expect(page).toHaveURL(isAt(FORGOT_PAGE_PATH));
  });
});

test.describe('Change password (QE-73)', () => {
  test('changes the password from the sidebar, clears the session and says so on the login page', async ({
    page,
  }) => {
    await signInAs(page, student(false));
    const changeCalls = await stubPost(page, CHANGE_API_PATH);
    const logoutCalls = await stubPost(page, LOGOUT_API_PATH);

    await page.goto(EVENTS_PAGE_PATH);
    await page.getByRole('link', { name: CHANGE_BUTTON }).click();
    await expect(page).toHaveURL(isAt(CHANGE_PAGE_PATH));
    await expect(page.getByRole('heading', { name: CHANGE_BUTTON })).toBeVisible();
    await expect(page.getByLabel(CURRENT_PASSWORD_LABEL)).toBeVisible();

    await page.getByLabel(CURRENT_PASSWORD_LABEL).fill(CURRENT_PASSWORD);
    await fillNewPassword(page, NEW_PASSWORD);
    await page.getByRole('button', { name: CHANGE_BUTTON }).click();

    await expect(page).toHaveURL(isAt(LOGIN_PAGE_PATH));
    await expect(page.getByRole('status')).toHaveText(CHANGE_NOTICE);
    expect(changeCalls).toEqual([
      {
        path: CHANGE_API_PATH,
        body: JSON.stringify({ currentPassword: CURRENT_PASSWORD, newPassword: NEW_PASSWORD }),
      },
    ]);
    // Server đã thu hồi phiên: không gọi logout bằng token cũ, vì 401 sẽ đè thông báo thành công.
    expect(logoutCalls).toHaveLength(NO_REQUESTS);
    expect(await sessionItem(page, TOKEN_KEY)).toBeNull();
    expect(await sessionItem(page, USER_KEY)).toBeNull();
  });

  test('keeps the session when the current password is wrong', async ({ page }) => {
    const wrongCurrent: Reply = {
      status: HTTP_BAD_REQUEST,
      body: {
        code: 'VALIDATION_FAILED',
        message: WRONG_CURRENT_MESSAGE,
        details: { fields: { currentPassword: WRONG_CURRENT_MESSAGE } },
      },
    };
    await signInAs(page, student(false));
    const changeCalls = await stubPost(page, CHANGE_API_PATH, [wrongCurrent]);
    const logoutCalls = await stubPost(page, LOGOUT_API_PATH);

    await page.goto(CHANGE_PAGE_PATH);
    await page.getByLabel(CURRENT_PASSWORD_LABEL).fill(WRONG_PASSWORD);
    await fillNewPassword(page, NEW_PASSWORD);
    await page.getByRole('button', { name: CHANGE_BUTTON }).click();

    await expect(page.getByText(WRONG_CURRENT_MESSAGE)).toBeVisible();
    await expect(page).toHaveURL(isAt(CHANGE_PAGE_PATH));
    expect(changeCalls).toHaveLength(1);
    expect(logoutCalls).toHaveLength(NO_REQUESTS);
    expect(await sessionItem(page, TOKEN_KEY)).toBe(MOCK_TOKEN);
  });

  test('makes an account with mustChangePassword change it before opening any other page', async ({
    page,
  }) => {
    await signInAs(page, student(true));
    const changeCalls = await stubPost(page, CHANGE_API_PATH);

    await page.goto(EVENTS_PAGE_PATH);
    await expect(page).toHaveURL(isAt(CHANGE_PAGE_PATH));
    await expect(page.getByRole('heading', { name: CHANGE_BUTTON })).toBeVisible();
    await expect(page.getByRole('status')).toContainText(FORCED_NOTICE);
    await expect(page.getByLabel(CURRENT_PASSWORD_LABEL)).toHaveCount(NO_REQUESTS);

    await fillNewPassword(page, NEW_PASSWORD);
    await page.getByRole('button', { name: CHANGE_BUTTON }).click();

    await expect(page).toHaveURL(isAt(LOGIN_PAGE_PATH));
    await expect(page.getByRole('status')).toHaveText(CHANGE_NOTICE);
    expect(changeCalls).toEqual([
      { path: CHANGE_API_PATH, body: JSON.stringify({ newPassword: NEW_PASSWORD }) },
    ]);
  });
});

test.describe('Admin issues credential links (QE-73)', () => {
  test('issues an activation link, shows it once and copies it for the administrator', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await signInAs(page, admin());
    const calls = await stubUsers(page, {
      [ACTIVATION_LINK_API_PATH]: {
        status: HTTP_OK,
        body: credentialLink('ACTIVATION', EMAIL),
      },
    });

    await page.goto(ADMIN_PAGE_PATH);
    await expect(
      rowOf(page, OWNER_LOGIN).getByRole('button', { name: ISSUE_BUTTON, exact: true })
    ).toHaveCount(NO_REQUESTS);
    const opener = rowOf(page, STUDENT_LOGIN).getByRole('button', { name: ISSUE_BUTTON, exact: true });
    await opener.click();

    const dialog = page.getByRole('dialog');
    const activationChoice = dialog.getByRole('radio', { name: ACTIVATION_CHOICE, exact: true });
    const confirm = dialog.getByRole('button', { name: ISSUE_BUTTON, exact: true });
    await expect(
      dialog.getByRole('heading', { name: `Phát liên kết cho ${STUDENT_FULL_NAME}` })
    ).toBeVisible();
    await expect(confirm).toBeDisabled();
    await expect(activationChoice).toBeFocused();

    await activationChoice.check();
    await confirm.click();

    const linkInput = dialog.getByRole('textbox', { name: LINK_FIELD_NAME });
    await expect(linkInput).toHaveValue(ACTIVATION_LINK);
    await expect(linkInput).toHaveAttribute('readonly', '');
    await expect(linkInput).toBeFocused();
    await expect(dialog).toContainText(LINK_EXPIRY_TEXT);
    await expect(dialog).toContainText(EMAIL_NOTE);
    expect(calls).toEqual([{ path: ACTIVATION_LINK_API_PATH, body: '' }]);

    await dialog.getByRole('button', { name: COPY_BUTTON }).click();
    await expect(dialog.getByRole('button', { name: COPIED_BUTTON })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ACTIVATION_LINK);

    // Liên kết chỉ hiện một lần nên Escape không đóng được; đóng xong thì focus quay về nút đã mở.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: CLOSE_BUTTON }).click();
    await expect(dialog).toHaveCount(NO_REQUESTS);
    await expect(opener).toBeFocused();
  });

  test('shows the server refusal, lets the administrator pick again and issues a reset link', async ({
    page,
  }) => {
    const alreadySet: Reply = {
      status: HTTP_BAD_REQUEST,
      body: {
        code: 'VALIDATION_FAILED',
        message: ALREADY_SET_MESSAGE,
        details: { reason: 'PASSWORD_ALREADY_SET' },
      },
    };
    await signInAs(page, admin());
    const calls = await stubUsers(page, {
      [ACTIVATION_LINK_API_PATH]: alreadySet,
      [RESET_LINK_API_PATH]: { status: HTTP_OK, body: credentialLink(PURPOSE_RESET, null) },
    });

    await page.goto(ADMIN_PAGE_PATH);
    await rowOf(page, STUDENT_LOGIN).getByRole('button', { name: ISSUE_BUTTON, exact: true }).click();

    const dialog = page.getByRole('dialog');
    const activationChoice = dialog.getByRole('radio', { name: ACTIVATION_CHOICE, exact: true });
    const confirm = dialog.getByRole('button', { name: ISSUE_BUTTON, exact: true });
    await activationChoice.check();
    await confirm.click();

    await expect(dialog.getByRole('alert')).toContainText(ALREADY_SET_MESSAGE);
    await expect(dialog.getByRole('textbox')).toHaveCount(NO_REQUESTS);

    await dialog.getByRole('button', { name: RETRY_BUTTON }).click();
    await expect(dialog.getByRole('alert')).toHaveCount(NO_REQUESTS);
    await expect(confirm).toBeDisabled();
    await expect(activationChoice).toBeFocused();

    await dialog.getByRole('radio', { name: RESET_CHOICE, exact: true }).check();
    await confirm.click();

    await expect(dialog.getByRole('textbox', { name: LINK_FIELD_NAME })).toHaveValue(RESET_LINK);
    await expect(dialog).toContainText(NO_EMAIL_NOTE);
    expect(calls.map((call) => call.path)).toEqual([ACTIVATION_LINK_API_PATH, RESET_LINK_API_PATH]);
  });

  test('keeps the link dialog readable on a phone screen', async ({ page }) => {
    await page.setViewportSize({ width: PHONE_WIDTH, height: PHONE_HEIGHT });
    await signInAs(page, admin());
    await stubUsers(page, {
      [ACTIVATION_LINK_API_PATH]: {
        status: HTTP_OK,
        body: credentialLink('ACTIVATION', EMAIL),
      },
    });

    await page.goto(ADMIN_PAGE_PATH);
    await rowOf(page, STUDENT_LOGIN).getByRole('button', { name: ISSUE_BUTTON, exact: true }).click();

    const dialog = page.getByRole('dialog');
    await expectFits(page, dialog, PHONE_WIDTH);
    await dialog.getByRole('radio', { name: ACTIVATION_CHOICE, exact: true }).check();
    await dialog.getByRole('button', { name: ISSUE_BUTTON, exact: true }).click();

    await expect(dialog.getByRole('textbox', { name: LINK_FIELD_NAME })).toHaveValue(ACTIVATION_LINK);
    await expectFits(page, dialog, PHONE_WIDTH);
  });
});
