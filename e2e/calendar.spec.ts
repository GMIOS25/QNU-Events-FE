import { test, expect } from '@playwright/test';
import type { Locator, Page, Request, Route } from '@playwright/test';
import type { UserRole } from '../src/features/auth/types';
import type { CalendarEventItem, EventDetail } from '../src/features/events/types';

const CALENDAR_PAGE_PATH = '/calendar';
const EVENTS_PAGE_PATH = '/events';
const UNAUTHORIZED_PAGE_PATH = '/unauthorized';
const EVENTS_API_PATH = '/api/v1/events';
const CALENDAR_API_PATH = '/api/v1/events/calendar';
const AUTH_ME_API_PATH = '/api/v1/auth/me';
const NOTIFICATIONS_API_PATH = '/api/v1/me/notifications';
const TOKEN_KEY = 'qnu_events_access_token';
const USER_KEY = 'qnu_events_user_info';
const MOCK_TOKEN = 'mock_calendar_token';
const SEMINAR_ID = 'evt-cal-1';
const CANCELLED_ID = 'evt-cal-2';
const DRAFT_ID = 'evt-cal-3';
const SEMINAR_TITLE = 'QE-105 e2e — Hội thảo Trí tuệ Nhân tạo';
const CANCELLED_TITLE = 'QE-105 e2e — Ngày hội việc làm';
const DRAFT_TITLE = 'QE-105 e2e — Sự kiện còn bản nháp';
const SEMINAR_LOCATION = 'Hội trường B';
const CANCEL_REASON = 'Phòng họp bị sự cố điện.';
const REJECTED_WINDOW_MESSAGE = 'Lịch WEEK chỉ tra được tối đa 7 ngày.';
const MAIN_NAV_NAME = 'Điều hướng chính';
const CALENDAR_LINK_NAME = 'Lịch sự kiện';
const ACTIVE_LINK_CLASS = 'bg-[#E5F4FC]';
const EMPTY_RANGE_NOTICE = 'Không có sự kiện trong khoảng này';
const ADVISOR_NOTE = 'chưa mở được trang chi tiết sự kiện';
const JSON_CONTENT_TYPE = 'application/json';
const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const DAY_MS = 86_400_000;
const MS_PER_HOUR = 3_600_000;
const VIETNAM_OFFSET_HOURS = 7;
const DAYS_PER_WEEK = 7;
const DAYS_IN_MONTH_GRID = 42;
const THIN_WIDTH = 320;
const THIN_HEIGHT = 640;
const STACKED_COLUMNS = 1;
const DEFAULT_PAGE_SIZE = 20;
const REQUESTS_AFTER_RETRY = 2;
const FIRST_OF_MONTH = 1;
const TWO_DIGITS = 2;
const MORNING_START_HOUR = 8;
const MORNING_START_MINUTE = 0;
const MORNING_END_HOUR = 11;
const MORNING_END_MINUTE = 30;
const AFTERNOON_START_HOUR = 13;
const AFTERNOON_END_HOUR = 17;
const FIXTURE_POINTS = 5;
const FIXTURE_QUOTA = 100;
const FIXTURE_REGISTERED = 1;
const FIXTURE_ROTATION_SECONDS = 10;
const FIXTURE_GRACE_SECONDS = 3;
const FIXTURE_VERSION = 1;
const FIXTURE_OWNER_ID = 'owner-uuid-01';
const FIXTURE_CLASS_ID = 'k49-cntt1';

interface SessionUser {
  readonly id: string;
  readonly loginId: string;
  readonly fullName: string;
  readonly roles: readonly UserRole[];
  readonly classId: string;
}

interface CalendarReply {
  readonly status: number;
  readonly body: unknown;
}

interface EventSpec {
  readonly id: string;
  readonly title: string;
  readonly status: CalendarEventItem['status'];
  readonly startAt: string;
  readonly endAt: string;
  readonly cancelReason?: string;
}

const pad = (value: number): string => String(value).padStart(TWO_DIGITS, '0');

const pathIs =
  (path: string) =>
  (url: URL): boolean =>
    url.pathname === path;

