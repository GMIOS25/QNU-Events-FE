import { test, expect, type Page, type Download } from '@playwright/test';
import fs from 'node:fs/promises';

const SAMPLE_MIXED_CSV = [
  'StudentID,StudentName,LastName,FirstName,Genders,BirthDay,DepartmentCode,DepartmentName,SpecializationCode,SpecializationName,IntakeNo,ClassId,ClassStudentName,Email,IDCard,StudyStatusID,StudyStatusName',
  '4651050001,Võ Hoài An,Võ Hoài,An,Nữ,01/03/2005,105,Khoa Công nghệ thông tin,105,Công nghệ thông tin,46,915d2d89-8562-500a-a0ab-7a4d0bc27601,Công nghệ thông tin 46E,anhoaivo101@gmail.com,052305001122,1,Còn học',
  '465105009A,Lê Văn Sai Mã,Lê Văn,Sai Mã,Nam,10/05/2005,105,Khoa Công nghệ thông tin,105,Công nghệ thông tin,46,915d2d89-8562-500a-a0ab-7a4d0bc27601,Công nghệ thông tin 46E,saima@gmail.com,052205001111,1,Còn học',
  '4651050347,,,,Nữ,,105,Khoa Công nghệ thông tin,105,Công nghệ thông tin,46,915d2d89-8562-500a-a0ab-7a4d0bc27601,Công nghệ thông tin 46E,,,1,Còn học',
  '4651050001,Võ Hoài An Bản Sao,Võ Hoài An,Bản Sao,Nữ,01/03/2005,105,Khoa Công nghệ thông tin,105,Công nghệ thông tin,46,915d2d89-8562-500a-a0ab-7a4d0bc27601,Công nghệ thông tin 46E,duplicate@gmail.com,052305001122,1,Còn học',
  '4651050160,Phạm Văn Minh,Phạm Văn,Minh,Nam,12/08/2005,105,Khoa Công nghệ thông tin,105,Công nghệ thông tin,46,,,phamvanminh@gmail.com,052205004455,1,Còn học',
  '4651050099,Nguyễn Thị Lớp Ảo,Nguyễn Thị,Lớp Ảo,Nữ,20/09/2005,105,Khoa Công nghệ thông tin,105,Công nghệ thông tin,46,,Công nghệ thông tin 46Z,lopao@gmail.com,052305005566,1,Còn học',
  '4651050100,Trần Văn Lệch Khoa,Trần Văn,Lệch Khoa,Nam,11/11/2005,201,Khoa Sư phạm,105,Công nghệ thông tin,46,915d2d89-8562-500a-a0ab-7a4d0bc27601,Công nghệ thông tin 46E,lechkhoa@gmail.com,052205006677,1,Còn học',
  '4651160033,Đặng Quốc Email Không,Đặng Quốc,Email Không,Nam,05/04/2005,105,Khoa Công nghệ thông tin,105,Công nghệ thông tin,46,915d2d89-8562-500a-a0ab-7a4d0bc27601,Công nghệ thông tin 46E,0,052205007788,1,Còn học',
  '4651050177,Hoàng Thị Sai Ngày Sinh,Hoàng Thị,Sai Ngày Sinh,Nữ,31/02/2005,105,Khoa Công nghệ thông tin,105,Công nghệ thông tin,46,915d2d89-8562-500a-a0ab-7a4d0bc27601,Công nghệ thông tin 46E,saingay@gmail.com,052305008899,1,Còn học',
  '4651050188,"=CMD|\' /C calc\'!A0",Nguyễn,Formula,Nam,15/07/2005,105,Khoa Công nghệ thông tin,105,Công nghệ thông tin,46,915d2d89-8562-500a-a0ab-7a4d0bc27601,Công nghệ thông tin 46E,formula@gmail.com,052205009900,1,Còn học',
  '4951010001,Lê Tuấn Anh,Lê Tuấn,Anh,Nam,01/05/2008,201,Khoa Sư phạm,101,Sư phạm Toán học,49,b1d2765a-7a6b-521f-897a-cafb22da71d5,Sư phạm Toán học K49B,pinahh121@gmail.com,054208006095,1,Còn học',
  '4851010001,Nguyễn Tuấn Anh,Nguyễn Tuấn,Anh,Nam,09/08/2007,201,Khoa Sư phạm,101,Sư phạm Toán học,48,7818b324-1c31-53da-8f56-faf06d9e0bb4,Sư phạm Toán học K48B,tanh75493@gmail.com,066207007578,1,Còn học',
].join('\n');

