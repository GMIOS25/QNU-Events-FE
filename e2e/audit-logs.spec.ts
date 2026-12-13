import { test, expect, type Page } from '@playwright/test';

// QE-208: UI tra cứu nhật ký kiểm toán (SYSTEM_ADMIN) + negative authz. API được mock bằng page.route.

interface MockUser {
  id: string;
  loginId: string;
  fullName: string;
  roles: string[];
  classId: string | null;
}

const ADMIN: MockUser = { id: 'admin-1', loginId: 'admin01', fullName: 'Quản trị viên', roles: ['SYSTEM_ADMIN'], classId: null };
const STUDENT: MockUser = { id: 'sv-1', loginId: 'sv001', fullName: 'Sinh viên 1', roles: ['STUDENT'], classId: 'class-1' };

const AUDIT_PAGE = {
  content: [
    {
      id: 'log-1',
      occurredAt: '2026-12-01T02:00:00Z',
      actorId: 'u-1',
      actorLoginId: 'cvht01',
      actorFullName: 'Cố Vấn Học Tập 1',
      actorRole: 'CVHT',
      action: 'APPEAL_DECIDED',
      targetType: 'APPEAL',
      targetId: 'ap-1',
      outcome: 'SUCCESS',
      reasonCode: null,
      details: { before: { status: 'PENDING' }, after: { status: 'ACCEPTED' }, token: '[REDACTED]' },
      requestId: 'req-123',
    },
  ],
  totalElements: 1,
  totalPages: 1,
  size: 20,
  number: 0,
};

async function seedSession(page: Page, user: MockUser, auditRequests: string[]) {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) })
  );
  await page.route('**/api/v1/events*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ content: [], totalElements: 0, totalPages: 0, size: 20, number: 0 }),
    })
  );
  await page.route('**/api/v1/admin/audit-logs/actions', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(['APPEAL_DECIDED']) })
  );
  await page.route('**/api/v1/admin/audit-logs?*', (route) => {
    auditRequests.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(AUDIT_PAGE) });
  });
  await page.addInitScript((authUser) => {
    sessionStorage.setItem('qnu_events_access_token', 'mock_token');
    sessionStorage.setItem('qnu_events_user_info', JSON.stringify(authUser));
  }, user);
}

test.describe('Admin audit logs (QE-208)', () => {
  test('SYSTEM_ADMIN searches logs and opens a read-only detail', async ({ page }) => {
    const auditRequests: string[] = [];
    await seedSession(page, ADMIN, auditRequests);

    await page.goto('/admin/audit-logs');
    await expect(page.getByRole('heading', { name: 'Nhật ký kiểm toán' })).toBeVisible();
    await expect(page.getByText('Cố Vấn Học Tập 1')).toBeVisible();

    await page.getByLabel('Vai trò').selectOption('CVHT');
    await page.getByRole('button', { name: 'Tìm' }).click();
    await expect.poll(() => auditRequests.some((u) => u.includes('actorRole=CVHT'))).toBe(true);

    await page.getByRole('button', { name: 'Chi tiết' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('audit-details-json')).toContainText('[REDACTED]');
    await expect(dialog.getByRole('button', { name: /Sửa|Xóa/ })).toHaveCount(0);
  });

  test('STUDENT opening /admin/audit-logs is redirected and the audit API is never called', async ({ page }) => {
    const auditRequests: string[] = [];
    await seedSession(page, STUDENT, auditRequests);

    await page.goto('/admin/audit-logs');
    await expect(page).toHaveURL(/\/unauthorized|\/events/);
    await expect(page.getByRole('heading', { name: 'Nhật ký kiểm toán' })).toHaveCount(0);
    expect(auditRequests).toHaveLength(0);
  });
});