async function fulfillJson(route: Route, status: number, body: unknown): Promise<void> {
  await route.fulfill({ status, contentType: JSON_CONTENT_TYPE, body: JSON.stringify(body) });
}

const isCalendarRequest = (request: Request): boolean =>
  pathIs(CALENDAR_API_PATH)(new URL(request.url()));

const searchParamsOf = (request: Request): URLSearchParams => new URL(request.url()).searchParams;

// Mọi API đều được thay bằng câu trả lời giả, không gọi backend thật.
// Đăng nhập sẵn bằng phiên giả; mọi API đều được thay bằng câu trả lời giả, không gọi backend thật.
async function signInAs(page: Page, roles: readonly UserRole[]): Promise<void> {
  const user: SessionUser = {
    id: 'e2e-calendar-user',
    loginId: 'e2e_calendar',
    fullName: 'Người thử lịch',
    roles,
    classId: FIXTURE_CLASS_ID,
  };
  await page.route(pathIs(AUTH_ME_API_PATH), (route) => fulfillJson(route, HTTP_OK, user));
  await page.route(pathIs(NOTIFICATIONS_API_PATH), (route) =>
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

async function stubEventsList(page: Page): Promise<void> {
  await page.route(pathIs(EVENTS_API_PATH), (route) =>
    fulfillJson(route, HTTP_OK, {
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: DEFAULT_PAGE_SIZE,
      number: 0,
    })
  );
}

// Trả về danh sách tham số của các yêu cầu GET /events/calendar đã nhận.
async function stubCalendar(
  page: Page,
  reply: (params: URLSearchParams) => CalendarReply
): Promise<URLSearchParams[]> {
  const requests: URLSearchParams[] = [];
  await page.route(pathIs(CALENDAR_API_PATH), async (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    const response = reply(params);
    await fulfillJson(route, response.status, response.body);
  });
  return requests;
}

const ok = (body: unknown): CalendarReply => ({ status: HTTP_OK, body });

const last = (requests: readonly URLSearchParams[]): URLSearchParams =>
  requests[requests.length - 1];

const dayRegions = (page: Page): Locator => page.getByRole('main').getByRole('region');

const todaySection = (page: Page): Locator => page.locator('section[aria-current="date"]');

const weekLabel = (mondayOffset: number): string =>
  `${dayMonthYear(mondayOffset)} – ${dayMonthYear(mondayOffset + DAYS_PER_WEEK - 1)}`;

interface VietnamDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

// Hôm nay theo lịch Việt Nam, đọc qua Intl nên không phụ thuộc múi giờ của máy chạy test.
function vietnamToday(): VietnamDate {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: VIETNAM_TIME_ZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(new Date());
  const part = (type: string): number => Number(parts.find((item) => item.type === type)?.value);
  return { year: part('year'), month: part('month'), day: part('day') };
}

// 00:00 của một ngày lịch Việt Nam, dạng ISO.
function vietnamMidnightOn(year: number, month: number, day: number): string {
  return new Date(
    Date.UTC(year, month - 1, day) - VIETNAM_OFFSET_HOURS * MS_PER_HOUR
  ).toISOString();
}

// 00:00 của ngày cách hôm nay `daysFromToday` ngày, dạng ISO.
function vietnamMidnight(daysFromToday: number): string {
  const { year, month, day } = vietnamToday();
  return vietnamMidnightOn(year, month, day + daysFromToday);
}

// `hour` giờ `minute` phút của ngày cách hôm nay `daysFromToday` ngày, dạng ISO.
function vietnamTime(daysFromToday: number, hour: number, minute = 0): string {
  const { year, month, day } = vietnamToday();
  return new Date(
    Date.UTC(year, month - 1, day + daysFromToday, hour - VIETNAM_OFFSET_HOURS, minute)
  ).toISOString();
}

// dd/mm/yyyy của ngày cách hôm nay `daysFromToday` ngày.
function dayMonthYear(daysFromToday: number): string {
  const date = new Date(
    Date.parse(vietnamMidnight(daysFromToday)) + VIETNAM_OFFSET_HOURS * MS_PER_HOUR
  );
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
}

// Thứ trong tuần của ngày lịch Việt Nam chứa `instant`: 0 = thứ Hai … 6 = Chủ Nhật.
function weekdayOf(instant: string): number {
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: VIETNAM_TIME_ZONE,
    weekday: 'short',
  }).format(new Date(instant));
  const index = WEEKDAYS.indexOf(weekday);
  if (index === -1) throw new Error(`Không nhận ra tên thứ: ${weekday}`);
  return index;
}

