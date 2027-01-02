import { test, expect, type Page, type Response } from '@playwright/test';

/**
 * Live FE <-> BE Smoke E2E (QE-227).
 *
 * ZERO `page.route()` mocks. Every request hits a real running backend + frontend.
 *
 * Environment variables:
 *   LIVE_BASE_URL       Target frontend URL (default: http://127.0.0.1:5173)
 *   LIVE_READONLY       Set to "1" to run non-mutating smoke checks safe for live staging
 *                       (e.g. https://qnuevents.cuog-hub.me).
 *
 * Full mode prerequisite (when LIVE_READONLY != "1"):
 *   1. Start PostgreSQL 17, QNU-Events-BE, and QNU-Events-FE locally.
 *   2. Seed the synthetic QA dataset (provides pure BCS `qa_bcs_only01`, class assignments,
 *      events, evidences, and restrictions that DemoDataSeeder alone does not create):
 *        pwsh ./scripts/load-qa-dataset.ps1   (from QNU-Events-BE)
 *   3. Supply credentials strictly via environment variables (no hardcoded passwords — R7):
 *        LIVE_OWNER_USER / LIVE_OWNER_PASS     (e.g. qa_owner01)
 *        LIVE_STUDENT_USER / LIVE_STUDENT_PASS (e.g. qa_sv_0500 — unregistered on upcoming QA events)
 *        LIVE_BCS_USER / LIVE_BCS_PASS         (e.g. qa_bcs_only01 — pure CLASS_REPRESENTATIVE)
 *        LIVE_ADMIN_USER / LIVE_ADMIN_PASS     (e.g. qa_admin01)
 */

const BASE_URL = (process.env.LIVE_BASE_URL?.trim() || 'http://127.0.0.1:5173').replace(/\/+$/, '');
const IS_READONLY = process.env.LIVE_READONLY === '1';
const IS_HTTPS = BASE_URL.startsWith('https://');

interface Telemetry {
  consoleErrors: string[];
  pageErrors: string[];
  serverErrors: string[];
  forbiddenResponses: string[];
}

function attachTelemetry(page: Page): Telemetry {
  const telemetry: Telemetry = {
    consoleErrors: [],
    pageErrors: [],
    serverErrors: [],
    forbiddenResponses: [],
  };

  page.on('pageerror', (err) => {
    telemetry.pageErrors.push(err.message);
  });

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const locUrl = msg.location().url || '';
    // Browser emits a console error when SPA bootstrap probes /api/v1/auth/me before sign-in.
    if (text.includes('401') && text.includes('Unauthorized')) return;
    // Expected REST 404 when an unregistered student opens an event detail page and probes /registrations/me.
    if (
      text.includes('404') &&
      /\/api\/v1\/events\/[0-9a-f-]{36}\/registrations\/me(?:\?|$)/i.test(locUrl)
    ) {
      return;
    }
    // Synthetic QA dataset seeds non-routable placeholder banner URLs under events.qnu.edu.vn/banners/qa-event-*.
    if (
      text.includes('ERR_NAME_NOT_RESOLVED') &&
      /^https:\/\/events\.qnu\.edu\.vn\/banners\/qa-event-/i.test(locUrl)
    ) {
      return;
    }
    telemetry.consoleErrors.push(locUrl ? `${text} (${locUrl})` : text);
  });

  page.on('response', (res: Response) => {
    const status = res.status();
    if (status >= 500) {
      telemetry.serverErrors.push(`${status} ${res.request().method()} ${res.url()}`);
    }
    if (status === 403) {
      telemetry.forbiddenResponses.push(`${status} ${res.request().method()} ${res.url()}`);
    }
  });

  return telemetry;
}

function assertHealthyTelemetry(telemetry: Telemetry, label: string): void {
  expect(telemetry.pageErrors, `${label}: unexpected pageerror`).toEqual([]);
  expect(telemetry.serverErrors, `${label}: unexpected 5xx response`).toEqual([]);
  expect(telemetry.consoleErrors, `${label}: unexpected console.error`).toEqual([]);
}

function requireEnvPair(userKey: string, passKey: string): { user: string; pass: string } {
  const user = process.env[userKey]?.trim();
  const pass = process.env[passKey];
  if (!user || !pass) {
    throw new Error(
      `Missing required env vars ${userKey} / ${passKey} for full live E2E mode. ` +
        `Seed QA dataset via scripts/load-qa-dataset.ps1 and provide credentials, ` +
        `or run with LIVE_READONLY=1 against live staging.`
    );
  }
  return { user, pass };
}

