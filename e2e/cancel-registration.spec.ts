import { test, expect } from '@playwright/test';

const TIMEZONE = 'Asia/Ho_Chi_Minh';

function formatExpectedViDateTime(date: Date): string {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

function buildEventDetail(overrides: Record<string, unknown> = {}) {
  const startMs = Date.now() + 24 * 3600_000;
  return {
    id: 'evt-qe40-1',
    title: 'Hội thảo Kỹ năng Nghề nghiệp QNU',
    description: 'Sự kiện kiểm thử E2E chức năng hủy đăng ký.',
    location: 'Hội trường A',
    startAt: new Date(startMs).toISOString(),
    endAt: new Date(startMs + 2 * 3600_000).toISOString(),
    registrationDeadline: new Date(startMs - 2 * 3600_000).toISOString(),
    attendanceOpenAt: new Date(startMs - 15 * 60_000).toISOString(),
    attendanceCloseAt: new Date(startMs + 2 * 3600_000).toISOString(),
    attendanceMethod: 'DYNAMIC_QR',
    qrRotationSeconds: 10,
    qrGraceSeconds: 3,
    quotaTotal: 50,
    registeredCount: 10,
    remainingQuota: 40,
    registrationOpen: true,
    attendanceOpen: false,
    myRegistrationStatus: 'REGISTERED',
    status: 'PUBLISHED',
    activityType: 'Hội thảo',
    activityPoints: 5,
    ownerId: 'owner-1',
    audienceClassIds: ['k49-cntt1'],
    eligible: true,
    version: 1,
    ...overrides,
  };
}

test.describe('Cancel Registration & 12h Cutoff Flow [QE-40]', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/v1/auth/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'mock-student-id',
          loginId: 'sv001',
          fullName: 'Sinh Viên Test',
          roles: ['STUDENT'],
          classId: 'k49-cntt1',
        }),
      });
    });

    await page.addInitScript(() => {
      sessionStorage.setItem('qnu_events_access_token', 'mock_student_token');
      sessionStorage.setItem(
        'qnu_events_user_info',
        JSON.stringify({
          id: 'mock-student-id',
          loginId: 'sv001',
          fullName: 'Sinh Viên Test',
          roles: ['STUDENT'],
          classId: 'k49-cntt1',
        })
      );
    });
  });

  test('REGISTERED before 12h cutoff cancels with Idempotency-Key and transitions to CANCELLED with re-register CTA', async ({
    page,
  }) => {
    const startMs = Date.now() + 24 * 3600_000;
    const cutoffText = formatExpectedViDateTime(new Date(startMs - 12 * 3600_000));
    const registeredAt = new Date(Date.now() - 3600_000).toISOString();
    let regStatus: 'REGISTERED' | 'CANCELLED' = 'REGISTERED';
    let capturedIdempotencyKey: string | undefined;

    await page.route('**/api/v1/events/evt-qe40-1', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          buildEventDetail({
            startAt: new Date(startMs).toISOString(),
            endAt: new Date(startMs + 2 * 3600_000).toISOString(),
            registrationDeadline: new Date(startMs - 2 * 3600_000).toISOString(),
            registeredCount: regStatus === 'CANCELLED' ? 9 : 10,
            remainingQuota: regStatus === 'CANCELLED' ? 41 : 40,
            myRegistrationStatus: regStatus,
          })
        ),
      });
    });

    await page.route('**/api/v1/events/evt-qe40-1/attendance/me', async (route) => {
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
    });

    await page.route('**/api/v1/events/evt-qe40-1/registrations/me', async (route) => {
      if (route.request().method() === 'DELETE') {
        capturedIdempotencyKey = route.request().headers()['idempotency-key'];
        regStatus = 'CANCELLED';
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ id: 'reg-e2e-1', status: 'CANCELLED' }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'reg-e2e-1',
          status: regStatus,
          registeredAt,
        }),
      });
    });

    await page.goto('/events/evt-qe40-1');

    const cancelBtn = page.getByRole('button', { name: 'Hủy đăng ký' });
    await expect(cancelBtn).toBeEnabled();
    await cancelBtn.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Xác nhận hủy đăng ký');
    await expect(dialog).toContainText(cutoffText);

    await dialog.getByRole('button', { name: 'Xác nhận hủy' }).click();

    await expect(dialog).toBeHidden();
    expect(capturedIdempotencyKey).toBeTruthy();
    expect(capturedIdempotencyKey!.trim().length).toBeGreaterThan(0);

    await expect(page.getByRole('status')).toContainText(
      /Đã hủy đăng ký thành công\. Suất của bạn đã được hoàn lại\./i
    );
    await expect(page.getByText('Bạn đã hủy đăng ký sự kiện này trước đó.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Đăng ký giữ chỗ/i })).toBeEnabled();
  });

  test('REGISTERED inside 12h cutoff disables cancel button and shows 12h cutoff notice', async ({
    page,
  }) => {
    const startMs = Date.now() + 6 * 3600_000;
    const cutoffText = formatExpectedViDateTime(new Date(startMs - 12 * 3600_000));

    await page.route('**/api/v1/events/evt-qe40-cutoff', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          buildEventDetail({
            id: 'evt-qe40-cutoff',
            startAt: new Date(startMs).toISOString(),
            endAt: new Date(startMs + 2 * 3600_000).toISOString(),
            registrationDeadline: new Date(startMs - 1 * 3600_000).toISOString(),
          })
        ),
      });
    });

    await page.route('**/api/v1/events/evt-qe40-cutoff/attendance/me', async (route) => {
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
    });

    await page.route('**/api/v1/events/evt-qe40-cutoff/registrations/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'reg-e2e-2',
          status: 'REGISTERED',
          registeredAt: new Date(Date.now() - 3600_000).toISOString(),
        }),
      });
    });

    await page.goto('/events/evt-qe40-cutoff');

    const cancelBtn = page.getByRole('button', { name: 'Hủy đăng ký' });
    await expect(cancelBtn).toBeDisabled();
    const note = page.getByRole('note');
    await expect(note).toContainText(
      /Không thể hủy đăng ký — đã quá mốc 12 giờ trước khi sự kiện bắt đầu/i
    );
    await expect(note).toContainText(cutoffText);
  });

  test('409 CANCELLATION_CUTOFF_PASSED on confirm closes dialog, shows ErrorBanner, and latches cutoff block', async ({
    page,
  }) => {
    const startMs = Date.now() + 24 * 3600_000;

    await page.route('**/api/v1/events/evt-qe40-skew', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          buildEventDetail({
            id: 'evt-qe40-skew',
            startAt: new Date(startMs).toISOString(),
            endAt: new Date(startMs + 2 * 3600_000).toISOString(),
          })
        ),
      });
    });

    await page.route('**/api/v1/events/evt-qe40-skew/attendance/me', async (route) => {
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
    });

    await page.route('**/api/v1/events/evt-qe40-skew/registrations/me', async (route) => {
      if (route.request().method() === 'DELETE') {
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 'CANCELLATION_CUTOFF_PASSED',
            message: 'Đã quá thời hạn cho phép hủy đăng ký sự kiện.',
          }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'reg-e2e-3',
          status: 'REGISTERED',
          registeredAt: new Date(Date.now() - 3600_000).toISOString(),
        }),
      });
    });

    await page.goto('/events/evt-qe40-skew');

    await page.getByRole('button', { name: 'Hủy đăng ký' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Xác nhận hủy' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByRole('alert')).toContainText(
      'Đã quá mốc 12 giờ trước khi sự kiện bắt đầu nên bạn không thể hủy đăng ký.'
    );
    await expect(page.getByRole('button', { name: 'Hủy đăng ký' })).toBeDisabled();
    await expect(page.getByRole('note')).toContainText(
      /Không thể hủy đăng ký — đã quá mốc 12 giờ trước khi sự kiện bắt đầu/i
    );
  });

  test('WAITING_LIST inside 12h cutoff keeps cancel enabled, warns about FIFO loss, and cancels successfully', async ({
    page,
  }) => {
    const startMs = Date.now() + 2 * 3600_000;
    const waitingAt = new Date(Date.now() - 1800_000).toISOString();
    let regStatus: 'WAITING_LIST' | 'CANCELLED' = 'WAITING_LIST';

    await page.route('**/api/v1/events/evt-qe40-wl', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          buildEventDetail({
            id: 'evt-qe40-wl',
            startAt: new Date(startMs).toISOString(),
            endAt: new Date(startMs + 2 * 3600_000).toISOString(),
            registrationDeadline: new Date(startMs - 1 * 3600_000).toISOString(),
            registeredCount: 50,
            remainingQuota: 0,
            registrationOpen: false,
            myRegistrationStatus: regStatus,
          })
        ),
      });
    });

    await page.route('**/api/v1/events/evt-qe40-wl/attendance/me', async (route) => {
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
    });

    await page.route('**/api/v1/events/evt-qe40-wl/registrations/me', async (route) => {
      if (route.request().method() === 'DELETE') {
        regStatus = 'CANCELLED';
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ id: 'reg-e2e-4', status: 'CANCELLED' }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'reg-e2e-4',
          status: regStatus,
          waitPosition: regStatus === 'WAITING_LIST' ? 2 : null,
          waitingAt,
          registeredAt: waitingAt,
        }),
      });
    });

    await page.goto('/events/evt-qe40-wl');

    await expect(page.getByText('Bạn đang ở trong danh sách chờ')).toBeVisible();
    await expect(page.getByTestId('waitlist-position-badge')).toHaveText(/Vị trí hàng chờ: #2/i);

    const cancelBtn = page.getByRole('button', { name: 'Hủy đăng ký' });
    await expect(cancelBtn).toBeEnabled();
    await cancelBtn.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Xác nhận rời danh sách chờ');
    await expect(dialog).toContainText(/mất vị trí FIFO hiện tại/i);

    await dialog.getByRole('button', { name: 'Xác nhận hủy' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByRole('status')).toContainText('Đã rời danh sách chờ thành công.');
  });
});