const windowDays = (params: URLSearchParams): number =>
  Math.round(
    (Date.parse(params.get('to') ?? '') - Date.parse(params.get('from') ?? '')) / DAY_MS
  );

function calendarItem(spec: EventSpec): CalendarEventItem {
  return {
    id: spec.id,
    title: spec.title,
    location: SEMINAR_LOCATION,
    startAt: spec.startAt,
    endAt: spec.endAt,
    status: spec.status,
    activityType: 'Hội thảo học thuật',
    activityPoints: FIXTURE_POINTS,
    cancelReason: spec.cancelReason ?? null,
    myRegistrationStatus: null,
  };
}

// Sự kiện mẫu nằm ở hôm nay nên luôn thuộc tuần và tháng đang mở, bất kể chạy thử vào thứ nào.
const seminar = (): CalendarEventItem =>
  calendarItem({
    id: SEMINAR_ID,
    title: SEMINAR_TITLE,
    status: 'PUBLISHED',
    startAt: vietnamTime(0, MORNING_START_HOUR, MORNING_START_MINUTE),
    endAt: vietnamTime(0, MORNING_END_HOUR, MORNING_END_MINUTE),
  });

const cancelledEvent = (): CalendarEventItem =>
  calendarItem({
    id: CANCELLED_ID,
    title: CANCELLED_TITLE,
    status: 'CANCELLED',
    startAt: vietnamTime(0, AFTERNOON_START_HOUR),
    endAt: vietnamTime(0, AFTERNOON_END_HOUR),
    cancelReason: CANCEL_REASON,
  });

const draftEvent = (): CalendarEventItem =>
  calendarItem({
    id: DRAFT_ID,
    title: DRAFT_TITLE,
    status: 'DRAFT',
    startAt: vietnamTime(0, MORNING_START_HOUR),
    endAt: vietnamTime(0, MORNING_END_HOUR),
  });

function seminarDetail(): EventDetail {
  const item = seminar();
  return {
    ...item,
    registrationDeadline: item.endAt,
    attendanceOpenAt: item.startAt,
    attendanceCloseAt: item.endAt,
    attendanceMethod: 'DYNAMIC_QR',
    qrRotationSeconds: FIXTURE_ROTATION_SECONDS,
    qrGraceSeconds: FIXTURE_GRACE_SECONDS,
    quotaTotal: FIXTURE_QUOTA,
    registeredCount: FIXTURE_REGISTERED,
    remainingQuota: FIXTURE_QUOTA - FIXTURE_REGISTERED,
    registrationOpen: true,
    attendanceOpen: true,
    ownerId: FIXTURE_OWNER_ID,
    audienceClassIds: [FIXTURE_CLASS_ID],
    version: FIXTURE_VERSION,
  };
}

async function stubSeminarDetail(page: Page): Promise<void> {
  await page.route(pathIs(`/api/v1/events/${SEMINAR_ID}`), (route) =>
    fulfillJson(route, HTTP_OK, seminarDetail())
  );
  await page.route(pathIs(`/api/v1/events/${SEMINAR_ID}/registrations/me`), (route) =>
    fulfillJson(route, HTTP_NOT_FOUND, {
      code: 'REGISTRATION_NOT_FOUND',
      message: 'Bạn chưa đăng ký sự kiện này.',
    })
  );
}

const seminarTime = (): string =>
  `${pad(MORNING_START_HOUR)}:${pad(MORNING_START_MINUTE)} – ${pad(MORNING_END_HOUR)}:${pad(MORNING_END_MINUTE)}`;

