import { test, expect, type Page } from '@playwright/test';

const RESTRICTION_ID = '11111111-2222-3333-4444-555555555555';
const SOURCE_EVENT_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee1';
const TARGET_EVENT_ID = 'bbbbbbbb-cccc-dddd-eeee-fffffffffff2';
const BANNED_UNTIL = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();
const CREATED_AT = new Date(Date.now() - 60_000).toISOString();

const STUDENT = {
  id: 'std-1',
  loginId: 'sv001',
  fullName: 'Sinh viên Bị Phạt',
  roles: ['STUDENT'],
  classId: 'cls-1',
};

const OWNER = {
  id: 'owner-1',
  loginId: 'owner01',
  fullName: 'Chủ Sự Kiện 1',
  roles: ['EVENT_OWNER'],
  classId: null,
};

function makeRestrictionDto(
  status: 'ACTIVE' | 'PAUSED' = 'ACTIVE',
  pausedByAppealId: string | null = null
) {
  return {
    id: RESTRICTION_ID,
    studentId: STUDENT.id,
    sourceEventId: SOURCE_EVENT_ID,
    sourceEventTitle: 'Hội thảo Bỏ Lỡ',
    bannedUntil: BANNED_UNTIL,
    status,
    pausedByAppealId,
    liftedBy: null,
    liftedReason: null,
    liftedAt: null,
    createdAt: CREATED_AT,
  };
}

function buildEventSummary(id: string, title: string) {
  const startMs = Date.now() + 48 * 3600_000;
  return {
    id,
    title,
    location: 'Hội trường A',
    startAt: new Date(startMs).toISOString(),
    endAt: new Date(startMs + 2 * 3600_000).toISOString(),
    registrationDeadline: new Date(startMs - 2 * 3600_000).toISOString(),
    quotaTotal: 50,
    registeredCount: 10,
    remainingQuota: 40,
    registrationOpen: true,
    attendanceOpen: false,
    myRegistrationStatus: null,
    status: 'PUBLISHED',
    activityType: 'Hội thảo khoa học',
    activityPoints: 5,
  };
}

function buildEventDetail(id: string, title: string) {
  return {
    ...buildEventSummary(id, title),
    description: 'Sự kiện kiểm thử E2E QE-14.',
    attendanceOpenAt: new Date(Date.now() + 47 * 3600_000).toISOString(),
    attendanceCloseAt: new Date(Date.now() + 50 * 3600_000).toISOString(),
    attendanceMethod: 'DYNAMIC_QR',
    qrRotationSeconds: 10,
    qrGraceSeconds: 3,
    ownerId: 'owner-1',
    audienceClassIds: ['cls-1'],
    eligible: true,
    version: 1,
  };
}

async function seedSession(page: Page, user: typeof STUDENT | typeof OWNER) {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) })
  );
  await page.addInitScript((authUser) => {
    sessionStorage.setItem('qnu_events_access_token', 'mock_token');
    sessionStorage.setItem('qnu_events_user_info', JSON.stringify(authUser));
  }, user);
}

