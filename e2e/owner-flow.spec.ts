import { test, expect } from '@playwright/test';
import type { Locator, Page, Route } from '@playwright/test';
import type { EventDetail } from '../src/features/events/types';

test.describe('Owner Flow', () => {
  test.beforeEach(async ({ page }) => {
    // Mock owner auth/me
    await page.route('**/api/v1/auth/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'owner-uuid-01',
          fullName: 'Trần Ban Tổ Chức',
          roles: ['EVENT_OWNER'],
          classId: null,
        }),
      });
    });

    // Mock classes for event creation
    await page.route('**/api/v1/classes', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: 'cls-1',
            code: 'K49CNTT1',
            name: 'Kỹ thuật Phần mềm K49',
            faculty: 'CNTT',
            cohort: 'K49',
          },
        ]),
      });
    });

    // Seed session storage
    await page.addInitScript(() => {
      sessionStorage.setItem('qnu_events_access_token', 'mock_owner_token');
      sessionStorage.setItem(
        'qnu_events_user_info',
        JSON.stringify({
          id: 'owner-uuid-01',
          fullName: 'Trần Ban Tổ Chức',
          roles: ['EVENT_OWNER'],
          classId: null,
        })
      );
    });
  });

  test('owner sees management header and creation button', async ({ page }) => {
    await page.route('**/api/v1/events*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          content: [],
          totalElements: 0,
          totalPages: 0,
          size: 20,
          number: 0,
        }),
      });
    });

    await page.goto('/events');
    await expect(page.locator('h1')).toContainText(/Quản lý sự kiện đơn vị/i);
    await expect(page.getByRole('button', { name: /Tạo sự kiện mới/i })).toBeVisible();
  });

  test('owner can open event creation form and see class selector', async ({ page }) => {
    await page.goto('/events/new');
    await expect(page.locator('h1')).toContainText(/Tạo sự kiện mới/i);
    await expect(page.getByText('K49CNTT1')).toBeVisible();
    await expect(page.getByRole('button', { name: /Tạo bản nháp sự kiện/i })).toBeVisible();
  });

  test('owner can view QR code presentation page', async ({ page }) => {
    await page.route('**/api/v1/events/evt-999', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'evt-999',
          title: 'Ngày hội Việc làm QNU 2026',
          location: 'Hội trường A',
          startAt: '2026-11-15T08:00:00Z',
          endAt: '2026-11-15T12:00:00Z',
          attendanceOpenAt: '2026-11-15T07:45:00Z',
          attendanceCloseAt: '2026-11-15T12:15:00Z',
          status: 'PUBLISHED',
          attendanceOpen: true,
          registeredCount: 45,
          quotaTotal: 100,
        }),
      });
    });

    await page.route('**/api/v1/events/evt-999/qr', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          token: 'qr1.evt-999.12345.mock_signature',
          epoch: 12345,
          validUntil: '2026-11-15T08:00:10Z',
          rotationSeconds: 10,
          serverTime: '2026-11-15T08:00:00Z',
        }),
      });
    });

    await page.goto('/events/evt-999/qr');
    await expect(page.locator('h1')).toContainText(/Ngày hội Việc làm QNU 2026/i);
    await expect(page.getByText(/Epoch #12345/i)).toBeVisible();
    await expect(page.getByText(/qr1.evt-999.12345.mock_signature/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Chép mã/i })).toBeVisible();
  });

  const EVENT_PATH = '**/api/v1/events/evt-932';
  const CANCEL_REASON = 'Phòng họp bị sự cố điện.';

  // Times are relative to the moment the test runs so the gate labels do not depend on the date.
  function sampleEvent(status: 'DRAFT' | 'PUBLISHED'): EventDetail {
    const at = (minutesFromNow: number) => new Date(Date.now() + minutesFromNow * 60 * 1000).toISOString();
    const isPublished = status === 'PUBLISHED';
    return {
      id: 'evt-932',
      title: 'Ngày hội việc làm QNU',
      location: 'Hội trường A',
      startAt: at(20),
      endAt: at(120),
      registrationDeadline: at(10),
      attendanceOpenAt: at(-15),
      attendanceCloseAt: at(40),
      attendanceMethod: 'DYNAMIC_QR',
      qrRotationSeconds: 10,
      qrGraceSeconds: 3,
      quotaTotal: 50,
      registeredCount: 12,
      remainingQuota: 38,
      registrationOpen: isPublished,
      attendanceOpen: isPublished,
      attendanceManualState: 'AUTO',
      registrationClosedEarly: false,
      status,
      activityType: 'Hội thảo học thuật',
      activityPoints: 10,
      ownerId: 'owner-uuid-01',
      audienceClassIds: ['cls-1'],
      version: 0,
    };
  }

  // Stands in for the event API and moves the event through the lifecycle the backend defines.
  function stubEventApi(page: Page, initial: EventDetail) {
    let detail = { ...initial };
    const calls: { method: string; path: string; body: unknown }[] = [];

    const reply = (route: Route, body: unknown) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });

    const on = (path: string, handle: (route: Route, body: Record<string, unknown>) => void) =>
      page.route(`${EVENT_PATH}${path}`, async (route) => {
        const request = route.request();
        const body = request.postData() ? request.postDataJSON() : {};
        calls.push({ method: request.method(), path, body });
        await handle(route, body);
      });

    const next = () => ({ ...detail, version: detail.version + 1 });

    on('', (route) => reply(route, detail));
    on('/preview', (route) => reply(route, { event: detail, previewVersion: detail.version + 1 }));
    on('/publish', (route) => {
      detail = {
        ...next(),
        status: 'PUBLISHED',
        registrationOpen: true,
        attendanceOpen: true,
        publishedAt: new Date().toISOString(),
      };
      reply(route, detail);
    });
    on('/state', (route, body) => {
      if (body.action === 'CLOSE_REG') {
        detail = { ...next(), registrationClosedEarly: true, registrationOpen: false };
      } else if (body.action === 'CLOSE_ATT') {
        detail = { ...next(), attendanceManualState: 'CLOSED', attendanceOpen: false };
      } else {
        throw new Error(`Unexpected state action: ${String(body.action)}`);
      }
      reply(route, detail);
    });
    on('/cancel', (route, body) => {
      detail = {
        ...next(),
        status: 'CANCELLED',
        registrationOpen: false,
        attendanceOpen: false,
        cancelReason: String(body.reason),
        cancelledAt: new Date().toISOString(),
      };
      reply(route, detail);
    });

    return { calls };
  }

  test('owner publishes an event, closes registration and then cancels it [QE-32]', async ({ page }) => {
    const { calls } = stubEventApi(page, sampleEvent('DRAFT'));
    await page.goto('/events/evt-932');

    await expect(page.getByRole('button', { name: /Xem trước & Công bố/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Bảng điều khiển sự kiện' })).toHaveCount(0);
    await page.getByRole('button', { name: /Xem trước & Công bố/ }).click();
    await expect(page.getByText('Xem trước sự kiện (Version 1)')).toBeVisible();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Xác nhận công bố' }).click();

    const panel = page.getByRole('region', { name: 'Bảng điều khiển sự kiện' });
    await expect(panel.getByText('Đang mở đăng ký')).toBeVisible();
    await expect(panel.getByText('Đang điểm danh')).toBeVisible();

    await panel.getByRole('button', { name: 'Đóng đăng ký' }).click();
    await expect(panel.getByText('Đã đóng đăng ký')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Mở đăng ký' })).toBeVisible();
    await expect(panel.getByRole('alert')).toHaveCount(0);

    const reason = panel.getByLabel('Lý do hủy (10–500 ký tự)');
    await panel.getByRole('button', { name: 'Hủy sự kiện' }).click();
    await expect(panel.getByText('Lý do hủy sự kiện phải từ 10 đến 500 ký tự.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await reason.fill(CANCEL_REASON);
    await expect(panel.getByText('24/500')).toBeVisible();
    await panel.getByRole('button', { name: 'Hủy sự kiện' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Hành động này sẽ hủy sự kiện và thông báo tới 12 sinh viên đã đăng ký.');
    const writes = () => calls.filter((call) => call.method !== 'GET');
    expect(writes()).toEqual([
      { method: 'POST', path: '/publish', body: { confirm: true, previewVersion: 1 } },
      { method: 'PATCH', path: '/state', body: { action: 'CLOSE_REG' } },
    ]);

    await dialog.getByRole('button', { name: 'Hủy sự kiện' }).click();

    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Sự kiện đã bị hủy')).toBeVisible();
    await expect(page.getByText(`Lý do: ${CANCEL_REASON}`)).toBeVisible();
    await expect(page.getByText(/Thời gian hủy:/)).toBeVisible();
    await expect(page.getByText('Đã hủy', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Bảng điều khiển sự kiện' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Màn hình chiếu QR' })).toHaveCount(0);
    await expect(page.getByText(/Chế độ quản lý/)).toHaveCount(0);
    expect(writes()).toEqual([
      { method: 'POST', path: '/publish', body: { confirm: true, previewVersion: 1 } },
      { method: 'PATCH', path: '/state', body: { action: 'CLOSE_REG' } },
      { method: 'POST', path: '/cancel', body: { reason: CANCEL_REASON } },
    ]);
  });

  test('owner controls stay usable on a 320px wide screen [QE-32]', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    stubEventApi(page, sampleEvent('PUBLISHED'));
    await page.goto('/events/evt-932');

    const panel = page.getByRole('region', { name: 'Bảng điều khiển sự kiện' });
    await expect(panel).toBeVisible();
    const fitsScreen = async (control: Locator) => {
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport({ ratio: 1 });
    };
    const pageWidth = () => page.evaluate(() => document.documentElement.scrollWidth);
    expect(await pageWidth()).toBeLessThanOrEqual(320);

    await fitsScreen(panel.getByRole('button', { name: 'Đóng đăng ký' }));
    await fitsScreen(panel.getByRole('button', { name: 'Đóng điểm danh' }));
    await fitsScreen(panel.getByLabel('Lý do hủy (10–500 ký tự)'));
    await fitsScreen(panel.getByRole('button', { name: 'Hủy sự kiện' }));

    await panel.getByRole('button', { name: 'Đóng điểm danh' }).click();
    await fitsScreen(panel.getByRole('button', { name: 'Mở lại điểm danh' }));

    await panel.getByLabel('Lý do hủy (10–500 ký tự)').fill(CANCEL_REASON);
    await panel.getByRole('button', { name: 'Hủy sự kiện' }).click();
    const dialog = page.getByRole('dialog');
    await fitsScreen(dialog.getByRole('button', { name: 'Không hủy' }));
    await fitsScreen(dialog.getByRole('button', { name: 'Hủy sự kiện' }));
    expect(await pageWidth()).toBeLessThanOrEqual(320);
  });

  test('owner gets no attendance action outside the attendance window [QE-32]', async ({ page }) => {
    const MINUTE = 60 * 1000;
    const serveWithAttendanceWindow = (openInMinutes: number, closeInMinutes: number) =>
      page.route(EVENT_PATH, (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ...sampleEvent('PUBLISHED'),
            attendanceOpen: false,
            attendanceOpenAt: new Date(Date.now() + openInMinutes * MINUTE).toISOString(),
            attendanceCloseAt: new Date(Date.now() + closeInMinutes * MINUTE).toISOString(),
          }),
        })
      );
    const panel = page.getByRole('region', { name: 'Bảng điều khiển sự kiện' });

    serveWithAttendanceWindow(120, 130);
    await page.goto('/events/evt-932');
    await expect(panel.getByText('Chưa đến giờ điểm danh')).toBeVisible();
    await expect(panel.getByRole('button', { name: /điểm danh/ })).toHaveCount(0);

    serveWithAttendanceWindow(-130, -120);
    await page.reload();
    await expect(panel.getByText('Đã kết thúc điểm danh')).toBeVisible();
    await expect(panel.getByRole('button', { name: /điểm danh/ })).toHaveCount(0);
  });
});

