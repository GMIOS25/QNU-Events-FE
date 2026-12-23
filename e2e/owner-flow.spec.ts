import { test, expect } from '@playwright/test';
import type { Locator, Page, Route } from '@playwright/test';
import type { EventDetail, EventSummary } from '../src/features/events/types';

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

    // [QE-75] Trang mã QR hỏi thêm danh sách người tham gia ngay khi mở.
    const HTTP_OK = 200;
    const PAGE_SIZE = 20;
    const REGISTERED = 45;
    await page.route('**/api/v1/events/evt-999/participants*', async (route) => {
      await route.fulfill({
        status: HTTP_OK,
        contentType: 'application/json',
        body: JSON.stringify({
          content: [],
          totalElements: 0,
          totalPages: 0,
          size: PAGE_SIZE,
          number: 0,
          counters: { registered: REGISTERED, waitingList: 0, checkedIn: 0, pendingEvidence: 0 },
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
    // Cuộn phần tử vào giữa khung nhìn bằng lệnh cuộn tường minh: `scrollIntoViewIfNeeded` chỉ cuộn
    // tối thiểu và có thể để lại 1px ngoài khung (QE-218: hàng nút ở 320px dài thêm một dòng).
    const fitsScreen = async (control: Locator) => {
      await control.evaluate((element) =>
        element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
      );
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

  const writes = (calls: { method: string; path: string; body: unknown }[]) =>
    calls.filter((call) => call.method !== 'GET');

  const emptyPage = {
    content: [],
    totalElements: 0,
    totalPages: 0,
    size: 12,
    number: 0,
  };

  // Đóng vai backend cho một thao tác ghi trên chính sự kiện; các phương thức khác trả về stub vòng đời.
  function stubEventWrite(page: Page, method: 'PUT' | 'DELETE', reply: () => { status: number; body?: unknown }) {
    const writesMade: { method: string; path: string; body: unknown }[] = [];
    page.route(EVENT_PATH, async (route) => {
      if (route.request().method() !== method) return route.fallback();
      writesMade.push({ method, path: '', body: route.request().postData() ? route.request().postDataJSON() : undefined });
      const answer = reply();
      await route.fulfill({
        status: answer.status,
        contentType: answer.body === undefined ? undefined : 'application/json',
        body: answer.body === undefined ? '' : JSON.stringify(answer.body),
      });
    });
    return writesMade;
  }

  test('owner deletes a draft only after confirming [QE-102]', async ({ page }) => {
    const { calls } = stubEventApi(page, sampleEvent('DRAFT'));
    const deletes = stubEventWrite(page, 'DELETE', () => ({ status: 204 }));
    await page.route('**/api/v1/events', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(emptyPage) })
    );
    await page.goto('/events/evt-932');
    await expect(page.getByRole('heading', { name: 'Ngày hội việc làm QNU' })).toBeVisible();
    expect(writes(calls)).toEqual([]);

    await page.getByRole('button', { name: 'Xóa sự kiện' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Xóa bản nháp sự kiện?');
    await expect(dialog).toContainText(
      'Hành động này xóa vĩnh viễn sự kiện "Ngày hội việc làm QNU". Bạn không thể hoàn tác.'
    );
    expect(deletes).toEqual([]);

    await dialog.getByRole('button', { name: 'Không xóa' }).click();
    await expect(dialog).toHaveCount(0);
    expect(deletes).toEqual([]);
    await expect(page.getByRole('heading', { name: 'Ngày hội việc làm QNU' })).toBeVisible();

    await page.getByRole('button', { name: 'Xóa sự kiện' }).click();
    await dialog.getByRole('button', { name: 'Xóa sự kiện' }).click();

    await expect(page).toHaveURL(/\/events$/);
    await expect(page.getByText('Đã xóa bản nháp "Ngày hội việc làm QNU".')).toBeVisible();
    expect(deletes).toEqual([{ method: 'DELETE', path: '', body: undefined }]);
    expect(writes(calls)).toEqual([]);
  });

  test('owner edits a published event with registrations without touching its locked fields [QE-102]', async ({ page }) => {
    const lockedEvent: EventDetail = {
      ...sampleEvent('PUBLISHED'),
      description: 'Ngày hội việc làm thường niên của trường.',
      registeredCount: 32,
      remainingQuota: 18,
      allowOfflineSync: false,
      bannerUrl: 'https://example.edu/banner.jpg',
      hasRegistrations: true,
      pools: [
        { id: 'pool-1', scopeType: 'LOP', scopeRef: 'K49CNTT1', capacity: 30, used: 12, priority: 1, allowOverflow: false, isMandatory: true, reservedUntil: new Date(Date.now() + 5 * 60 * 1000).toISOString() },
        { id: 'pool-2', scopeType: 'ALL', scopeRef: 'ALL', capacity: 20, used: 20, priority: 2, allowOverflow: true, isMandatory: false },
      ],
    };
    const { calls } = stubEventApi(page, lockedEvent);
    const puts = stubEventWrite(page, 'PUT', () => ({
      status: 200,
      body: { ...lockedEvent, title: 'Ngày hội việc làm QNU 2026', version: lockedEvent.version + 1 },
    }));
    await page.route('**/api/v1/activity-categories', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([{ code: 'HOI_THAO', name: 'Hội thảo học thuật', defaultPoints: 10 }]),
      })
    );
    await page.goto('/events/evt-932/edit');

    await expect(page.getByRole('note')).toContainText(
      'Sự kiện đã có sinh viên đăng ký nên chỉ sửa được tiêu đề, mô tả, tổng số chỗ và sức chứa từng pool. Các thông tin khác đã khóa.'
    );
    // exact để "Địa điểm tổ chức" không khớp luôn nhãn của ô "Vị trí GPS … địa điểm tổ chức".
    for (const label of [
      'Thời gian bắt đầu sự kiện',
      'Thời gian kết thúc sự kiện',
      'Hạn chót sinh viên đăng ký giữ chỗ',
      'Mở cửa sổ điểm danh QR',
      'Đóng cửa sổ điểm danh QR',
      'Hạn nộp minh chứng (tùy chọn)',
      'Đường dẫn banner (tùy chọn)',
      'Điểm rèn luyện cộng thêm',
    ]) {
      await expect(page.getByLabel(label)).toBeDisabled();
    }
    // Tìm theo vai trò vì nhãn ô này còn khớp nhãn của ô "Vị trí GPS … địa điểm tổ chức".
    await expect(page.getByRole('textbox', { name: 'Địa điểm tổ chức' })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /QR Động/i })).toBeDisabled();
    await expect(page.getByRole('radio', { name: /Vị trí GPS/i })).toBeDisabled();
    await expect(page.getByRole('checkbox', { name: /Cho phép điểm danh ngoại tuyến/ })).toBeDisabled();
    await expect(page.getByRole('combobox', { name: /Loại hoạt động rèn luyện/ })).toBeDisabled();
    await expect(page.getByRole('checkbox', { name: /K49CNTT1/ })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Chọn tất cả các lớp' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Thêm pool' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Xóa pool/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Lấy tọa độ hiện tại' })).toHaveCount(0);

    await expect(page.getByLabel('Tiêu đề sự kiện')).toBeEnabled();
    await expect(page.getByPlaceholder(/Mô tả tóm tắt/)).toBeEnabled();
    await expect(page.getByLabel('Chỉ tiêu số lượng tham gia (suất)')).toBeEnabled();
    const firstPool = page.getByRole('group', { name: 'Pool 1' });
    await expect(firstPool.getByRole('spinbutton', { name: 'Sức chứa' })).toBeEnabled();
    await expect(firstPool.getByRole('combobox', { name: 'Phạm vi' })).toBeDisabled();
    await expect(firstPool.getByRole('combobox', { name: 'Lớp' })).toBeDisabled();
    await expect(firstPool.getByRole('spinbutton', { name: 'Thứ tự ưu tiên' })).toBeDisabled();
    await expect(firstPool.getByLabel('Hạn giữ chỗ (tùy chọn)')).toBeDisabled();
    await expect(firstPool.getByRole('checkbox', { name: 'Pool bắt buộc' })).toBeDisabled();

    await page.getByLabel('Tiêu đề sự kiện').fill('Ngày hội việc làm QNU 2026');
    await firstPool.getByRole('spinbutton', { name: 'Sức chứa' }).fill('25');
    await page.getByRole('button', { name: 'Lưu thay đổi' }).click();

    await expect(page).toHaveURL(/\/events\/evt-932$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(puts).toEqual([
      {
        method: 'PUT',
        path: '',
        // Giờ giữ nguyên chuỗi server trả (có giây, mili-giây) dù ô nhập chỉ đúng đến phút.
        body: {
          version: lockedEvent.version,
          title: 'Ngày hội việc làm QNU 2026',
          description: 'Ngày hội việc làm thường niên của trường.',
          location: 'Hội trường A',
          startAt: lockedEvent.startAt,
          endAt: lockedEvent.endAt,
          registrationDeadline: lockedEvent.registrationDeadline,
          attendanceOpenAt: lockedEvent.attendanceOpenAt,
          attendanceCloseAt: lockedEvent.attendanceCloseAt,
          attendanceMethod: 'DYNAMIC_QR',
          quotaTotal: 50,
          audienceClassIds: ['cls-1'],
          activityType: 'Hội thảo học thuật',
          activityPoints: 10,
          bannerUrl: 'https://example.edu/banner.jpg',
          allowOfflineSync: false,
          pools: [
            { scopeType: 'LOP', scopeRef: 'K49CNTT1', capacity: 25, priority: 1, allowOverflow: false, isMandatory: true, reservedUntil: lockedEvent.pools![0].reservedUntil },
            { scopeType: 'ALL', capacity: 20, priority: 2, allowOverflow: true, isMandatory: false },
          ],
        },
      },
    ]);
    expect(writes(calls)).toEqual([]);
  });

  test('owner confirms before a published event without registrations returns to a draft [QE-102]', async ({ page }) => {
    const open = sampleEvent('PUBLISHED');
    stubEventApi(page, { ...open, registeredCount: 0, remainingQuota: 50, hasRegistrations: false });
    const puts = stubEventWrite(page, 'PUT', () => ({
      status: 200,
      body: { ...open, status: 'DRAFT', registrationOpen: false, attendanceOpen: false, version: 1 },
    }));
    await page.route('**/api/v1/activity-categories', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    );
    await page.goto('/events/evt-932/edit');

    await expect(page.getByRole('note')).toContainText(
      'Lưu thay đổi sẽ đưa sự kiện về trạng thái bản nháp: sinh viên tạm thời không thấy sự kiện cho tới khi bạn xem trước và công bố lại.'
    );
    await expect(page.getByRole('textbox', { name: 'Địa điểm tổ chức' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Chọn tất cả các lớp' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Thêm pool' })).toBeVisible();

    await page.getByRole('textbox', { name: 'Địa điểm tổ chức' }).fill('Hội trường B');
    await page.getByRole('button', { name: 'Lưu thay đổi' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Lưu thay đổi và đưa sự kiện về bản nháp?');
    await expect(dialog).toContainText('sinh viên tạm thời không thấy sự kiện cho tới khi bạn xem trước và công bố lại');
    expect(puts).toEqual([]);

    await dialog.getByRole('button', { name: 'Không lưu' }).click();
    await expect(dialog).toHaveCount(0);
    expect(puts).toEqual([]);
    await expect(page.getByRole('textbox', { name: 'Địa điểm tổ chức' })).toHaveValue('Hội trường B');

    await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Lưu và về bản nháp' }).click();

    await expect(page).toHaveURL(/\/events\/evt-932$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(puts).toHaveLength(1);
    expect(puts[0]).toMatchObject({ method: 'PUT', body: { location: 'Hội trường B', version: 0, pools: [] } });
  });

  test('owner actions stay on screen on a 320px wide screen [QE-102]', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    stubEventApi(page, sampleEvent('DRAFT'));
    await page.goto('/events/evt-932');

    for (const name of ['Chỉnh sửa', 'Xóa sự kiện', 'Xem trước & Công bố']) {
      const control = page.getByRole('button', { name });
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    await page.getByRole('button', { name: 'Xóa sự kiện' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Không xóa' })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: 'Xóa sự kiện' })).toBeInViewport({ ratio: 1 });
  });

  test('an account with both roles switches between the owner list and the student list [QE-102]', async ({ page }) => {
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'owner-uuid-01',
          fullName: 'Trần Ban Tổ Chức',
          roles: ['EVENT_OWNER', 'STUDENT'],
          classId: 'cls-1',
        }),
      })
    );
    await page.addInitScript(() => {
      sessionStorage.setItem(
        'qnu_events_user_info',
        JSON.stringify({
          id: 'owner-uuid-01',
          fullName: 'Trần Ban Tổ Chức',
          roles: ['EVENT_OWNER', 'STUDENT'],
          classId: 'cls-1',
        })
      );
    });
    const summary = (id: string, title: string): EventSummary => ({
      id,
      title,
      location: 'Hội trường A',
      startAt: '2026-11-25T09:00:00Z',
      endAt: '2026-11-25T11:00:00Z',
      quotaTotal: 100,
      registeredCount: 40,
      remainingQuota: 60,
      registrationOpen: true,
      attendanceOpen: false,
      status: 'PUBLISHED',
      activityType: 'Hội thảo học thuật',
      activityPoints: 10,
    });
    const requests: string[] = [];
    await page.route('**/api/v1/events?**', async (route) => {
      const url = new URL(route.request().url());
      requests.push(url.search);
      const owner = url.searchParams.get('as') === 'OWNER';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          content: [owner ? summary('evt-mine', 'Ngày hội việc làm của tôi') : summary('evt-open', 'Hội thảo dành cho sinh viên')],
          totalElements: 1,
          totalPages: 1,
          size: 12,
          number: 0,
        }),
      });
    });
    await page.goto('/events');

    await expect(page.locator('h1')).toContainText('Quản lý sự kiện đơn vị');
    await expect(page.getByText('Ngày hội việc làm của tôi')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Chủ sự kiện' })).toHaveAttribute('aria-pressed', 'true');
    expect(requests).toEqual(['?page=0&size=12&as=OWNER']);

    const switcher = page.getByRole('group', { name: 'Góc nhìn' });
    await switcher.getByRole('button', { name: 'Sinh viên' }).click();

    await expect(page.locator('h1')).toContainText('Khám phá sự kiện');
    await expect(page.getByText('Hội thảo dành cho sinh viên')).toBeVisible();
    await expect(page.getByText('Ngày hội việc làm của tôi')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Tạo sự kiện mới/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sinh viên' })).toHaveAttribute('aria-pressed', 'true');
    expect(requests).toEqual(['?page=0&size=12&as=OWNER', '?page=0&size=12&as=STUDENT']);

    // Góc nhìn nhớ theo từng tab nên tải lại trang vẫn ở góc nhìn sinh viên.
    await page.reload();
    await expect(page.locator('h1')).toContainText('Khám phá sự kiện');
    await expect(page.getByRole('button', { name: 'Sinh viên' })).toHaveAttribute('aria-pressed', 'true');

    await switcher.getByRole('button', { name: 'Chủ sự kiện' }).click();
    await expect(page.locator('h1')).toContainText('Quản lý sự kiện đơn vị');
    // "Tạo sự kiện mới" có ở thanh bên lẫn trong nội dung trang; chỉ xét nút của trang danh sách.
    await expect(page.getByRole('main').getByRole('link', { name: /Tạo sự kiện mới/ })).toBeVisible();
  });

  test('an account with both roles sees its own draft only in the owner view [QE-102]', async ({ page }) => {
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'owner-uuid-01',
          fullName: 'Trần Ban Tổ Chức',
          roles: ['EVENT_OWNER', 'STUDENT'],
          classId: 'cls-1',
        }),
      })
    );
    await page.addInitScript(() => {
      sessionStorage.setItem(
        'qnu_events_user_info',
        JSON.stringify({
          id: 'owner-uuid-01',
          fullName: 'Trần Ban Tổ Chức',
          roles: ['EVENT_OWNER', 'STUDENT'],
          classId: 'cls-1',
        })
      );
    });
    const requests: string[] = [];
    const json = (status: number, body: unknown) => ({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
    await page.route(`${EVENT_PATH}*`, async (route) => {
      const search = new URL(route.request().url()).search;
      requests.push(search);
      // Sinh viên không thấy bản nháp (kể cả bản nháp của chính mình) nên server trả 404.
      await route.fulfill(
        search === '?as=STUDENT'
          ? json(404, { code: 'NOT_FOUND', message: 'Không tìm thấy sự kiện.' })
          : json(200, sampleEvent('DRAFT'))
      );
    });
    // Tài khoản hai vai trò vẫn có khối đăng ký và điểm danh của sinh viên ở góc nhìn chủ sự kiện.
    await page.route(`${EVENT_PATH}/registrations/me`, (route) =>
      route.fulfill(json(200, { id: '', status: 'NONE', registeredAt: '' }))
    );
    await page.route(`${EVENT_PATH}/attendance/me`, (route) =>
      route.fulfill(
        json(200, {
          status: 'NOT_CHECKED_IN',
          acceptedAt: null,
          attemptCount: 0,
          maxAttempts: 3,
          remainingAttempts: 3,
          canRetry: true,
        })
      )
    );
    await page.goto('/events/evt-932');

    await expect(page.getByRole('button', { name: 'Xem trước & Công bố' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Chỉnh sửa/ })).toHaveAttribute('href', '/events/evt-932/edit');
    // Chỉ xét trình tự góc nhìn: yêu cầu lỗi được app thử lại nên số lần gọi không cố định.
    const views = () => requests.filter((search, index) => search !== requests[index - 1]);
    // Tài khoản hai vai trò luôn nêu rõ góc nhìn trong yêu cầu.
    expect(views()).toEqual(['?as=OWNER']);

    await page.getByRole('button', { name: 'Sinh viên' }).click();

    await expect(page.getByText('Không tìm thấy sự kiện hoặc bạn không có quyền xem sự kiện này.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sinh viên' })).toBeFocused();
    await expect(page.getByText(/Góc nhìn sinh viên chỉ thấy sự kiện đã công bố dành cho lớp của bạn/)).toBeVisible();
    await expect(page.getByRole('link', { name: /Chỉnh sửa/ })).toHaveCount(0);
    expect(views()).toEqual(['?as=OWNER', '?as=STUDENT']);

    await page.getByRole('button', { name: 'Chủ sự kiện' }).click();

    await expect(page.getByRole('button', { name: 'Xem trước & Công bố' })).toBeVisible();
    expect(views()).toEqual(['?as=OWNER', '?as=STUDENT', '?as=OWNER']);
  });
});