const SAMPLE_VALID_CSV = [
  'StudentID,StudentName,ClassStudentName,Email,IDCard,StudyStatusID',
  '4651050001,Võ Hoài An,Công nghệ thông tin 46E,anhoaivo101@gmail.com,052305001122,1',
  '4651050002,Nguyễn Trần Ngọc Anh,Công nghệ thông tin 46E,,052305002233,1',
].join('\n');

interface MockUser {
  id: string;
  loginId: string;
  fullName: string;
  roles: string[];
  classId: string | null;
}

const SYSTEM_ADMIN_USER: MockUser = {
  id: 'admin-uuid-01',
  loginId: 'sysadmin',
  fullName: 'Quản trị Hệ thống',
  roles: ['SYSTEM_ADMIN'],
  classId: null,
};

async function seedAuthSession(page: Page, user: MockUser, token = 'mock_admin_token') {
  await page.route('**/api/v1/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(user),
    });
  });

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

  await page.addInitScript(
    ({ authToken, authUser }) => {
      sessionStorage.setItem('qnu_events_access_token', authToken);
      sessionStorage.setItem('qnu_events_user_info', JSON.stringify(authUser));
    },
    { authToken: token, authUser: user }
  );
}

function buildMixedImportReport(dryRun: boolean) {
  return {
    entityType: 'STUDENT',
    fileName: 'student-invalid-sample.csv',
    dryRun,
    importMode: 'UPSERT',
    processedAt: '2026-12-06T08:30:00Z',
    durationMs: 145,
    summary: {
      totalRows: 12,
      validRows: 3,
      createdCount: 3,
      updatedCount: 0,
      unchangedCount: 0,
      errorCount: 9,
      warningCount: 1,
    },
    errors: [
      {
        rowNumber: 3,
        identifier: '465105009A',
        field: 'StudentID',
        errorCode: 'ROW_INVALID_STUDENT_ID_FORMAT',
        rejectedValue: '465105009A',
        message: 'Mã sinh viên phải gồm đúng 10 chữ số (0-9).',
      },
      {
        rowNumber: 4,
        identifier: '4651050347',
        field: 'StudentName',
        errorCode: 'ROW_MISSING_REQUIRED_FIELD',
        rejectedValue: '',
        message: "Trường bắt buộc 'StudentName' (Họ và tên) không được để trống.",
      },
      {
        rowNumber: 5,
        identifier: '052205002025',
        field: 'IDCard',
        errorCode: 'ROW_DUPLICATE_STUDENT_ID_IN_FILE',
        rejectedValue: '052205002025',
        message: "Trùng mã sinh viên '4651050001' với dòng 2 trong cùng tệp.",
      },
      {
        rowNumber: 6,
        identifier: '4651050160',
        field: 'ClassStudentName',
        errorCode: 'ROW_MISSING_CLASS_REFERENCE',
        rejectedValue: '',
        message: 'Thiếu thông tin lớp sinh hoạt (cần cung cấp ClassId hoặc ClassStudentName).',
      },
      {
        rowNumber: 7,
        identifier: '4651050099',
        field: 'ClassStudentName',
        errorCode: 'ROW_CLASS_NOT_FOUND',
        rejectedValue: 'Công nghệ thông tin 46Z',
        message: "Không tìm thấy lớp 'Công nghệ thông tin 46Z' trong danh mục hệ thống.",
      },
      {
        rowNumber: 8,
        identifier: '4651050100',
        field: 'DepartmentCode',
        errorCode: 'ROW_DEPARTMENT_CLASS_MISMATCH',
        rejectedValue: '201',
        message: "Khoa '201' không khớp với khoa của lớp 'Công nghệ thông tin 46E'.",
      },
      {
        rowNumber: 9,
        identifier: '4651160033',
        field: 'Email',
        errorCode: 'ROW_INVALID_EMAIL',
        rejectedValue: '0',
        message: "Địa chỉ email '0' không đúng định dạng chuẩn.",
      },
      {
        rowNumber: 10,
        identifier: '4651050177',
        field: 'BirthDay',
        errorCode: 'ROW_INVALID_BIRTH_DATE',
        rejectedValue: '31/02/2005',
        message: "Ngày sinh '31/02/2005' không hợp lệ.",
      },
      {
        rowNumber: 11,
        identifier: '4651050188',
        field: 'StudentName',
        errorCode: 'ROW_FORMULA_INJECTION_DETECTED',
        rejectedValue: "=CMD|' /C calc'!A0",
        message: "Giá trị trường 'StudentName' chứa ký tự công thức bảng tính không an toàn.",
      },
    ],
    warnings: [
      {
        rowNumber: 12,
        identifier: '4951010001',
        field: 'IntakeProgramId',
        warningCode: 'WARN_MISSING_INTAKE_PROGRAM',
        value: '',
        message: "Chưa có chương trình đào tạo theo ngành/khóa tương ứng; sinh viên vẫn được nhập theo lớp 'Sư phạm Toán học K49B'.",
      },
    ],
  };
}