test.describe('7-day No-show restriction & owner lift UI [QE-14]', () => {
  test('restricted STUDENT sees ACTIVE banner from GET /api/v1/me/restrictions, receives 403 STUDENT_PENALIZED, and banner clears immediately after Owner lift even with old notification present', async ({
    page,
  }) => {
    await seedSession(page, STUDENT);
    let serverRestrictions: Array<ReturnType<typeof makeRestrictionDto>> = [
      makeRestrictionDto('ACTIVE'),
    ];
    let restrictionCalls = 0;

    await page.route('**/api/v1/me/restrictions', (route) => {
      restrictionCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(serverRestrictions),
      });
    });

    // Giữ nguyên thông báo NOTIFY_NO_SHOW_RESTRICTED để chứng minh FE không tự suy diễn trạng thái từ notification (R9 Blocker #1)
    await page.route('**/api/v1/me/notifications*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          content: [
            {
              id: 'notif-ban-1',
              type: 'NOTIFY_NO_SHOW_RESTRICTED',
              title: 'Cảnh báo hạn chế đăng ký do vắng mặt',
              body: 'Bạn bị khóa đăng ký 7 ngày.',
              payload: {
                eventId: SOURCE_EVENT_ID,
                eventTitle: 'Hội thảo Bỏ Lỡ',
                restrictionId: RESTRICTION_ID,
                restrictionDays: 7,
                bannedUntil: BANNED_UNTIL,
              },
              readAt: null,
              createdAt: CREATED_AT,
            },
          ],
          totalElements: 1,
          totalPages: 1,
          size: 50,
          number: 0,
          unreadCount: 1,
        }),
      })
    );

    await page.route('**/api/v1/events?*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          content: [buildEventSummary(TARGET_EVENT_ID, 'Sự kiện Mới Cần Đăng Ký')],
          totalElements: 1,
          totalPages: 1,
          size: 12,
          number: 0,
        }),
      })
    );

    await page.route(`**/api/v1/events/${TARGET_EVENT_ID}`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(buildEventDetail(TARGET_EVENT_ID, 'Sự kiện Mới Cần Đăng Ký')),
      })
    );

    await page.route(`**/api/v1/events/${TARGET_EVENT_ID}/registrations/me`, (route) =>
      route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'NOT_FOUND', message: 'Chưa đăng ký.' }),
      })
    );

    await page.route(`**/api/v1/events/${TARGET_EVENT_ID}/registrations`, (route) =>
      route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'STUDENT_PENALIZED',
          message: 'Tài khoản sinh viên đang bị hạn chế đăng ký sự kiện.',
          details: {
            restrictionId: RESTRICTION_ID,
            sourceEventId: SOURCE_EVENT_ID,
            bannedUntil: BANNED_UNTIL,
          },
        }),
      })
    );

    await page.route('**/api/v1/me/history*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          content: [],
          totalElements: 0,
          totalPages: 0,
          size: 20,
          number: 0,
        }),
      })
    );

    await page.goto('/events');
    const eventsBanner = page.getByTestId('student-restriction-banner');
    await expect(eventsBanner).toBeVisible();
    await expect(eventsBanner).toContainText(RESTRICTION_ID);
    await expect(eventsBanner).toContainText('Hội thảo Bỏ Lỡ');

    await page.getByRole('link', { name: 'Sự kiện Mới Cần Đăng Ký' }).click();
    await expect(page).toHaveURL(new RegExp(`/events/${TARGET_EVENT_ID}`));
    await expect(page.getByTestId('student-restriction-banner')).toBeVisible();

    await page.getByRole('button', { name: /Đăng ký giữ chỗ/i }).click();
    await expect(page.getByTestId('penalized-details-strip')).toContainText(RESTRICTION_ID);
    await expect(page.getByText(/Mã lỗi: STUDENT_PENALIZED/)).toBeVisible();

    await page.getByRole('link', { name: /Gửi khiếu nại \/ Xin miễn phạt/i }).click();
    await expect(page).toHaveURL(/\/history/);
    await expect(page.getByTestId('student-restriction-banner')).toBeVisible();

    // Owner gỡ phạt trên BE -> server trả [] -> reload trang vẫn ẩn hoàn toàn dù notification cũ vẫn tồn tại
    serverRestrictions = [];
    const callsBeforeReload = restrictionCalls;
    await page.reload();
    await expect(
      page.getByRole('heading', { name: /Lịch sử sự kiện & Điểm rèn luyện/i })
    ).toBeVisible();
    await expect.poll(() => restrictionCalls).toBeGreaterThan(callsBeforeReload);
    await expect(page.getByTestId('student-restriction-banner')).toHaveCount(0);
    await expect(page.getByTestId('student-restriction-paused-banner')).toHaveCount(0);
  });

  test('STUDENT with PAUSED restriction keeps PAUSED banner after registering successfully (201 Created) [R9 Blocker #3]', async ({
    page,
  }) => {
    await seedSession(page, STUDENT);
    let registered = false;
    let restrictionsCalls = 0;

    await page.route('**/api/v1/me/restrictions', (route) => {
      restrictionsCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([makeRestrictionDto('PAUSED', 'appeal-1')]),
      });
    });

    await page.route('**/api/v1/me/notifications*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          content: [],
          totalElements: 0,
          totalPages: 0,
          size: 10,
          number: 0,
          unreadCount: 0,
        }),
      })
    );

    await page.route(`**/api/v1/events/${TARGET_EVENT_ID}`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(buildEventDetail(TARGET_EVENT_ID, 'Sự kiện Đăng Ký Khi Tạm Dừng')),
      })
    );

    await page.route(`**/api/v1/events/${TARGET_EVENT_ID}/registrations/me`, (route) => {
      if (!registered) {
        return route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'NOT_FOUND', message: 'Chưa đăng ký.' }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'reg-1',
          status: 'REGISTERED',
          registeredAt: new Date().toISOString(),
        }),
      });
    });

    await page.route(`**/api/v1/events/${TARGET_EVENT_ID}/attendance/me`, (route) =>
      route.fulfill({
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
      })
    );

    await page.route(`**/api/v1/events/${TARGET_EVENT_ID}/registrations`, (route) => {
      registered = true;
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'reg-1',
          status: 'REGISTERED',
          alreadyRegistered: false,
        }),
      });
    });

    await page.goto(`/events/${TARGET_EVENT_ID}`);
    const pausedBanner = page.getByTestId('student-restriction-paused-banner');
    await expect(pausedBanner).toBeVisible();
    await expect(pausedBanner).toContainText('Hội thảo Bỏ Lỡ');
    const callsBeforeRegister = restrictionsCalls;

    await page.getByRole('button', { name: /Đăng ký giữ chỗ/i }).click();
    await expect(page.getByText(/Bạn đã đăng ký giữ chỗ thành công!/i)).toBeVisible();
    await expect.poll(() => restrictionsCalls).toBeGreaterThan(callsBeforeRegister);
    await expect(pausedBanner).toBeVisible();

    await page.reload();
    await expect(page.getByText(/Bạn đã giữ chỗ thành công!/i)).toBeVisible();
    await expect(pausedBanner).toBeVisible();
  });

  test('EVENT_OWNER navigates to /owner/restrictions and lifts a restriction after confirming', async ({
    page,
  }) => {
    await seedSession(page, OWNER);
    let capturedBody: Record<string, unknown> | null = null;
    let lifted = false;

    await page.route('**/api/v1/me/notifications*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          content: [],
          totalElements: 0,
          totalPages: 0,
          size: 10,
          number: 0,
          unreadCount: 0,
        }),
      })
    );

    await page.route('**/api/v1/events*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          content: [],
          totalElements: 0,
          totalPages: 0,
          size: 12,
          number: 0,
        }),
      })
    );

    await page.route('**/api/v1/owner/restrictions*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          content: lifted
            ? []
            : [
                {
                  ...makeRestrictionDto('ACTIVE'),
                  studentCode: '4901040001',
                  studentFullName: STUDENT.fullName,
                  className: 'K49CNTT1',
                },
              ],
          totalElements: lifted ? 0 : 1,
          totalPages: lifted ? 0 : 1,
          size: 20,
          number: 0,
        }),
      })
    );

    await page.route(`**/api/v1/restrictions/${RESTRICTION_ID}/lift`, async (route) => {
      capturedBody = route.request().postDataJSON() as Record<string, unknown>;
      lifted = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: RESTRICTION_ID,
          studentId: 'std-1',
          sourceEventId: SOURCE_EVENT_ID,
          sourceEventTitle: 'Hội thảo Bỏ Lỡ',
          bannedUntil: BANNED_UNTIL,
          status: 'LIFTED',
          pausedByAppealId: null,
          liftedBy: OWNER.id,
          liftedReason: 'Sinh viên đã bổ sung minh chứng hợp lệ.',
          liftedAt: new Date().toISOString(),
          createdAt: CREATED_AT,
        }),
      });
    });

    await page.goto('/events');
    await page.getByRole('link', { name: 'Gỡ chế tài no-show' }).click();
    await expect(page).toHaveURL(/\/owner\/restrictions/);

    const row = page.getByRole('row').filter({ hasText: STUDENT.fullName });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Gỡ chế tài' }).click();

    const liftForm = page.getByRole('form', { name: 'Biểu mẫu gỡ chế tài' });
    await liftForm.getByLabel(/Lý do gỡ chế tài/).fill('Sinh viên đã bổ sung minh chứng hợp lệ.');
    await liftForm.getByRole('button', { name: 'Gỡ chế tài' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(RESTRICTION_ID);
    await dialog.getByRole('button', { name: 'Xác nhận gỡ' }).click();

    await expect(dialog).toBeHidden();
    expect(capturedBody).toEqual({ reason: 'Sinh viên đã bổ sung minh chứng hợp lệ.' });

    const successCard = page.getByTestId('lift-success-card');
    await expect(successCard).toBeVisible();
    await expect(successCard).toContainText('Đã gỡ chế tài');
    await expect(successCard).toContainText('Hội thảo Bỏ Lỡ');
  });

  test('STUDENT navigating to /owner/restrictions is redirected to /unauthorized and lift API is never called', async ({
    page,
  }) => {
    await seedSession(page, STUDENT);
    let liftCalls = 0;

    await page.route('**/api/v1/restrictions/*/lift', (route) => {
      liftCalls += 1;
      return route.abort();
    });

    await page.route('**/api/v1/me/restrictions', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([]),
      })
    );

    await page.route('**/api/v1/me/notifications*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          content: [],
          totalElements: 0,
          totalPages: 0,
          size: 10,
          number: 0,
          unreadCount: 0,
        }),
      })
    );

    await page.goto('/owner/restrictions');
    await expect(page).toHaveURL(/\/unauthorized/);
    await expect(
      page.getByRole('heading', { name: 'Gỡ chế tài hạn chế đăng ký (No-show)' })
    ).toHaveCount(0);
    expect(liftCalls).toBe(0);
  });
});
