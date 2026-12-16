import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { CalendarEventItem } from '../src/features/events/types';

// Lưới bảy cột chỉ hiện khi vùng nội dung đủ rộng; hẹp hơn thì các ngày xếp thành một cột.
const STACKED_COLUMNS = 1;
const GRID_COLUMNS = 7;
const DAYS_IN_MONTH_GRID = 42;
const TABLET_WIDTH = 1024;
const DESKTOP_WIDTH = 1440;
const VIEWPORT_HEIGHT = 800;
const MS_PER_HOUR = 3_600_000;
const VIETNAM_OFFSET_HOURS = 7;
const NINE_AM = 9;
const MIDNIGHT_MINUTE = 0;
const EVENT_POINTS = 5;
const EVENT_DURATION_HOURS = 2;
const HTTP_OK = 200;

const PAGE_PATH = '/calendar';
const CALENDAR_API_PATH = '/api/v1/events/calendar';
const EVENT_TITLE = 'QE-105 e2e — Hội thảo bố cục';
const COLLAPSE_SIDEBAR = 'Thu gọn thanh điều hướng';

// Thời điểm 09:00 hôm nay theo giờ Việt Nam (UTC+7), dạng ISO. Sự kiện nằm ở hôm nay nên luôn thuộc
// tuần đang mở; đặt vào ngày mai thì trượt khi chạy thử vào Chủ Nhật.
function todayNineAm(): string {
  const vietnamNow = new Date(Date.now() + VIETNAM_OFFSET_HOURS * MS_PER_HOUR);
  const start = new Date(
    Date.UTC(
      vietnamNow.getUTCFullYear(),
      vietnamNow.getUTCMonth(),
      vietnamNow.getUTCDate(),
      NINE_AM - VIETNAM_OFFSET_HOURS,
      MIDNIGHT_MINUTE
    )
  );
  return start.toISOString();
}

const seminar = (): CalendarEventItem => ({
  id: 'evt-layout',
  title: EVENT_TITLE,
  location: 'Hội trường B',
  startAt: todayNineAm(),
  endAt: new Date(Date.parse(todayNineAm()) + EVENT_DURATION_HOURS * MS_PER_HOUR).toISOString(),
  status: 'PUBLISHED',
  activityType: 'Hội thảo khoa học',
  activityPoints: EVENT_POINTS,
  cancelReason: null,
  myRegistrationStatus: null,
});

async function openCalendarWithOneEvent(page: Page): Promise<void> {
  const user = { id: 'e2e-layout-user', fullName: 'Người thử bố cục', roles: ['STUDENT'], classId: 'k49-cntt1' };
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({ status: HTTP_OK, contentType: 'application/json', body: JSON.stringify(user) })
  );
  await page.route('**/api/v1/me/notifications**', (route) =>
    route.fulfill({ status: HTTP_OK, contentType: 'application/json', body: JSON.stringify({ content: [] }) })
  );
  await page.route(`**${CALENDAR_API_PATH}*`, (route) =>
    route.fulfill({
      status: HTTP_OK,
      contentType: 'application/json',
      body: JSON.stringify([seminar()]),
    })
  );
  await page.addInitScript((info) => {
    sessionStorage.setItem('qnu_events_access_token', 'mock_layout_token');
    sessionStorage.setItem('qnu_events_user_info', JSON.stringify(info));
  }, user);

  await page.goto(PAGE_PATH);
  await page.getByRole('link', { name: EVENT_TITLE }).waitFor();
}

// Số cột của lưới ngày đang hiển thị (CSS grid).
async function columnCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const grid = document.querySelector('section[aria-label]')?.parentElement;
    return grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0;
  });
}

const firstWeekdayName = (page: Page) => page.locator('section[aria-label] h2 span').first();

test.describe('Event calendar layout (QE-105)', () => {
  test('stacks the days in one column while the content area is too narrow for seven columns', async ({
    page,
  }) => {
    await page.setViewportSize({ width: TABLET_WIDTH, height: VIEWPORT_HEIGHT });
    await openCalendarWithOneEvent(page);

    expect(await columnCount(page)).toBe(STACKED_COLUMNS);
    await expect(firstWeekdayName(page)).toBeVisible();
  });

  test('lays the days out in seven columns when the content area is wide enough', async ({ page }) => {
    await page.setViewportSize({ width: DESKTOP_WIDTH, height: VIEWPORT_HEIGHT });
    await openCalendarWithOneEvent(page);

    expect(await columnCount(page)).toBe(GRID_COLUMNS);
    await expect(firstWeekdayName(page)).toBeHidden();
  });

  test('moves to seven columns when the sidebar is collapsed on a tablet-width window', async ({ page }) => {
    await page.setViewportSize({ width: TABLET_WIDTH, height: VIEWPORT_HEIGHT });
    await openCalendarWithOneEvent(page);
    expect(await columnCount(page)).toBe(STACKED_COLUMNS);

    await page.getByRole('button', { name: COLLAPSE_SIDEBAR }).click();

    await expect.poll(() => columnCount(page)).toBe(GRID_COLUMNS);
    await expect(page.getByRole('link', { name: EVENT_TITLE })).toBeVisible();
  });

  test('keeps the page free of horizontal overflow in the month view on a narrow window', async ({ page }) => {
    await page.setViewportSize({ width: TABLET_WIDTH, height: VIEWPORT_HEIGHT });
    await openCalendarWithOneEvent(page);
    await page.getByRole('button', { name: 'Tháng', exact: true }).click();
    await page.locator('section[aria-label]').nth(DAYS_IN_MONTH_GRID - 1).waitFor();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