async function readDownloadedBytes(download: Download): Promise<Buffer> {
  const filePath = await download.path();
  if (!filePath) {
    throw new Error('Playwright download path was null');
  }
  return fs.readFile(filePath);
}

test.describe('UC025 / QE-62 Student Import Flow', () => {
  test('Scenario 1 (RBAC): enforces SYSTEM_ADMIN route guard and sidebar navigation', async ({ page }) => {
    // 1. STUDENT visiting /admin/imports redirects to /unauthorized
    await seedAuthSession(
      page,
      {
        id: 'student-uuid-01',
        loginId: '4651050001',
        fullName: 'Võ Hoài An',
        roles: ['STUDENT'],
        classId: 'cls-cntt-46e',
      },
      'mock_student_token'
    );
    await page.goto('/admin/imports');
    await expect(page).toHaveURL(/.*unauthorized$/);
    await expect(page.getByRole('link', { name: 'Nhập dữ liệu' })).toHaveCount(0);

    // 2. EVENT_OWNER visiting /admin/imports redirects to /unauthorized
    await seedAuthSession(
      page,
      {
        id: 'owner-uuid-01',
        loginId: 'btc01',
        fullName: 'Trần Ban Tổ Chức',
        roles: ['EVENT_OWNER'],
        classId: null,
      },
      'mock_owner_token'
    );
    await page.goto('/admin/imports');
    await expect(page).toHaveURL(/.*unauthorized$/);
    await expect(page.getByRole('link', { name: 'Nhập dữ liệu' })).toHaveCount(0);

    // 3. SYSTEM_ADMIN sees "Nhập dữ liệu" in sidebar and navigates to /admin/imports
    await seedAuthSession(page, SYSTEM_ADMIN_USER, 'mock_admin_token');
    await page.goto('/events');

    const importNavLink = page.getByRole('link', { name: 'Nhập dữ liệu' });
    await expect(importNavLink).toBeVisible();
    await importNavLink.click();

    await expect(page).toHaveURL(/\/admin\/imports$/);
    await expect(page.getByRole('heading', { name: 'Nhập dữ liệu hệ thống' })).toBeVisible();
    await expect(page.locator('#importer-tab-catalogs')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#importer-tab-students')).toHaveAttribute('aria-selected', 'false');
    await expect(page.getByRole('heading', { name: 'Bước 1: Khoa / Đơn vị' })).toBeVisible();

    await page.locator('#importer-tab-students').click();
    await expect(page).toHaveURL(/\/admin\/imports\?tab=students$/);
    await expect(page.locator('#importer-tab-students')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: 'Nhập hồ sơ Sinh viên QNU' })).toBeVisible();
  });

  test('Scenario 2 (Templates): downloads CSV and XLSX templates with Bearer auth', async ({ page }) => {
    await seedAuthSession(page, SYSTEM_ADMIN_USER, 'mock_admin_token');

    const templateRequests: Array<{ format: string | null; auth: string | null }> = [];
    await page.route('**/api/v1/admin/imports/students/template*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const format = url.searchParams.get('format');
      templateRequests.push({
        format,
        auth: request.headers()['authorization'] ?? null,
      });

      if (format === 'xlsx') {
        await route.fulfill({
          status: 200,
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          body: Buffer.from('PK\x03\x04mock-xlsx-template'),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'text/csv;charset=UTF-8',
        body: '\uFEFFStudentID,StudentName,ClassStudentName,Email,IDCard,StudyStatusID\r\n',
      });
    });

    await page.goto('/admin/imports?tab=students');

    const csvDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Tải mẫu CSV' }).click();
    const csvDownload = await csvDownloadPromise;
    expect(csvDownload.suggestedFilename()).toBe('qnu-students-template.csv');
    await expect(page.getByText('Đã tải tệp mẫu CSV nhập hồ sơ sinh viên.')).toBeVisible();

    const xlsxDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Tải mẫu Excel (.xlsx)' }).click();
    const xlsxDownload = await xlsxDownloadPromise;
    expect(xlsxDownload.suggestedFilename()).toBe('qnu-students-template.xlsx');
    await expect(page.getByText('Đã tải tệp mẫu Excel (.xlsx) nhập hồ sơ sinh viên.')).toBeVisible();

    expect(templateRequests).toEqual([
      { format: 'csv', auth: 'Bearer mock_admin_token' },
      { format: 'xlsx', auth: 'Bearer mock_admin_token' },
    ]);
  });

  test('Scenario 3 (Preview -> Filter/Search/Export -> Confirm -> Commit): handles mixed report and formula-safe export', async ({ page }) => {
    await seedAuthSession(page, SYSTEM_ADMIN_USER, 'mock_admin_token');

    const importCalls: Array<{
      importMode: string | null;
      dryRun: string | null;
      allowClassTransfer: string | null;
      contentType: string;
    }> = [];

    await page.route('**/api/v1/admin/imports/students*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.endsWith('/template')) {
        await route.fallback();
        return;
      }
      const dryRunParam = url.searchParams.get('dryRun');
      importCalls.push({
        importMode: url.searchParams.get('importMode'),
        dryRun: dryRunParam,
        allowClassTransfer: url.searchParams.get('allowClassTransfer'),
        contentType: request.headers()['content-type'] ?? '',
      });

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(buildMixedImportReport(dryRunParam === 'true')),
      });
    });

    await page.goto('/admin/imports?tab=students');

    // Select mixed sample CSV
    await page.getByTestId('student-file-input').setInputFiles({
      name: 'student-invalid-sample.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(SAMPLE_MIXED_CSV, 'utf-8'),
    });
    await expect(page.getByTestId('selected-file-card')).toContainText('student-invalid-sample.csv');

    // Run Dry Run preview
    await page.getByRole('button', { name: /Kiểm tra & Xem trước/ }).click();
    await expect(page.getByTestId('import-report-panel')).toBeVisible();
    await expect(page.getByTestId('import-mode-banner')).toContainText('Xem trước');
    await expect(page.getByTestId('metric-total-rows')).toContainText('12');
    await expect(page.getByTestId('metric-total-rows')).toContainText('Hợp lệ: 3');
    await expect(page.getByTestId('metric-created')).toContainText('3');
    await expect(page.getByTestId('metric-issues')).toContainText('9 / 1');

    // Verify leading zero preserved in report table
    const table = page.getByRole('table');
    await expect(table).toContainText('052205002025');

    // Filter Error
    await page.getByRole('button', { name: 'Lỗi (9)' }).click();
    await expect(page.getByRole('button', { name: 'Lỗi (9)' })).toHaveAttribute('aria-pressed', 'true');
    await expect(table).toContainText('ROW_INVALID_STUDENT_ID_FORMAT');
    await expect(table).not.toContainText('WARN_MISSING_INTAKE_PROGRAM');

    // Filter Warning
    await page.getByRole('button', { name: 'Cảnh báo (1)' }).click();
    await expect(page.getByRole('button', { name: 'Cảnh báo (1)' })).toHaveAttribute('aria-pressed', 'true');
    await expect(table).toContainText('WARN_MISSING_INTAKE_PROGRAM');
    await expect(table).not.toContainText('ROW_INVALID_STUDENT_ID_FORMAT');

    // Switch to All & Search by MSSV
    await page.getByRole('button', { name: 'Tất cả (10)' }).click();
    await page.getByRole('searchbox', { name: 'Tìm kiếm lỗi và cảnh báo' }).fill('4651050188');
    await expect(table).toContainText('ROW_FORMULA_INJECTION_DETECTED');
    await expect(table).not.toContainText('ROW_INVALID_STUDENT_ID_FORMAT');

    // Export CSV errors (must export ALL 10 issues despite active search filter)
    const exportDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Xuất CSV lỗi' }).click();
    const exportDownload = await exportDownloadPromise;
    expect(exportDownload.suggestedFilename()).toBe('student-invalid-sample-import-issues.csv');

    const exportedBytes = await readDownloadedBytes(exportDownload);
    // UTF-8 BOM EF BB BF
    expect(exportedBytes[0]).toBe(0xef);
    expect(exportedBytes[1]).toBe(0xbb);
    expect(exportedBytes[2]).toBe(0xbf);

    const exportedCsv = exportedBytes.toString('utf-8');
    expect(exportedCsv.startsWith('\uFEFF')).toBe(true);
    expect(exportedCsv).toContain('\r\n');
    expect(exportedCsv).toContain(',052205002025,');
    expect(exportedCsv).toContain("'=CMD|' /C calc'!A0");
    expect(exportedCsv).toContain('WARN_MISSING_INTAKE_PROGRAM');
    expect(exportedCsv).toContain('ROW_INVALID_STUDENT_ID_FORMAT');

    // Click Commit -> ConfirmDialog -> Confirm
    const commitBtn = page.getByRole('button', { name: 'Xác nhận nhập dữ liệu' });
    await commitBtn.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('student-invalid-sample.csv');
    await expect(dialog).toContainText('9 dòng lỗi sẽ bị bỏ qua');

    await dialog.getByRole('button', { name: 'Tiếp tục nhập' }).click();

    // Post-commit state
    await expect(page.getByTestId('import-mode-banner')).toContainText('Đã lưu một phần');
    await expect(page.getByTestId('import-mode-banner')).toContainText('Partial Import');
    const securityNotice = page.getByTestId('post-commit-security-notice');
    await expect(securityNotice).toBeVisible();
    await expect(securityNotice).toContainText('personal_email');
    await expect(securityNotice).toContainText('st.qnu.edu.vn');
    await expect(securityNotice).toContainText('No Silent Overwrite');
    await expect(securityNotice).toContainText('R7');
    await expect(commitBtn).toBeDisabled();

    expect(importCalls).toHaveLength(2);
    expect(importCalls[0]).toMatchObject({
      importMode: 'UPSERT',
      dryRun: 'true',
      allowClassTransfer: 'false',
    });
    expect(importCalls[0].contentType).toContain('multipart/form-data');
    expect(importCalls[1]).toMatchObject({
      importMode: 'UPSERT',
      dryRun: 'false',
      allowClassTransfer: 'false',
    });
  });

  test('Scenario 4 (allowClassTransfer & 4xx Error): guards class transfer override and displays FILE_MISSING_REQUIRED_COLUMNS', async ({ page }) => {
    await seedAuthSession(page, SYSTEM_ADMIN_USER, 'mock_admin_token');

    const requests: Array<{ dryRun: string | null; allowClassTransfer: string | null }> = [];
    let forceMissingColumnsError = false;

    await page.route('**/api/v1/admin/imports/students*', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/template')) {
        await route.fallback();
        return;
      }

      if (forceMissingColumnsError) {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 'FILE_MISSING_REQUIRED_COLUMNS',
            message: 'Tệp thiếu cột bắt buộc.',
            details: {
              missingColumns: ['StudentID', 'StudentName'],
            },
          }),
        });
        return;
      }

      const dryRun = url.searchParams.get('dryRun');
      const allowClassTransfer = url.searchParams.get('allowClassTransfer');
      requests.push({ dryRun, allowClassTransfer });

      if (dryRun === 'true' && allowClassTransfer === 'false') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            entityType: 'STUDENT',
            fileName: 'transfer-students.csv',
            dryRun: true,
            importMode: 'UPSERT',
            processedAt: '2026-12-06T08:40:00Z',
            durationMs: 60,
            summary: {
              totalRows: 2,
              validRows: 1,
              createdCount: 1,
              updatedCount: 0,
              unchangedCount: 0,
              errorCount: 1,
              warningCount: 0,
            },
            errors: [
              {
                rowNumber: 3,
                identifier: '4651050002',
                field: 'ClassStudentName',
                errorCode: 'ROW_CLASS_CHANGE_REQUIRES_CONFIRMATION',
                rejectedValue: 'Công nghệ thông tin 46A',
                message: 'Sinh viên đã tồn tại ở lớp khác (allowClassTransfer=false).',
              },
            ],
            warnings: [],
          }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          entityType: 'STUDENT',
          fileName: 'transfer-students.csv',
          dryRun: dryRun === 'true',
          importMode: 'UPSERT',
          processedAt: '2026-12-06T08:41:00Z',
          durationMs: 75,
          summary: {
            totalRows: 2,
            validRows: 2,
            createdCount: 1,
            updatedCount: 1,
            unchangedCount: 0,
            errorCount: 0,
            warningCount: 0,
          },
          errors: [],
          warnings: [],
        }),
      });
    });

    await page.goto('/admin/imports?tab=students');

    await page.getByTestId('student-file-input').setInputFiles({
      name: 'transfer-students.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(SAMPLE_VALID_CSV, 'utf-8'),
    });

    // Step 1: Dry Run with allowClassTransfer=false -> blocked guidance banner
    await page.getByRole('button', { name: /Kiểm tra & Xem trước/ }).click();
    await expect(page.getByTestId('class-transfer-guidance-banner')).toBeVisible();
    await expect(page.getByTestId('class-transfer-guidance-banner')).toContainText(
      'ROW_CLASS_CHANGE_REQUIRES_CONFIRMATION'
    );

    // Step 2: Toggle allowClassTransfer -> stale preview disables Commit
    const commitBtn = page.getByRole('button', { name: 'Xác nhận nhập dữ liệu' });
    await expect(commitBtn).toBeEnabled();

    const transferCheckbox = page.getByRole('checkbox', {
      name: /Cho phép chuyển lớp sinh viên đã tồn tại/,
    });
    await transferCheckbox.check();
    await expect(transferCheckbox).toBeChecked();
    await expect(page.getByTestId('stale-preview-notice')).toBeVisible();
    await expect(commitBtn).toBeDisabled();

    // Step 3: Re-run Dry Run with allowClassTransfer=true -> danger ConfirmDialog -> Commit
    await page.getByRole('button', { name: /Kiểm tra & Xem trước/ }).click();
    await expect(page.getByTestId('stale-preview-notice')).toBeHidden();
    await expect(commitBtn).toBeEnabled();

    await commitBtn.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('STUDENT_CLASS_TRANSFER');
    const confirmActionBtn = dialog.getByRole('button', { name: 'Tiếp tục nhập' });
    await expect(confirmActionBtn).toHaveClass(/bg-red-600/);

    await confirmActionBtn.click();
    await expect(page.getByTestId('import-mode-banner')).toContainText('Đã lưu DB');
    await expect(page.getByTestId('post-commit-security-notice')).toBeVisible();

    expect(requests).toEqual([
      { dryRun: 'true', allowClassTransfer: 'false' },
      { dryRun: 'true', allowClassTransfer: 'true' },
      { dryRun: 'false', allowClassTransfer: 'true' },
    ]);

    // Step 4: Upload malformed-header CSV -> 400 FILE_MISSING_REQUIRED_COLUMNS shows details.missingColumns
    forceMissingColumnsError = true;
    await page.getByTestId('student-file-input').setInputFiles({
      name: 'missing-columns.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('WrongCol\n123\n', 'utf-8'),
    });
    await page.getByRole('button', { name: /Kiểm tra & Xem trước/ }).click();

    const errorAlert = page.getByRole('alert');
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toContainText('Tệp thiếu cột bắt buộc: StudentID, StudentName.');
    await expect(errorAlert).toContainText('Mã lỗi: FILE_MISSING_REQUIRED_COLUMNS');
  });

  test('Scenario 5 (Responsive 320px): renders cleanly without page overflow or hidden controls', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.setViewportSize({ width: 320, height: 640 });
    await seedAuthSession(page, SYSTEM_ADMIN_USER, 'mock_admin_token');

    await page.route('**/api/v1/admin/imports/students*', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/template')) {
        await route.fallback();
        return;
      }
      const report = buildMixedImportReport(true);
      report.errors.push({
        rowNumber: 13,
        identifier: '4651050002',
        field: 'ClassStudentName',
        errorCode: 'ROW_CLASS_CHANGE_REQUIRES_CONFIRMATION',
        rejectedValue: 'CNTT 46A',
        message: 'Cần xác nhận chuyển lớp.',
      });
      report.summary.errorCount += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(report),
      });
    });

    await page.goto('/admin/imports?tab=students');

    await expect(page.getByRole('heading', { name: 'Nhập dữ liệu hệ thống' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tải mẫu CSV' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tải mẫu Excel (.xlsx)' })).toBeVisible();
    await expect(page.getByTestId('student-file-input')).toBeVisible();
    await expect(page.getByLabel(/Chế độ xử lý bản ghi trùng/)).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /Cho phép chuyển lớp/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Kiểm tra & Xem trước/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Xác nhận nhập dữ liệu' })).toBeVisible();

    const initialOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(initialOverflow.scrollWidth).toBeLessThanOrEqual(initialOverflow.clientWidth);

    // Also verify after rendering a mixed ImportReportPanel + class-transfer guidance banner at 320px
    await page.getByTestId('student-file-input').setInputFiles({
      name: 'student-invalid-sample.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(SAMPLE_MIXED_CSV, 'utf-8'),
    });
    await page.getByRole('button', { name: /Kiểm tra & Xem trước/ }).click();
    await expect(page.getByTestId('import-report-panel')).toBeVisible();
    await expect(page.getByTestId('class-transfer-guidance-banner')).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();

    const reportOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(reportOverflow.scrollWidth).toBeLessThanOrEqual(reportOverflow.clientWidth);
    expect(pageErrors).toHaveLength(0);
  });
});