async function login(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.fill('input[name="loginId"]', username);
  await page.fill('input[name="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 });
}

async function logout(page: Page): Promise<void> {
  await page.locator('button[title="Đăng xuất"]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await page.waitForURL(/\/login/, { timeout: 15_000 });
}

test.describe('Live read-only smoke (safe for staging)', () => {
  test('readiness probe, /login render, security headers, unauth /api/v1/auth/me', async ({
    page,
    request,
  }) => {
    const telemetry = attachTelemetry(page);

    const readiness = await request.get(`${BASE_URL}/actuator/health/readiness`);
    expect(readiness.status(), 'readiness status').toBe(200);
    const readinessBody = await readiness.json();
    expect(readinessBody.status).toBe('UP');

    const unauthMe = await request.get(`${BASE_URL}/api/v1/auth/me`);
    expect(unauthMe.status(), 'unauth /api/v1/auth/me must return 401').toBe(401);

    const loginResponse = await page.goto('/login', { waitUntil: 'networkidle' });
    expect(loginResponse, '/login response').not.toBeNull();
    expect(loginResponse!.status()).toBe(200);

    const headers = loginResponse!.headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    if (IS_HTTPS) {
      expect(headers['strict-transport-security'], 'HSTS header on HTTPS').toBeTruthy();
      expect(headers['content-security-policy'], 'CSP header on HTTPS').toBeTruthy();
    }

    await expect(page.locator('h2')).toContainText(/QNU Events/i);
    await expect(page.locator('input[name="loginId"]')).toBeVisible();
    await expect(page.locator('input[name="password"]')).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toContainText(/Đăng nhập/i);

    assertHealthyTelemetry(telemetry, 'read-only smoke');
  });
});

test.describe('Live full multi-role smoke (requires QA dataset + LIVE_* env vars)', () => {
  test.skip(IS_READONLY, 'Skipped because LIVE_READONLY=1 is set.');

  test('student browses events, registers and cancels when open, then logs out', async ({ page }) => {
    const { user, pass } = requireEnvPair('LIVE_STUDENT_USER', 'LIVE_STUDENT_PASS');
    const telemetry = attachTelemetry(page);

    await login(page, user, pass);
    await page.goto('/events');
    await expect(page.locator('h1')).toContainText(/Khám phá sự kiện/i);
    await page.waitForLoadState('networkidle');

    const eventLinks = page.locator('main a[href^="/events/"]');
    const count = await eventLinks.count();
    expect(count, 'QA dataset must expose at least one event to student').toBeGreaterThan(0);

    // Default /events sorts by startAt ASC (past QA events appear on page 1); filter for upcoming open events first.
    const searchInput = page.getByPlaceholder('Tìm kiếm sự kiện theo tên tiêu đề...');
    if ((await searchInput.count()) > 0) {
      await searchInput.fill('QA-UPCOMING');
      await page.waitForTimeout(450);
      await page.waitForLoadState('networkidle');
    }

    const candidateCount = await eventLinks.count();
    if (candidateCount === 0 && (await searchInput.count()) > 0) {
      await searchInput.fill('');
      await page.waitForTimeout(450);
      await page.waitForLoadState('networkidle');
    }

    const activeCount = await eventLinks.count();
    const hrefs: string[] = [];
    for (let i = 0; i < Math.min(activeCount, 10); i++) {
      const href = await eventLinks.nth(i).getAttribute('href');
      if (href && /^\/events\/[0-9a-f-]{36}$/i.test(href) && !hrefs.includes(href)) {
        hrefs.push(href);
      }
    }
    expect(hrefs.length, 'expected at least one event detail UUID link').toBeGreaterThan(0);

    // Try registering & cancelling on the first eligible open event so dataset stays clean.
    let exercisedRegisterCancel = false;
    for (const href of hrefs) {
      await page.goto(href);
      await page.waitForLoadState('networkidle');

      const registerBtn = page.getByRole('button', { name: /Đăng ký giữ chỗ/i });
      if ((await registerBtn.count()) > 0 && (await registerBtn.first().isEnabled())) {
        await registerBtn.first().click();
        const cancelBtn = page.getByRole('button', { name: /^Hủy đăng ký$/i });
        await expect(cancelBtn).toBeVisible({ timeout: 10_000 });
        if (await cancelBtn.isEnabled()) {
          await cancelBtn.click();
          const dialog = page.getByRole('dialog');
          await expect(dialog).toBeVisible();
          await dialog.getByRole('button', { name: /Xác nhận hủy/i }).click();
          await expect(dialog).toBeHidden({ timeout: 10_000 });
          await expect(page.getByRole('button', { name: /Đăng ký giữ chỗ/i })).toBeVisible({
            timeout: 10_000,
          });
          exercisedRegisterCancel = true;
        }
        break;
      }
    }

    expect(exercisedRegisterCancel, 'expected an open event outside 12h cutoff to register+cancel').toBe(
      true
    );
    await logout(page);
    assertHealthyTelemetry(telemetry, 'student smoke');
  });

  test('pure BCS loads evidence review queue with zero 403 responses', async ({ page }) => {
    const { user, pass } = requireEnvPair('LIVE_BCS_USER', 'LIVE_BCS_PASS');
    const telemetry = attachTelemetry(page);

    await login(page, user, pass);
    await page.goto('/review');
    await expect(page.locator('h1')).toContainText(/Duyệt minh chứng điểm danh/i);
    await page.waitForLoadState('networkidle');

    const reviewEventOptions = await page.locator('#review-event-filter option').count();
    expect(
      reviewEventOptions,
      'BCS event filter dropdown must populate from GET /api/v1/review/evidences/events'
    ).toBeGreaterThan(1);

    expect(
      telemetry.forbiddenResponses,
      'Pure CLASS_REPRESENTATIVE must incur zero 403 network responses on /review'
    ).toEqual([]);
    await logout(page);
    assertHealthyTelemetry(telemetry, 'pure BCS smoke');
  });

  test('owner views events, participants monitor, and restrictions page', async ({ page }) => {
    const { user, pass } = requireEnvPair('LIVE_OWNER_USER', 'LIVE_OWNER_PASS');
    const telemetry = attachTelemetry(page);

    await login(page, user, pass);
    await page.goto('/events');
    await expect(page.locator('h1')).toContainText(/Quản lý sự kiện đơn vị/i);
    await page.waitForLoadState('networkidle');

    const eventLinks = page.locator('main a[href^="/events/"]');
    const count = await eventLinks.count();
    let eventId: string | null = null;
    for (let i = 0; i < count; i++) {
      const href = await eventLinks.nth(i).getAttribute('href');
      const match = href?.match(/^\/events\/([0-9a-f-]{36})$/i);
      if (match) {
        eventId = match[1];
        break;
      }
    }
    expect(eventId, 'Owner must have at least one event in QA dataset').not.toBeNull();

    await page.goto(`/events/${eventId}/participants`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByText(/Đã đăng ký/i).first()).toBeVisible();

    await page.goto('/owner/restrictions');
    await expect(page.locator('h1')).toContainText(/Gỡ chế tài hạn chế đăng ký/i);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#owner-restrictions-search')).toBeVisible();
    await expect(page.getByRole('button', { name: /Nhập mã chế tài thủ công/i })).toHaveAttribute(
      'aria-expanded',
      'false'
    );

    await logout(page);
    assertHealthyTelemetry(telemetry, 'owner smoke');
  });

  test('admin views users, class assignment picker, and audit logs', async ({ page }) => {
    const { user, pass } = requireEnvPair('LIVE_ADMIN_USER', 'LIVE_ADMIN_PASS');
    const telemetry = attachTelemetry(page);

    await login(page, user, pass);

    await page.goto('/admin/users');
    await expect(page.getByRole('heading', { name: 'Tài khoản & quyền' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Danh sách tài khoản' })).toBeVisible();

    await page.goto('/admin/assignments');
    await expect(page.getByRole('heading', { name: /Phân công BCS \/ CVHT theo lớp/i })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const classOptions = await page.locator('#assignment-class option').count();
    expect(classOptions, 'class selector must load options from backend').toBeGreaterThan(1);

    const userPickerInput = page.locator('#assignment-user-search');
    await expect(userPickerInput).toBeVisible();
    await userPickerInput.fill('qa_bcs');
    await expect(page.getByRole('listbox', { name: /Kết quả tìm kiếm người dùng/i })).toBeVisible({
      timeout: 10_000,
    });
    expect(
      await page.getByRole('listbox', { name: /Kết quả tìm kiếm người dùng/i }).getByRole('option').count(),
      'user picker must populate matching users from GET /api/v1/admin/users?q='
    ).toBeGreaterThan(0);

    await page.goto('/admin/audit-logs');
    await expect(page.getByRole('heading', { name: 'Nhật ký kiểm toán' })).toBeVisible();
    await page.waitForLoadState('networkidle');

    await logout(page);
    assertHealthyTelemetry(telemetry, 'admin smoke');
  });
});
