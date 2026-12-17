import { test, expect } from '@playwright/test';
import type { Locator, Page, Request, Route } from '@playwright/test';
import type { UserRole } from '../src/features/auth/types';
import type {
  EventDetail,
  EventParticipantItem,
  EventParticipantsPage,
} from '../src/features/events/types';

const EVENT_ID = 'evt-75-1';
const QR_PAGE_PATH = `/events/${EVENT_ID}/qr`;
const EVENT_API_PATH = `/api/v1/events/${EVENT_ID}`;
const QR_API_PATH = `/api/v1/events/${EVENT_ID}/qr`;
const PARTICIPANTS_API_PATH = `/api/v1/events/${EVENT_ID}/participants`;
const AUTH_ME_API_PATH = '/api/v1/auth/me';
const NOTIFICATIONS_API_PATH = '/api/v1/me/notifications';
const TOKEN_KEY = 'qnu_events_access_token';
const USER_KEY = 'qnu_events_user_info';
const MOCK_TOKEN = 'mock_participants_token';
const PANEL_ID = 'event-participants-panel';
const SUMMARY_NAME = 'Tổng quan người tham gia';
const TOGGLE_NAME = 'Theo dõi người tham gia';
const CLOSE_NAME = 'Đóng bảng theo dõi';
const TABLE_NAME = 'Danh sách người tham gia';
const STATUS_FILTER_NAME = 'Trạng thái đăng ký';
const ATTENDANCE_FILTER_NAME = 'Trạng thái điểm danh';
const SEARCH_NAME = 'Tìm theo MSSV hoặc họ tên';
const NEXT_PAGE_NAME = 'Trang sau';
const ACCEPTED_NAME = 'Nguyễn Văn A';
const PENDING_NAME = 'Trần Thị B';
const WAITING_NAME = 'Lê Văn C';
const QR_SCAN_HEADING = 'Quét mã QR bằng ứng dụng QNU-Events';
// Dài như mã thật của server: chuỗi dài khiến cột mã QR không thu hẹp dưới 592px được.
const QR_TOKEN = 'qr1.evt-75-1.725bfbd1-c37f-497f-839a-dcf7d1daea11.119835555.5CAF9b01';
const JSON_CONTENT_TYPE = 'application/json';
const PAGE_SIZE = 20;
const FIRST_PAGE = 0;
const SECOND_PAGE = 1;
const FIRST_REQUEST = 1;
const TOTAL_PAGES = 3;
const TOTAL_ELEMENTS = 45;
const REGISTERED_COUNT = 38;
const WAITING_COUNT = 2;
const CHECKED_IN_COUNT = 12;
const CHECKED_IN_LATER_COUNT = 13;
const PENDING_COUNT = 1;
const WAIT_ORDER = 3;
const OWNED_REGISTERED_COUNT = 40;
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
const FIXTURE_POINTS = 5;
const FIXTURE_QUOTA = 100;
const FIXTURE_ROTATION_SECONDS = 10;
const FIXTURE_GRACE_SECONDS = 3;
const FIXTURE_VERSION = 1;
const FIXTURE_EPOCH = 100;
const FIXTURE_VALID_SECONDS = 8;
const FIXTURE_OWNER_ID = 'owner-uuid-75';
const FIXTURE_CLASS_ID = 'k49-cntt1';
const MS_PER_SECOND = 1000;
const REFRESH_WAIT_MS = 12_000;
const THIN_WIDTH = 320;
const THIN_HEIGHT = 640;
const MEDIUM_WIDTH = 768;
const MEDIUM_HEIGHT = 1024;
const WIDE_WIDTH = 1280;
const WIDE_HEIGHT = 800;
const SMALL_DESKTOP_WIDTH = 1024;
const SMALL_DESKTOP_HEIGHT = 768;

interface SessionUser {
  readonly id: string;
  readonly loginId: string;
  readonly fullName: string;
  readonly roles: readonly UserRole[];
  readonly classId: string;
}

interface ParticipantsReply {
  readonly status: number;
  readonly body: unknown;
}

interface QrToken {
  readonly token: string;
  readonly epoch: number;
  readonly validUntil: string;
  readonly rotationSeconds: number;
  readonly serverTime: string;
}

const pathIs =
  (path: string) =>
  (url: URL): boolean =>
    url.pathname === path;

async function fulfillJson(route: Route, status: number, body: unknown): Promise<void> {
  await route.fulfill({ status, contentType: JSON_CONTENT_TYPE, body: JSON.stringify(body) });
}

