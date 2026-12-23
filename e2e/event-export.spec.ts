import { expect, test, type Download, type Page, type Route } from '@playwright/test';
import fs from 'node:fs/promises';
import type { UserRole } from '../src/features/auth/types';
import type { EventDetail, EventParticipantsPage, EventSummary } from '../src/features/events/types';

interface MockUser {
  id: string;
  loginId: string;
  fullName: string;
  roles: UserRole[];
  classId: string | null;
}

const OWNER_USER: MockUser = {
  id: 'owner-uuid-63',
  loginId: 'btc_khoacntt',
  fullName: 'Nguyễn Ban Tổ Chức',
  roles: ['EVENT_OWNER'],
  classId: null,
};

const STUDENT_USER: MockUser = {
  id: 'sv-uuid-63',
  loginId: '4651050001',
  fullName: 'Võ Hoài An',
  roles: ['STUDENT'],
  classId: '11111111-1111-1111-1111-111111111111',
};

const BCS_USER: MockUser = {
  id: 'bcs-uuid-63',
  loginId: '4651050002',
  fullName: 'Lê Ban Cán Sự',
  roles: ['CLASS_REPRESENTATIVE'],
  classId: '11111111-1111-1111-1111-111111111111',
};

const CVHT_USER: MockUser = {
  id: 'cvht-uuid-63',
  loginId: 'gv_cvht',
  fullName: 'Trần Cố Vấn',
  roles: ['CVHT'],
  classId: null,
};

const ADMIN_USER: MockUser = {
  id: 'admin-uuid-63',
  loginId: 'admin01',
  fullName: 'Quản Trị Viên QNU',
  roles: ['SYSTEM_ADMIN'],
  classId: null,
};

const EVENT_PUBLISHED: EventDetail = {
  id: 'evt-63-pub',
  title: 'Hội thảo An toàn Dữ liệu QNU 2026',
  description: 'Hội thảo về bảo mật và xuất dữ liệu sạch.',
  location: 'Hội trường A',
  startAt: '2026-12-20T07:00:00Z',
  endAt: '2026-12-20T10:00:00Z',
  registrationDeadline: '2026-12-19T16:59:00Z',
  attendanceOpenAt: '2026-12-20T06:45:00Z',
  attendanceCloseAt: '2026-12-20T10:15:00Z',
  attendanceMethod: 'DYNAMIC_QR',
  qrRotationSeconds: 10,
  qrGraceSeconds: 3,
  quotaTotal: 120,
  registeredCount: 45,
  remainingQuota: 75,
  registrationOpen: true,
  attendanceOpen: true,
  status: 'PUBLISHED',
  activityType: 'Hội thảo khoa học',
  activityPoints: 10,
  ownerId: OWNER_USER.id,
  audienceClassIds: ['11111111-1111-1111-1111-111111111111'],
  audienceClasses: [
    { id: '11111111-1111-1111-1111-111111111111', code: 'K49CNTT1', name: 'Công nghệ thông tin K49A' },
  ],
  version: 1,
};

const EVENT_CANCELLED: EventDetail = {
  ...EVENT_PUBLISHED,
  id: 'evt-63-cancel',
  title: 'Tọa đàm Kỹ năng Nghề nghiệp',
  status: 'CANCELLED',
  registrationOpen: false,
  attendanceOpen: false,
  cancelReason: 'Thay đổi lịch hội trường',
  cancelledAt: '2026-12-18T02:00:00Z',
};

const SAMPLE_CSV_BODY =
  '\uFEFFSTT,Mã sự kiện,Tên sự kiện,Loại hoạt động,MSSV,Họ và tên,Mã lớp,Tên lớp,Khoa,Trạng thái đăng ký,Thời gian đăng ký (GMT+7),Trạng thái điểm danh,Phương thức điểm danh,Thời gian điểm danh (GMT+7),Điểm hoạt động\r\n' +
  '1,evt-63-pub,Hội thảo An toàn Dữ liệu QNU 2026,Hội thảo khoa học,0465105001,Nguyễn Thị Ánh Tuyết,K49CNTT1,Công nghệ thông tin K49A,Khoa Công nghệ thông tin,REGISTERED,2026-12-15 08:30:00,ACCEPTED,DYNAMIC_QR,2026-12-20 07:05:12,10\r\n' +
  "2,evt-63-pub,Hội thảo An toàn Dữ liệu QNU 2026,Hội thảo khoa học,0465105002,'=CMD|' /C calc'!A0,K49CNTT1,Công nghệ thông tin K49A,Khoa Công nghệ thông tin,REGISTERED,2026-12-15 09:00:00,ACCEPTED,DYNAMIC_QR,2026-12-20 07:08:40,10\r\n";