// Số cột của lưới ngày đang hiển thị (CSS grid).
async function columnCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const grid = document.querySelector('section[aria-label]')?.parentElement;
    return grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0;
  });
}

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

test.describe('Event calendar (QE-105)', () => {
  test('opens on the current week, from Monday to Sunday in Vietnam time', async ({ page }) => {
    await signInAs(page, ['STUDENT']);
    const requests = await stubCalendar(page, () => ok([]));

    await page.goto(CALENDAR_PAGE_PATH);
    await expect(page.getByText(EMPTY_RANGE_NOTICE, { exact: true })).toBeVisible();

    const monday = -weekdayOf(vietnamMidnight(0));
    expect(requests).toHaveLength(1);
    expect(requests[0].get('view')).toBe('WEEK');
    expect(requests[0].get('from')).toBe(vietnamMidnight(monday));
    expect(requests[0].get('to')).toBe(vietnamMidnight(monday + DAYS_PER_WEEK));
    expect(requests[0].has('as')).toBe(false);
    await expect(dayRegions(page)).toHaveCount(DAYS_PER_WEEK);
    await expect(page.getByText(weekLabel(monday), { exact: true })).toBeVisible();
  });

  test('moves to the next week and comes back to today', async ({ page }) => {
    await signInAs(page, ['STUDENT']);
    await stubCalendar(page, () => ok([]));
    await page.goto(CALENDAR_PAGE_PATH);
    await expect(page.getByText(EMPTY_RANGE_NOTICE, { exact: true })).toBeVisible();

    const monday = -weekdayOf(vietnamMidnight(0));
    const nextMonday = monday + DAYS_PER_WEEK;
    const nextWeekRequest = page.waitForRequest(isCalendarRequest);
    await page.getByRole('button', { name: 'Tuần sau', exact: true }).click();

    expect(searchParamsOf(await nextWeekRequest).get('from')).toBe(vietnamMidnight(nextMonday));
    await expect(page.getByText(weekLabel(nextMonday), { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Hôm nay', exact: true }).click();
    await expect(page.getByText(weekLabel(monday), { exact: true })).toBeVisible();
  });

  test('switches to the six-week month grid', async ({ page }) => {
    await signInAs(page, ['STUDENT']);
    await stubCalendar(page, () => ok([]));
    await page.goto(CALENDAR_PAGE_PATH);
    await expect(page.getByText(EMPTY_RANGE_NOTICE, { exact: true })).toBeVisible();

    const monthRequest = page.waitForRequest(isCalendarRequest);
    await page.getByRole('button', { name: 'Tháng', exact: true }).click();
    const month = searchParamsOf(await monthRequest);

    const today = vietnamToday();
    const firstOfMonth = vietnamMidnightOn(today.year, today.month, FIRST_OF_MONTH);
    expect(month.get('view')).toBe('MONTH');
    expect(month.get('from')).toBe(
      vietnamMidnightOn(today.year, today.month, FIRST_OF_MONTH - weekdayOf(firstOfMonth))
    );
    expect(windowDays(month)).toBe(DAYS_IN_MONTH_GRID);
    await expect(page.getByText(`Tháng ${pad(today.month)}/${today.year}`, { exact: true })).toBeVisible();
    await expect(dayRegions(page)).toHaveCount(DAYS_IN_MONTH_GRID);
    await expect(todaySection(page)).toHaveCount(1);
  });

  test('shows an event on its day with the time and place, and opens its detail page', async ({
    page,
  }) => {
    await signInAs(page, ['STUDENT']);
    await stubCalendar(page, () => ok([seminar()]));
    await stubSeminarDetail(page);
    await page.goto(CALENDAR_PAGE_PATH);

    const link = page.getByRole('link', { name: SEMINAR_TITLE, exact: true });
    await expect(link).toBeVisible();
    const card = link.locator('xpath=ancestor::li[1]');
    await expect(card).toContainText(seminarTime());
    await expect(card).toContainText(SEMINAR_LOCATION);
    await expect(link.locator('xpath=ancestor::section[1]')).toHaveAttribute(
      'aria-current',
      'date'
    );

    await link.click();
    await page.waitForURL((url) => url.pathname === `/events/${SEMINAR_ID}`);
    await expect(page.getByRole('heading', { level: 1, name: SEMINAR_TITLE })).toBeVisible();
  });

  test('marks a cancelled event with its reason and gives a student no link to it', async ({
    page,
  }) => {
    await signInAs(page, ['STUDENT']);
    await stubCalendar(page, () => ok([cancelledEvent()]));
    await page.goto(CALENDAR_PAGE_PATH);

    const title = page.getByText(CANCELLED_TITLE, { exact: true });
    await expect(title).toBeVisible();
    const decoration = await title.evaluate(
      (element) => getComputedStyle(element).textDecorationLine
    );
    expect(decoration).toBe('line-through');
    const card = title.locator('xpath=ancestor::li[1]');
    await expect(card).toContainText('Đã hủy');
    await expect(card).toContainText(`Lý do: ${CANCEL_REASON}`);
    await expect(card.getByRole('link')).toHaveCount(0);
    await expect(card.getByRole('button')).toHaveCount(0);
  });

  test('asks again in the chosen view when the account owns events and is also a student', async ({
    page,
  }) => {
    await signInAs(page, ['EVENT_OWNER', 'STUDENT']);
    // Sinh viên chỉ thấy sự kiện đã hủy khi vẫn còn đăng ký hiệu lực, nên kèm trạng thái đăng ký.
    const requests = await stubCalendar(page, (params) =>
      ok(
        params.get('as') === 'OWNER'
          ? [draftEvent(), cancelledEvent()]
          : [seminar(), { ...cancelledEvent(), myRegistrationStatus: 'REGISTERED' }]
      )
    );
    await page.goto(CALENDAR_PAGE_PATH);

    await expect(page.getByText(DRAFT_TITLE, { exact: true })).toBeVisible();
    expect(requests[0].get('as')).toBe('OWNER');
    await expect(page.getByRole('link', { name: CANCELLED_TITLE })).toHaveCount(1);

    const studentRequest = page.waitForRequest(isCalendarRequest);
    await page.getByRole('button', { name: 'Sinh viên', exact: true }).click();

    expect(searchParamsOf(await studentRequest).get('as')).toBe('STUDENT');
    await expect(page.getByRole('link', { name: SEMINAR_TITLE, exact: true })).toBeVisible();
    await expect(page.getByText(DRAFT_TITLE, { exact: true })).toHaveCount(0);
    await expect(page.getByText(CANCELLED_TITLE, { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: CANCELLED_TITLE })).toHaveCount(0);
  });

  test('shows the advisor calendar without links to details for an advisor-only account', async ({
    page,
  }) => {
    await signInAs(page, ['CVHT']);
    const requests = await stubCalendar(page, () => ok([seminar()]));
    await page.goto(CALENDAR_PAGE_PATH);

    await expect(page.getByText(SEMINAR_TITLE, { exact: true })).toBeVisible();
    expect(last(requests).has('as')).toBe(false);
    await expect(page.getByRole('note').filter({ hasText: ADVISOR_NOTE })).toBeVisible();
    await expect(page.getByRole('link', { name: SEMINAR_TITLE })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Góc nhìn' })).toHaveCount(0);
  });

  test('reaches the calendar from the sidebar link', async ({ page }) => {
    await signInAs(page, ['STUDENT']);
    await stubEventsList(page);
    await stubCalendar(page, () => ok([]));
    await page.goto(EVENTS_PAGE_PATH);

    const link = page.getByRole('navigation', { name: MAIN_NAV_NAME }).getByRole('link', {
      name: CALENDAR_LINK_NAME,
      exact: true,
    });
    await expect(link).toBeVisible();
    await link.click();

    await page.waitForURL((url) => url.pathname === CALENDAR_PAGE_PATH);
    await expect(page.getByText(EMPTY_RANGE_NOTICE, { exact: true })).toBeVisible();
    expect(await link.getAttribute('class')).toContain(ACTIVE_LINK_CLASS);
  });

  test('hides events and calendar links from an account that only reviews evidence and blocks /events [QE-219]', async ({
    page,
  }) => {
    await signInAs(page, ['CLASS_REPRESENTATIVE']);
    await page.route('**/api/v1/review/evidences*', (route) =>
      route.fulfill({
        status: HTTP_OK,
        contentType: JSON_CONTENT_TYPE,
        body: JSON.stringify({ content: [], totalElements: 0, totalPages: 0, size: 20, number: 0 }),
      })
    );
    await page.goto('/review');

    const mainNav = page.getByRole('navigation', { name: MAIN_NAV_NAME });
    await expect(mainNav.getByRole('link', { name: 'Duyệt minh chứng', exact: true })).toBeVisible();
    await expect(mainNav.getByRole('link', { name: 'Sự kiện', exact: true })).toHaveCount(0);
    await expect(mainNav.getByRole('link', { name: CALENDAR_LINK_NAME, exact: true })).toHaveCount(
      0
    );

    await page.goto(EVENTS_PAGE_PATH);
    await page.waitForURL((url) => url.pathname === UNAUTHORIZED_PAGE_PATH);
  });

  test('hides events link from an advisor-only account and blocks direct /events navigation [QE-219]', async ({
    page,
  }) => {
    await signInAs(page, ['CVHT']);
    await stubCalendar(page, () => ok([seminar()]));
    await page.goto(CALENDAR_PAGE_PATH);

    const mainNav = page.getByRole('navigation', { name: MAIN_NAV_NAME });
    await expect(mainNav.getByRole('link', { name: CALENDAR_LINK_NAME, exact: true })).toBeVisible();
    await expect(mainNav.getByRole('link', { name: 'Sự kiện', exact: true })).toHaveCount(0);

    await page.goto(EVENTS_PAGE_PATH);
    await page.waitForURL((url) => url.pathname === UNAUTHORIZED_PAGE_PATH);
  });

  test('sends an account without any calendar role to the unauthorized page', async ({ page }) => {
    await signInAs(page, ['SYSTEM_ADMIN']);
    const requests = await stubCalendar(page, () => ok([]));
    await page.goto(CALENDAR_PAGE_PATH);

    await page.waitForURL((url) => url.pathname === UNAUTHORIZED_PAGE_PATH);
    await expect(page.getByRole('navigation', { name: MAIN_NAV_NAME })).toBeVisible();
    expect(requests).toHaveLength(0);
  });

  test('shows the server message for a rejected window, then loads again on retry', async ({
    page,
  }) => {
    await signInAs(page, ['STUDENT']);
    let rejected = true;
    const requests = await stubCalendar(page, () =>
      rejected
        ? {
            status: HTTP_BAD_REQUEST,
            body: { code: 'VALIDATION_FAILED', message: REJECTED_WINDOW_MESSAGE },
          }
        : ok([seminar()])
    );
    await page.goto(CALENDAR_PAGE_PATH);

    const alert = page.getByRole('alert').filter({ hasText: REJECTED_WINDOW_MESSAGE });
    await expect(alert).toContainText('Mã lỗi: VALIDATION_FAILED');
    expect(requests).toHaveLength(1);

    rejected = false;
    await page.getByRole('button', { name: 'Thử lại', exact: true }).click();

    await expect(page.getByRole('link', { name: SEMINAR_TITLE, exact: true })).toBeVisible();
    expect(requests).toHaveLength(REQUESTS_AFTER_RETRY);
  });

  test('keeps the week in one column without horizontal scrolling on a narrow screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: THIN_WIDTH, height: THIN_HEIGHT });
    await signInAs(page, ['STUDENT']);
    await stubCalendar(page, () => ok([seminar(), cancelledEvent()]));
    await page.goto(CALENDAR_PAGE_PATH);

    await expect(page.getByRole('link', { name: SEMINAR_TITLE, exact: true })).toBeVisible();
    expect(await columnCount(page)).toBe(STACKED_COLUMNS);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});