const ok = (body: unknown): ParticipantsReply => ({ status: HTTP_OK, body });

const last = (requests: readonly URLSearchParams[]): URLSearchParams =>
  requests[requests.length - 1];

const paramsOf = (request: Request): URLSearchParams => new URL(request.url()).searchParams;

// Đăng nhập sẵn bằng phiên giả; mọi API đều được thay bằng câu trả lời giả, không gọi backend thật.
async function signInAs(page: Page, roles: readonly UserRole[]): Promise<void> {
  const user: SessionUser = {
    id: 'e2e-participants-user',
    loginId: 'e2e_participants',
    fullName: 'Người thử danh sách',
    roles,
    classId: FIXTURE_CLASS_ID,
  };
  await page.route(pathIs(AUTH_ME_API_PATH), (route: Route) => fulfillJson(route, HTTP_OK, user));
  await page.route(pathIs(NOTIFICATIONS_API_PATH), (route: Route) =>
    fulfillJson(route, HTTP_OK, { content: [], unreadCount: 0 })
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

function qrToken(): QrToken {
  const now = Date.now();
  return {
    token: QR_TOKEN,
    epoch: FIXTURE_EPOCH,
    validUntil: new Date(now + FIXTURE_VALID_SECONDS * MS_PER_SECOND).toISOString(),
    rotationSeconds: FIXTURE_ROTATION_SECONDS,
    serverTime: new Date(now).toISOString(),
  };
}

async function stubEventAndQr(page: Page): Promise<void> {
  const event: EventDetail = {
    id: EVENT_ID,
    title: 'QE-75 e2e — Hội thảo viết phần mềm',
    location: 'Hội trường B',
    startAt: '2026-12-18T08:00:00Z',
    endAt: '2026-12-18T11:00:00Z',
    registrationDeadline: '2026-12-17T23:59:59Z',
    attendanceOpenAt: '2026-12-18T07:45:00Z',
    attendanceCloseAt: '2026-12-18T11:15:00Z',
    attendanceMethod: 'DYNAMIC_QR',
    qrRotationSeconds: FIXTURE_ROTATION_SECONDS,
    qrGraceSeconds: FIXTURE_GRACE_SECONDS,
    quotaTotal: FIXTURE_QUOTA,
    registeredCount: OWNED_REGISTERED_COUNT,
    remainingQuota: FIXTURE_QUOTA - OWNED_REGISTERED_COUNT,
    registrationOpen: false,
    attendanceOpen: true,
    status: 'PUBLISHED',
    activityType: 'Workshop',
    activityPoints: FIXTURE_POINTS,
    ownerId: FIXTURE_OWNER_ID,
    audienceClassIds: [FIXTURE_CLASS_ID],
    version: FIXTURE_VERSION,
  };
  await page.route(pathIs(EVENT_API_PATH), (route: Route) => fulfillJson(route, HTTP_OK, event));
  await page.route(pathIs(QR_API_PATH), (route: Route) => fulfillJson(route, HTTP_OK, qrToken()));
}

// Trả về danh sách tham số của các yêu cầu GET /participants đã nhận.
async function stubParticipants(
  page: Page,
  reply: (params: URLSearchParams) => ParticipantsReply
): Promise<URLSearchParams[]> {
  const requests: URLSearchParams[] = [];
  await page.route(pathIs(PARTICIPANTS_API_PATH), async (route: Route) => {
    const params = paramsOf(route.request());
    requests.push(params);
    const response = reply(params);
    await fulfillJson(route, response.status, response.body);
  });
  return requests;
}

const NOT_FOUND_MESSAGE = 'Không tìm thấy sự kiện hoặc bạn không phải chủ sự kiện này.';

const person = (overrides: Partial<EventParticipantItem>): EventParticipantItem => ({
  studentId: 'sv-1',
  studentCode: 'SV001',
  fullName: ACCEPTED_NAME,
  className: 'K49CNTT1',
  status: 'REGISTERED',
  attendanceStatus: 'ACCEPTED',
  attendanceMethod: 'DYNAMIC_QR',
  attendanceAt: '2026-12-18T01:02:03Z',
  registeredAt: '2026-12-10T01:00:00Z',
  ...overrides,
});

// Ba người: đã điểm danh, chờ duyệt minh chứng, đang ở danh sách chờ và chưa điểm danh.
const people = (): EventParticipantItem[] => [
  person({}),
  person({
    studentId: 'sv-2',
    fullName: PENDING_NAME,
    attendanceStatus: 'PENDING',
    attendanceMethod: 'EVIDENCE',
  }),
  person({
    studentId: 'sv-3',
    fullName: WAITING_NAME,
    status: 'WAITING_LIST',
    waitOrder: WAIT_ORDER,
    attendanceStatus: 'NOT_CHECKED_IN',
    attendanceMethod: undefined,
    attendanceAt: undefined,
  }),
];

function rosterPage(params: URLSearchParams, checkedIn = CHECKED_IN_COUNT): EventParticipantsPage {
  return {
    content: people(),
    totalElements: TOTAL_ELEMENTS,
    totalPages: TOTAL_PAGES,
    size: PAGE_SIZE,
    number: Number(params.get('page')),
    counters: {
      registered: REGISTERED_COUNT,
      waitingList: WAITING_COUNT,
      checkedIn,
      pendingEvidence: PENDING_COUNT,
    },
  };
}

const summary = (page: Page): Locator => page.getByRole('region', { name: SUMMARY_NAME });
const rosterTable = (page: Page): Locator => page.getByRole('table', { name: TABLE_NAME });
const panel = (page: Page): Locator => page.locator(`#${PANEL_ID}`);
const scanHeading = (page: Page): Locator => page.getByRole('heading', { name: QR_SCAN_HEADING });

async function openRoster(page: Page): Promise<void> {
  await page.getByRole('button', { name: TOGGLE_NAME }).click();
  await expect(rosterTable(page)).toBeVisible();
}

type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Phần tử không hiện trên màn hình.');
  return box;
}

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

// Đợi trình duyệt vẽ lại một khung hình sau khi đổi cỡ cửa sổ.
async function nextPaint(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  );
}