const EXPOSE_HEADERS = 'Content-Disposition, X-Export-Row-Count, X-Request-Id, X-Trace-Id';

async function readDownloadedBytes(download: Download): Promise<Buffer> {
  const filePath = await download.path();
  if (!filePath) {
    throw new Error('Playwright download path is unavailable');
  }
  return fs.readFile(filePath);
}

async function seedAuthAndCommonRoutes(page: Page, user: MockUser, events: EventSummary[] = [EVENT_PUBLISHED, EVENT_CANCELLED]) {
  await page.unrouteAll({ behavior: 'ignoreErrors' });

  await page.route('**/api/v1/auth/me', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(user),
    });
  });

  await page.route('**/api/v1/me/notifications*', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ content: [], unreadCount: 0 }),
    });
  });

  await page.route('**/api/v1/classes', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: '11111111-1111-1111-1111-111111111111',
          code: 'K49CNTT1',
          name: 'Công nghệ thông tin K49A',
          facultyName: 'Khoa Công nghệ thông tin',
        },
      ]),
    });
  });

  await page.route('**/api/v1/exports/departments', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
          code: 'CNTT',
          name: 'Khoa Công nghệ thông tin',
        },
      ]),
    });
  });

  await page.route(
    (url) =>
      url.pathname === '/api/v1/events' ||
      url.pathname === `/api/v1/events/${EVENT_PUBLISHED.id}` ||
      url.pathname === `/api/v1/events/${EVENT_CANCELLED.id}`,
    async (route: Route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/v1/events') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            content: events,
            totalElements: events.length,
            totalPages: 1,
            size: 12,
            number: 0,
          }),
        });
        return;
      }
      if (url.pathname === `/api/v1/events/${EVENT_PUBLISHED.id}`) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(EVENT_PUBLISHED),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(EVENT_CANCELLED),
      });
    }
  );

  await page.route(
    (url) => /^\/api\/v1\/events\/[^/]+\/registrations\/me$/.test(url.pathname),
    async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ id: '', status: 'NONE', registeredAt: '' }),
      });
    }
  );

  await page.route(
    (url) => /^\/api\/v1\/events\/[^/]+\/attendance\/me$/.test(url.pathname),
    async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'NOT_CHECKED_IN',
          acceptedAt: null,
          attemptCount: 0,
          maxAttempts: 3,
          remainingAttempts: 3,
          canRetry: true,
        }),
      });
    }
  );

  await page.addInitScript(
    ({ authUser }) => {
      sessionStorage.setItem('qnu_events_access_token', 'mock_e2e_token');
      sessionStorage.setItem('qnu_events_user_info', JSON.stringify(authUser));
    },
    { authUser: user }
  );
}