test.describe('Event participants monitor (QE-75)', () => {
  test('shows the live counters right away and keeps the roster closed until the owner opens it', async ({
    page,
  }) => {
    await signInAs(page, ['EVENT_OWNER']);
    await stubEventAndQr(page);
    const requests = await stubParticipants(page, (params) => ok(rosterPage(params)));

    await page.goto(QR_PAGE_PATH);

    await expect(summary(page)).toContainText(`Đã điểm danh${CHECKED_IN_COUNT}`);
    await expect(page.getByText(QR_TOKEN)).toBeVisible();
    await expect(rosterTable(page)).toHaveCount(0);
    await expect(page.getByText(PENDING_NAME, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: TOGGLE_NAME })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(Object.fromEntries(last(requests))).toEqual({
      page: String(FIRST_PAGE),
      size: String(PAGE_SIZE),
    });
  });

  test('opens the roster beside the QR code and shows every status as the server sent it', async ({
    page,
  }) => {
    await signInAs(page, ['EVENT_OWNER']);
    await stubEventAndQr(page);
    await stubParticipants(page, (params) => ok(rosterPage(params)));
    await page.goto(QR_PAGE_PATH);

    await openRoster(page);

    const table = rosterTable(page);
    const pendingRow = table.getByRole('row').filter({ hasText: PENDING_NAME });
    await expect(pendingRow.getByText('Chờ duyệt', { exact: true })).toBeVisible();
    await expect(pendingRow.getByText('Đã điểm danh', { exact: true })).toHaveCount(0);
    const waitingRow = table.getByRole('row').filter({ hasText: WAITING_NAME });
    await expect(waitingRow.getByText(`Thứ tự chờ: ${WAIT_ORDER}`, { exact: true })).toBeVisible();
    await expect(scanHeading(page)).toBeVisible();

    await page.getByRole('button', { name: CLOSE_NAME }).click();

    await expect(table).toHaveCount(0);
    await expect(scanHeading(page)).toBeVisible();
  });

  test('sends the roster filters to the server in uppercase and starts again from the first page', async ({
    page,
  }) => {
    await signInAs(page, ['EVENT_OWNER']);
    await stubEventAndQr(page);
    const requests = await stubParticipants(page, (params) => ok(rosterPage(params)));
    await page.goto(QR_PAGE_PATH);
    await openRoster(page);

    await page.getByRole('button', { name: NEXT_PAGE_NAME }).click();
    await expect.poll(() => last(requests).get('page')).toBe(String(SECOND_PAGE));

    await page.getByRole('combobox', { name: ATTENDANCE_FILTER_NAME }).selectOption({
      label: 'Chưa điểm danh',
    });
    await page.getByRole('combobox', { name: STATUS_FILTER_NAME }).selectOption({
      label: 'Danh sách chờ',
    });
    await page.getByRole('searchbox', { name: SEARCH_NAME }).fill('nguyen');

    await expect.poll(() => Object.fromEntries(last(requests))).toEqual({
      page: String(FIRST_PAGE),
      size: String(PAGE_SIZE),
      status: 'WAITING_LIST',
      attendance: 'NOT_CHECKED_IN',
      q: 'nguyen',
    });
  });

  test('explains when the event cannot be seen by this owner and keeps the QR code on screen', async ({
    page,
  }) => {
    await signInAs(page, ['EVENT_OWNER']);
    await stubEventAndQr(page);
    await stubParticipants(page, () => ({
      status: HTTP_NOT_FOUND,
      body: { code: 'NOT_FOUND', message: 'Thông báo từ server.' },
    }));
    await page.goto(QR_PAGE_PATH);

    await expect(page.getByRole('alert')).toContainText(NOT_FOUND_MESSAGE);
    await expect(page.getByText(QR_TOKEN)).toBeVisible();
  });

  test('refreshes the counters by itself while the page stays open', async ({ page }) => {
    await signInAs(page, ['EVENT_OWNER']);
    await stubEventAndQr(page);
    const served = { count: FIRST_PAGE };
    await stubParticipants(page, (params) => {
      served.count += 1;
      return ok(
        rosterPage(params, served.count === FIRST_REQUEST ? CHECKED_IN_COUNT : CHECKED_IN_LATER_COUNT)
      );
    });
    await page.goto(QR_PAGE_PATH);

    await expect(summary(page)).toContainText(`Đã điểm danh${CHECKED_IN_COUNT}`, {
      timeout: REFRESH_WAIT_MS,
    });
    await expect(summary(page)).toContainText(`Đã điểm danh${CHECKED_IN_LATER_COUNT}`, {
      timeout: REFRESH_WAIT_MS,
    });
  });

  test('places the roster beside the QR code on a wide screen and above it on a narrow one', async ({
    page,
  }) => {
    await signInAs(page, ['EVENT_OWNER']);
    await stubEventAndQr(page);
    await stubParticipants(page, (params) => ok(rosterPage(params)));
    await page.setViewportSize({ width: WIDE_WIDTH, height: WIDE_HEIGHT });
    await page.goto(QR_PAGE_PATH);
    await openRoster(page);

    const widePanel = await boxOf(panel(page));
    const wideHeading = await boxOf(scanHeading(page));
    expect(widePanel.x).toBeGreaterThanOrEqual(wideHeading.x + wideHeading.width);

    await page.setViewportSize({ width: MEDIUM_WIDTH, height: MEDIUM_HEIGHT });
    await nextPaint(page);

    // Màn hẹp xếp thành một cột: bảng phải hiện ngay dưới dải bộ đếm, không giấu sau mã QR.
    const narrowPanel = await boxOf(panel(page));
    const narrowHeading = await boxOf(scanHeading(page));
    expect(narrowPanel.y + narrowPanel.height).toBeLessThanOrEqual(narrowHeading.y);
  });

  test('stacks the roster above the QR code and adds no sideways scrolling on a 1024px wide screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: SMALL_DESKTOP_WIDTH, height: SMALL_DESKTOP_HEIGHT });
    await signInAs(page, ['EVENT_OWNER']);
    await stubEventAndQr(page);
    await stubParticipants(page, (params) => ok(rosterPage(params)));
    await page.goto(QR_PAGE_PATH);
    await expect(page.getByText(QR_TOKEN)).toBeVisible();

    const overflowWhileClosed = await horizontalOverflow(page);
    await openRoster(page);

    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(overflowWhileClosed);
    const smallPanel = await boxOf(panel(page));
    const smallHeading = await boxOf(scanHeading(page));
    expect(smallPanel.y + smallPanel.height).toBeLessThanOrEqual(smallHeading.y);
  });

  test('keeps the open roster from adding horizontal scrolling on a 320px wide screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: THIN_WIDTH, height: THIN_HEIGHT });
    await signInAs(page, ['EVENT_OWNER']);
    await stubEventAndQr(page);
    await stubParticipants(page, (params) => ok(rosterPage(params)));
    await page.goto(QR_PAGE_PATH);
    await expect(page.getByText(QR_TOKEN)).toBeVisible();

    const overflowWhileClosed = await horizontalOverflow(page);
    await openRoster(page);

    await expect(rosterTable(page).getByText(ACCEPTED_NAME, { exact: true })).toBeVisible();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(overflowWhileClosed);
  });
});