test.describe('Event Attendance Export Modal & RBAC [QE-63]', () => {
  test('Scenario 1: EVENT_OWNER exports UTF-8 BOM CSV (Vietnamese, leading zero, formula-safe, no PII) and XLSX from management screens', async ({ page }) => {
    await seedAuthAndCommonRoutes(page, OWNER_USER);

    const exportQueries: Array<{ pathname: string; params: Record<string, string> }> = [];
    await page.route('**/api/v1/events/*/export*', async (route: Route) => {
      const url = new URL(route.request().url());
      const params = Object.fromEntries(url.searchParams.entries());
      exportQueries.push({ pathname: url.pathname, params });

      if (params.format === 'xlsx') {
        const xlsxMagic = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
        await route.fulfill({
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="event-${EVENT_CANCELLED.id}-attendance.xlsx"`,
            'X-Export-Row-Count': '5',
            'Access-Control-Expose-Headers': EXPOSE_HEADERS,
          },
          body: xlsxMagic,
        });
        return;
      }

      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/csv;charset=UTF-8',
          'Content-Disposition': `attachment; filename="event-${EVENT_PUBLISHED.id}-attendance.csv"`,
          'X-Export-Row-Count': '2',
          'Access-Control-Expose-Headers': EXPOSE_HEADERS,
        },
        body: Buffer.from(SAMPLE_CSV_BODY, 'utf-8'),
      });
    });

    await page.goto('/events');
    await expect(page.getByRole('heading', { name: 'Quản lý sự kiện đơn vị' })).toBeVisible();

    await page.getByRole('button', { name: 'Xuất điểm danh', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await dialog.getByLabel('Trạng thái đăng ký').selectOption('REGISTERED');
    await dialog.getByLabel('Trạng thái điểm danh').selectOption('ACCEPTED');
    await dialog.getByLabel('Phương thức điểm danh').selectOption('DYNAMIC_QR');
    await dialog.getByLabel('Lớp sinh hoạt').selectOption('11111111-1111-1111-1111-111111111111');
    await dialog.getByLabel('Tìm theo MSSV hoặc họ tên').fill('Nguyễn Thị Ánh');

    const csvDownloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: /Tải xuống báo cáo/i }).click();
    const csvDownload = await csvDownloadPromise;

    expect(csvDownload.suggestedFilename()).toBe(`event-${EVENT_PUBLISHED.id}-attendance.csv`);
    const csvBytes = await readDownloadedBytes(csvDownload);
    expect(csvBytes[0]).toBe(0xef);
    expect(csvBytes[1]).toBe(0xbb);
    expect(csvBytes[2]).toBe(0xbf);

    const decodedCsv = csvBytes.toString('utf-8');
    expect(decodedCsv).toContain('0465105001,Nguyễn Thị Ánh Tuyết');
    expect(decodedCsv).toContain("'=CMD|' /C calc'!A0");
    expect(decodedCsv).not.toContain('personal_email');
    expect(decodedCsv).not.toContain('storage_key');
    expect(decodedCsv).not.toContain('latitude');

    await expect(dialog).toContainText('Đã xuất 2 dòng dữ liệu');
    expect(exportQueries[0]).toEqual({
      pathname: `/api/v1/events/${EVENT_PUBLISHED.id}/export`,
      params: {
        format: 'csv',
        status: 'REGISTERED',
        attendance: 'ACCEPTED',
        method: 'DYNAMIC_QR',
        classId: '11111111-1111-1111-1111-111111111111',
        q: 'Nguyễn Thị Ánh',
      },
    });

    // Also export XLSX on CANCELLED event detail screen
    await page.goto(`/events/${EVENT_CANCELLED.id}`);
    await page.getByRole('button', { name: 'Xuất điểm danh' }).click();
    const detailDialog = page.getByRole('dialog');
    await detailDialog.getByRole('radio', { name: /Excel \(\.xlsx\)/i }).check();

    const xlsxDownloadPromise = page.waitForEvent('download');
    await detailDialog.getByRole('button', { name: /Tải xuống báo cáo/i }).click();
    const xlsxDownload = await xlsxDownloadPromise;

    expect(xlsxDownload.suggestedFilename()).toBe(`event-${EVENT_CANCELLED.id}-attendance.xlsx`);
    const xlsxBytes = await readDownloadedBytes(xlsxDownload);
    expect(xlsxBytes.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    await expect(detailDialog).toContainText('Đã xuất 5 dòng dữ liệu');
  });

  test('Scenario 2: Empty dataset returns 200 with header-only file and 0-row confirmation', async ({ page }) => {
    await seedAuthAndCommonRoutes(page, OWNER_USER);

    await page.route('**/api/v1/events/*/export*', async (route: Route) => {
      const headerOnly =
        '\uFEFFSTT,Mã sự kiện,Tên sự kiện,Loại hoạt động,MSSV,Họ và tên,Mã lớp,Tên lớp,Khoa,Trạng thái đăng ký,Thời gian đăng ký (GMT+7),Trạng thái điểm danh,Phương thức điểm danh,Thời gian điểm danh (GMT+7),Điểm hoạt động\r\n';
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/csv;charset=UTF-8',
          'Content-Disposition': `attachment; filename="event-${EVENT_PUBLISHED.id}-attendance.csv"`,
          'X-Export-Row-Count': '0',
          'Access-Control-Expose-Headers': EXPOSE_HEADERS,
        },
        body: Buffer.from(headerOnly, 'utf-8'),
      });
    });

    await page.goto(`/events/${EVENT_PUBLISHED.id}`);
    await page.getByRole('button', { name: 'Xuất điểm danh' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Tìm theo MSSV hoặc họ tên').fill('KHONGTONTAI');

    const downloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: /Tải xuống báo cáo/i }).click();
    const download = await downloadPromise;
    const bytes = await readDownloadedBytes(download);

    expect(bytes.toString('utf-8').trim().split('\r\n')).toHaveLength(1);
    await expect(dialog).toContainText('Tập dữ liệu rỗng (0 dòng khớp bộ lọc)');
  });

  test('Scenario 3: RBAC hides Export buttons for STUDENT, blocks pure BCS/CVHT on /events [QE-219], and surfaces 403/404 API errors safely', async ({ page }) => {
    await seedAuthAndCommonRoutes(page, STUDENT_USER);
    await page.goto('/events');
    await expect(page.getByText(EVENT_PUBLISHED.title)).toBeVisible();
    await expect(page.getByRole('button', { name: /Xuất điểm danh/ })).toHaveCount(0);

    await page.goto(`/events/${EVENT_PUBLISHED.id}`);
    await expect(page.getByRole('heading', { name: EVENT_PUBLISHED.title })).toBeVisible();
    await expect(page.getByRole('button', { name: /Xuất điểm danh/ })).toHaveCount(0);

    for (const restrictedUser of [BCS_USER, CVHT_USER]) {
      await seedAuthAndCommonRoutes(page, restrictedUser);
      await page.goto('/events');
      await page.waitForURL((url) => url.pathname === '/unauthorized');
      await expect(page.getByRole('button', { name: /Xuất điểm danh/ })).toHaveCount(0);

      await page.goto(`/events/${EVENT_PUBLISHED.id}`);
      await page.waitForURL((url) => url.pathname === '/unauthorized');
      await expect(page.getByRole('button', { name: /Xuất điểm danh/ })).toHaveCount(0);
    }

    // Even if an owner opens modal for an out-of-scope or forbidden event, 404/403 renders ErrorBanner without download
    await seedAuthAndCommonRoutes(page, OWNER_USER);
    let callCount = 0;
    await page.route('**/api/v1/events/*/export*', async (route: Route) => {
      callCount += 1;
      if (callCount === 1) {
        await route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'FORBIDDEN', message: 'Bạn không có quyền.' }),
        });
        return;
      }
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'NOT_FOUND', message: 'Không tìm thấy tài nguyên.' }),
      });
    });

    await page.goto(`/events/${EVENT_PUBLISHED.id}`);
    await page.getByRole('button', { name: 'Xuất điểm danh' }).click();
    const dialog = page.getByRole('dialog');

    await dialog.getByRole('button', { name: /Tải xuống báo cáo/i }).click();
    await expect(dialog.getByRole('alert')).toContainText(/không có quyền xuất dữ liệu/i);

    await dialog.getByRole('button', { name: /Tải xuống báo cáo/i }).click();
    await expect(dialog.getByRole('alert')).toContainText(/Không tìm thấy sự kiện/i);
  });

  test('Scenario 4: Large dataset (15.000 rows) shows progress indicator and 400 maxRows limit surfaces error', async ({ page }) => {
    await seedAuthAndCommonRoutes(page, OWNER_USER);

    let attempt = 0;
    let releaseLargeExport!: () => void;
    const largeExportGate = new Promise<void>((resolve) => {
      releaseLargeExport = resolve;
    });

    await page.route('**/api/v1/events/*/export*', async (route: Route) => {
      attempt += 1;
      if (attempt === 1) {
        await largeExportGate;
        await route.fulfill({
          status: 200,
          headers: {
            'Content-Type': 'text/csv;charset=UTF-8',
            'Content-Disposition': `attachment; filename="event-${EVENT_PUBLISHED.id}-attendance.csv"`,
            'X-Export-Row-Count': '15000',
            'Access-Control-Expose-Headers': EXPOSE_HEADERS,
          },
          body: Buffer.from('\uFEFFSTT\r\n1\r\n', 'utf-8'),
        });
        return;
      }

      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'VALIDATION_FAILED',
          message: 'Số lượng bản ghi xuất vượt quá giới hạn cho phép (50000 dòng). Vui lòng thu hẹp bộ lọc.',
          details: { maxRows: 50000 },
        }),
      });
    });

    await page.goto(`/events/${EVENT_PUBLISHED.id}`);
    await page.getByRole('button', { name: 'Xuất điểm danh' }).click();
    const dialog = page.getByRole('dialog');

    const downloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: /Tải xuống báo cáo/i }).click();
    await expect(dialog.getByText(/Đang tạo và tải báo cáo từ máy chủ/i)).toBeVisible();

    releaseLargeExport();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`event-${EVENT_PUBLISHED.id}-attendance.csv`);
    await expect(dialog).toContainText(`Đã xuất ${(15000).toLocaleString('vi-VN')} dòng dữ liệu`);

    await dialog.getByRole('button', { name: /Tải xuống báo cáo/i }).click();
    await expect(dialog.getByRole('alert')).toContainText(/vượt quá giới hạn cho phép \(50000 dòng\)/i);
  });

  test('Scenario 5: QR roster export reconciles active filters and EventExportModal fits 320px mobile viewport without overflow', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await seedAuthAndCommonRoutes(page, OWNER_USER);

    await page.route(`**/api/v1/events/${EVENT_PUBLISHED.id}/qr`, async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          token: 'qr1.evt-63.100.sig',
          epoch: 100,
          validUntil: new Date(Date.now() + 8000).toISOString(),
          rotationSeconds: 10,
          serverTime: new Date().toISOString(),
        }),
      });
    });

    const participantsReply: EventParticipantsPage = {
      content: [
        {
          studentId: 'sv-1',
          studentCode: '0465105001',
          fullName: 'Nguyễn Thị Ánh Tuyết',
          className: 'K49CNTT1',
          status: 'REGISTERED',
          attendanceStatus: 'ACCEPTED',
          attendanceMethod: 'DYNAMIC_QR',
          attendanceAt: '2026-12-20T07:05:00Z',
          registeredAt: '2026-12-15T01:00:00Z',
        },
      ],
      totalElements: 12,
      totalPages: 1,
      size: 20,
      number: 0,
      counters: {
        registered: 45,
        waitingList: 0,
        checkedIn: 12,
        pendingEvidence: 0,
      },
    };

    await page.route(`**/api/v1/events/${EVENT_PUBLISHED.id}/participants*`, async (route: Route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(participantsReply),
      });
    });

    await page.route(`**/api/v1/events/${EVENT_PUBLISHED.id}/export*`, async (route: Route) => {
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/csv;charset=UTF-8',
          'Content-Disposition': `attachment; filename="event-${EVENT_PUBLISHED.id}-attendance.csv"`,
          'X-Export-Row-Count': '12',
          'Access-Control-Expose-Headers': EXPOSE_HEADERS,
        },
        body: Buffer.from(SAMPLE_CSV_BODY, 'utf-8'),
      });
    });

    // Part A: QR roster export carries active filters & reconciles count
    await page.goto(`/events/${EVENT_PUBLISHED.id}/qr`);
    await page.getByRole('button', { name: 'Theo dõi người tham gia' }).click();
    await expect(page.getByRole('heading', { name: 'Người tham gia' })).toBeVisible();

    await page.getByLabel('Trạng thái đăng ký').selectOption('REGISTERED');
    await page.getByLabel('Trạng thái điểm danh').selectOption('ACCEPTED');

    await page.getByRole('button', { name: 'Xuất báo cáo' }).click();
    const qrDialog = page.getByRole('dialog');
    await expect(qrDialog).toBeVisible();
    await expect(qrDialog.getByLabel('Trạng thái đăng ký')).toHaveValue('REGISTERED');
    await expect(qrDialog.getByLabel('Trạng thái điểm danh')).toHaveValue('ACCEPTED');

    const downloadPromise = page.waitForEvent('download');
    await qrDialog.getByRole('button', { name: /Tải xuống báo cáo/i }).click();
    await downloadPromise;
    await expect(qrDialog).toContainText('Đối chiếu khớp với danh sách nguồn (12 dòng).');

    // Part B: 320px mobile viewport on event detail management page & EventExportModal
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`/events/${EVENT_PUBLISHED.id}`);
    await page.getByRole('button', { name: 'Xuất điểm danh' }).click();
    const mobileDialog = page.getByRole('dialog');
    await expect(mobileDialog).toBeVisible();

    const overflow = await page.evaluate(() => {
      const dialogPanel = document.querySelector('[role="dialog"] > div');
      return {
        pageScrollWidth: document.documentElement.scrollWidth,
        pageClientWidth: document.documentElement.clientWidth,
        modalScrollWidth: dialogPanel ? dialogPanel.scrollWidth : 0,
        modalClientWidth: dialogPanel ? dialogPanel.clientWidth : 0,
      };
    });
    expect(overflow.pageScrollWidth).toBeLessThanOrEqual(overflow.pageClientWidth);
    expect(overflow.modalScrollWidth).toBeLessThanOrEqual(overflow.modalClientWidth);
    expect(pageErrors).toHaveLength(0);
  });

  test('Scenario 6: SYSTEM_ADMIN navigates to /admin/exports, filters events across owners, exports XLSX with departmentId, and non-admins are redirected', async ({ page }) => {
    const foreignDraftEvent = {
      id: 'evt-63-foreign-draft',
      title: 'Sự kiện Khoa Toán (Nháp Owner 2)',
      status: 'DRAFT',
      startAt: '2026-12-25T07:00:00Z',
      endAt: '2026-12-25T09:00:00Z',
      location: 'Phòng C101',
      activityType: 'Hội thảo học thuật',
      activityPoints: 5,
      quotaTotal: 80,
      registeredCount: 3,
    };

    const allAdminEvents = [
      {
        id: EVENT_PUBLISHED.id,
        title: EVENT_PUBLISHED.title,
        status: EVENT_PUBLISHED.status,
        startAt: EVENT_PUBLISHED.startAt,
        endAt: EVENT_PUBLISHED.endAt,
        location: EVENT_PUBLISHED.location,
        activityType: EVENT_PUBLISHED.activityType,
        activityPoints: EVENT_PUBLISHED.activityPoints,
        quotaTotal: EVENT_PUBLISHED.quotaTotal,
        registeredCount: EVENT_PUBLISHED.registeredCount,
      },
      foreignDraftEvent,
    ];

    await seedAuthAndCommonRoutes(page, ADMIN_USER);
    await page.route('**/api/v1/admin/class-assignments*', async (route: Route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });
    await page.route('**/api/v1/admin/exports/events*', async (route: Route) => {
      const url = new URL(route.request().url());
      const statusParam = url.searchParams.get('status');
      const qParam = (url.searchParams.get('q') ?? '').trim().toLowerCase();
      const filtered = allAdminEvents.filter((evt) => {
        if (statusParam && evt.status !== statusParam) return false;
        if (qParam && !evt.title.toLowerCase().includes(qParam)) return false;
        return true;
      });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          content: filtered,
          totalElements: filtered.length,
          totalPages: filtered.length > 0 ? 1 : 0,
          size: 12,
          number: 0,
        }),
      });
    });

    const capturedParams: Array<Record<string, string>> = [];
    await page.route(`**/api/v1/events/${foreignDraftEvent.id}/export*`, async (route: Route) => {
      const url = new URL(route.request().url());
      capturedParams.push(Object.fromEntries(url.searchParams.entries()));
      const xlsxMagic = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="event-${foreignDraftEvent.id}-attendance.xlsx"`,
          'X-Export-Row-Count': '3',
          'Access-Control-Expose-Headers': EXPOSE_HEADERS,
        },
        body: xlsxMagic,
      });
    });

    await page.goto('/admin/assignments');
    const adminExportNav = page.getByRole('link', { name: 'Xuất điểm danh' });
    await expect(adminExportNav).toBeVisible();
    await adminExportNav.click();

    await expect(page).toHaveURL(/\/admin\/exports$/);
    await expect(page.getByRole('heading', { name: 'Xuất báo cáo điểm danh' })).toBeVisible();
    await expect(page.getByText(EVENT_PUBLISHED.title)).toBeVisible();
    await expect(page.getByText(foreignDraftEvent.title)).toBeVisible();

    await page.getByLabel('Trạng thái sự kiện').selectOption('DRAFT');
    await page.getByLabel('Tìm kiếm sự kiện theo tên tiêu đề').fill('Khoa Toán');
    await expect(page.getByText(foreignDraftEvent.title)).toBeVisible();
    await expect(page.getByText(EVENT_PUBLISHED.title)).toHaveCount(0);

    await page.getByRole('button', { name: `Xuất điểm danh: ${foreignDraftEvent.title}` }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await dialog.getByRole('radio', { name: /Excel \(\.xlsx\)/i }).check();
    await dialog.getByLabel('Khoa / Đơn vị').selectOption('dddddddd-dddd-dddd-dddd-dddddddddddd');

    const downloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: /Tải xuống báo cáo/i }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe(`event-${foreignDraftEvent.id}-attendance.xlsx`);
    const bytes = await readDownloadedBytes(download);
    expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    await expect(dialog).toContainText('Đã xuất 3 dòng dữ liệu');
    expect(capturedParams[0]).toEqual({
      format: 'xlsx',
      departmentId: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
    });

    // Non-admin users navigating directly to /admin/exports must be redirected to /unauthorized
    for (const nonAdmin of [STUDENT_USER, OWNER_USER]) {
      await seedAuthAndCommonRoutes(page, nonAdmin);
      await page.goto('/admin/exports');
      await expect(page).toHaveURL(/\/unauthorized$/);
    }
  });
});
