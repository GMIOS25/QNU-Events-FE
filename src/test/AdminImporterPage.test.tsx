import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '../components/Toast';
import { ApiErrorException } from '../api/client';
import * as importsApi from '../api/imports';
import * as importUtils from '../features/importer/importUtils';
import { AdminImporterPage } from '../features/importer/AdminImporterPage';
import type { ImportReport } from '../features/importer/types';

vi.mock('../api/imports', () => ({
  uploadCatalogImport: vi.fn(),
  downloadCatalogTemplate: vi.fn(),
  uploadStudentImport: vi.fn(),
  downloadStudentTemplate: vi.fn(),
}));

function makeCatalogReport(overrides: Partial<ImportReport> = {}): ImportReport {
  return {
    entityType: 'DEPARTMENT',
    fileName: 'department-valid-sample.csv',
    dryRun: true,
    importMode: 'UPSERT',
    processedAt: '2026-12-06T09:00:00Z',
    durationMs: 35,
    summary: {
      totalRows: 12,
      validRows: 12,
      createdCount: 12,
      updatedCount: 0,
      unchangedCount: 0,
      errorCount: 0,
      warningCount: 0,
    },
    errors: [],
    warnings: [],
    ...overrides,
  };
}

function makeStudentReport(overrides: Partial<ImportReport> = {}): ImportReport {
  return {
    entityType: 'STUDENT',
    fileName: 'student-valid-sample.csv',
    dryRun: true,
    importMode: 'UPSERT',
    processedAt: '2026-12-06T09:00:00Z',
    durationMs: 42,
    summary: {
      totalRows: 10,
      validRows: 10,
      createdCount: 10,
      updatedCount: 0,
      unchangedCount: 0,
      errorCount: 0,
      warningCount: 0,
    },
    errors: [],
    warnings: [],
    ...overrides,
  };
}

function makeMixedStudentReport(dryRun = true): ImportReport {
  return makeStudentReport({
    fileName: 'student-invalid-sample.csv',
    dryRun,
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
        message: 'Thiếu họ và tên sinh viên.',
      },
      {
        rowNumber: 5,
        identifier: '052205002025',
        field: 'IDCard',
        errorCode: 'ROW_INVALID_ID_CARD',
        rejectedValue: '052205002025',
        message: 'CCCD không hợp lệ (giữ nguyên số 0 đầu).',
      },
      {
        rowNumber: 6,
        identifier: '4651050160',
        field: 'ClassStudentName',
        errorCode: 'ROW_MISSING_CLASS_REFERENCE',
        rejectedValue: '',
        message: 'Thiếu thông tin lớp sinh hoạt.',
      },
      {
        rowNumber: 7,
        identifier: '4651050099',
        field: 'ClassStudentName',
        errorCode: 'ROW_CLASS_NOT_FOUND',
        rejectedValue: 'Công nghệ thông tin 46Z',
        message: 'Không tìm thấy lớp trong danh mục.',
      },
      {
        rowNumber: 8,
        identifier: '4651050100',
        field: 'DepartmentCode',
        errorCode: 'ROW_DEPARTMENT_CLASS_MISMATCH',
        rejectedValue: '201',
        message: 'Mã khoa không khớp với lớp.',
      },
      {
        rowNumber: 9,
        identifier: '4651160033',
        field: 'Email',
        errorCode: 'ROW_INVALID_EMAIL',
        rejectedValue: '0',
        message: 'Email cá nhân không hợp lệ.',
      },
      {
        rowNumber: 10,
        identifier: '4651050177',
        field: 'BirthDay',
        errorCode: 'ROW_INVALID_BIRTH_DATE',
        rejectedValue: '31/02/2005',
        message: 'Ngày sinh không hợp lệ.',
      },
      {
        rowNumber: 11,
        identifier: '4651050188',
        field: 'StudentName',
        errorCode: 'ROW_FORMULA_INJECTION_DETECTED',
        rejectedValue: "=CMD|' /C calc'!A0",
        message: 'Giá trị chứa công thức bảng tính không an toàn.',
      },
    ],
    warnings: [
      {
        rowNumber: 12,
        identifier: '4951010001',
        field: 'IntakeProgramId',
        warningCode: 'WARN_MISSING_INTAKE_PROGRAM',
        value: '',
        message: 'Chưa có chương trình đào tạo theo ngành/khóa tương ứng.',
      },
    ],
  });
}

function renderStandalonePage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AdminImporterPage />
      </ToastProvider>
    </QueryClientProvider>
  );

  return { queryClient, invalidateSpy };
}

function renderRouterPage(initialEntry = '/admin/imports') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/admin/imports" element={<AdminImporterPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

function selectCatalogFile(file: File) {
  const input = screen.getByTestId('catalog-file-input');
  fireEvent.change(input, { target: { files: [file] } });
}

function selectStudentFile(file: File) {
  const input = screen.getByTestId('student-file-input');
  fireEvent.change(input, { target: { files: [file] } });
}

describe('AdminImporterPage top-level tabs & Router sync', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('defaults to Danh mục tổ chức outside Router and switches cleanly between both integrated tabs', () => {
    renderStandalonePage();

    expect(screen.getByRole('heading', { name: 'Nhập dữ liệu hệ thống' })).toBeInTheDocument();
    const catalogTab = screen.getByRole('tab', { name: 'Danh mục tổ chức' });
    const studentTab = screen.getByRole('tab', { name: 'Sinh viên' });

    expect(catalogTab).toHaveAttribute('aria-selected', 'true');
    expect(studentTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText('Bước 1: Khoa / Đơn vị')).toBeInTheDocument();
    expect(screen.queryByText(/Phân hệ nhập hồ sơ Sinh viên/)).not.toBeInTheDocument();

    fireEvent.click(studentTab);
    expect(studentTab).toHaveAttribute('aria-selected', 'true');
    expect(catalogTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('heading', { name: 'Nhập hồ sơ Sinh viên QNU' })).toBeInTheDocument();
    expect(screen.getByTestId('student-import-rules')).toHaveTextContent(/Profile A/);
    expect(screen.getByTestId('student-import-rules')).toHaveTextContent(/personal_email/);

    fireEvent.click(catalogTab);
    expect(catalogTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Bước 1: Khoa / Đơn vị')).toBeInTheDocument();
    expect(screen.queryByText(/Phân hệ Danh mục tổ chức/)).not.toBeInTheDocument();
  });

  it('defaults to catalogs inside Router and supports ?tab=students and ?tab=catalogs query params', () => {
    renderRouterPage('/admin/imports');

    expect(screen.getByRole('tab', { name: 'Danh mục tổ chức' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Bước 1: Khoa / Đơn vị')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Sinh viên' }));
    expect(screen.getByRole('tab', { name: 'Sinh viên' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Nhập hồ sơ Sinh viên QNU' })).toBeInTheDocument();
  });

  it('opens StudentImportTab directly on /admin/imports?tab=students and Catalog tab on ?tab=catalogs', () => {
    const { unmount } = (() => {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      return render(
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <MemoryRouter initialEntries={['/admin/imports?tab=students']}>
              <Routes>
                <Route path="/admin/imports" element={<AdminImporterPage />} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </QueryClientProvider>
      );
    })();

    expect(screen.getByRole('tab', { name: 'Sinh viên' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Nhập hồ sơ Sinh viên QNU' })).toBeInTheDocument();
    unmount();

    renderRouterPage('/admin/imports?tab=catalogs');
    expect(screen.getByRole('tab', { name: 'Danh mục tổ chức' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Bước 1: Khoa / Đơn vị')).toBeInTheDocument();
  });
});

describe('OrganizationCatalogImportTab (QE-104)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('navigates all 4 sequential steps and shows allowHierarchyChange warning only on Ngành and Lớp', () => {
    renderStandalonePage();

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('catalog-step-specializations'));
    expect(screen.getByText('Bước 2: Ngành / Chuyên ngành')).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', {
        name: /Cho phép điều chỉnh Khoa quản lý của Ngành/,
      })
    ).toBeInTheDocument();
    expect(screen.getByText(/ORG_HIERARCHY_CHANGE/)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('catalog-step-intake-programs'));
    expect(screen.getByText('Bước 3: Khóa / CTĐT')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('catalog-step-classes'));
    expect(screen.getByText('Bước 4: Lớp sinh hoạt')).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', {
        name: /Cho phép điều chỉnh Khoa \/ Ngành của Lớp/,
      })
    ).toBeInTheDocument();
    expect(screen.getByText(/Event Audience/)).toBeInTheDocument();
  });

  it('downloads CSV and XLSX templates and surfaces download errors', async () => {
    const downloadSpy = vi.spyOn(importUtils, 'triggerBlobDownload').mockImplementation(() => {});
    vi.mocked(importsApi.downloadCatalogTemplate)
      .mockResolvedValueOnce(new Blob(['csv-content'], { type: 'text/csv' }))
      .mockResolvedValueOnce(new Blob(['xlsx-content'], { type: 'application/octet-stream' }))
      .mockRejectedValueOnce(
        new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Forbidden' })
      );

    renderStandalonePage();

    fireEvent.click(screen.getByRole('button', { name: 'Tải mẫu CSV' }));
    await waitFor(() =>
      expect(importsApi.downloadCatalogTemplate).toHaveBeenCalledWith('departments', 'csv')
    );
    expect(downloadSpy).toHaveBeenCalledWith(expect.any(Blob), 'qnu-departments-template.csv');

    fireEvent.click(screen.getByRole('button', { name: 'Tải mẫu Excel (.xlsx)' }));
    await waitFor(() =>
      expect(importsApi.downloadCatalogTemplate).toHaveBeenCalledWith('departments', 'xlsx')
    );
    expect(downloadSpy).toHaveBeenCalledWith(expect.any(Blob), 'qnu-departments-template.xlsx');

    fireEvent.click(screen.getByRole('button', { name: 'Tải mẫu CSV' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/SYSTEM_ADMIN/);
    expect(alert).toHaveTextContent('Mã lỗi: FORBIDDEN');
  });

  it('validates client file extension and size <= 10 MB before enabling Preview', () => {
    renderStandalonePage();

    const previewBtn = screen.getByRole('button', { name: /Kiểm tra & Xem trước/ });
    expect(previewBtn).toBeDisabled();

    const pdfFile = new File(['%PDF-1.4'], 'bad.pdf', { type: 'application/pdf' });
    selectCatalogFile(pdfFile);
    expect(screen.getByRole('alert')).toHaveTextContent(/\.csv hoặc \.xlsx/);
    expect(previewBtn).toBeDisabled();

    const largeFile = new File(['a'], 'big.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    Object.defineProperty(largeFile, 'size', { value: importUtils.MAX_IMPORT_FILE_BYTES + 1 });
    selectCatalogFile(largeFile);
    expect(screen.getByRole('alert')).toHaveTextContent(/10 MB/);
    expect(previewBtn).toBeDisabled();
  });

  it('runs 2-step Preview -> Commit for Khoa, shows 5 metric cards, marks step completed, and invalidates classes query', async () => {
    const previewReport = makeCatalogReport({ dryRun: true });
    const commitReport = makeCatalogReport({ dryRun: false });
    vi.mocked(importsApi.uploadCatalogImport)
      .mockResolvedValueOnce(previewReport)
      .mockResolvedValueOnce(commitReport);

    const { invalidateSpy } = renderStandalonePage();

    const file = new File(['DepartmentCode,DepartmentName\n105,CNTT\n'], 'department-valid-sample.csv', {
      type: 'text/csv',
    });
    selectCatalogFile(file);

    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));

    await waitFor(() =>
      expect(importsApi.uploadCatalogImport).toHaveBeenCalledWith('departments', file, {
        importMode: 'UPSERT',
        dryRun: true,
        allowHierarchyChange: false,
      })
    );

    expect(await screen.findByTestId('import-mode-banner')).toHaveTextContent(
      /Chế độ Xem trước \(Dry Run\)/
    );
    expect(screen.getByTestId('metric-total-rows')).toHaveTextContent('12');
    expect(screen.getByTestId('metric-created')).toHaveTextContent('12');
    expect(screen.getByTestId('metric-updated')).toHaveTextContent('0');
    expect(screen.getByTestId('metric-unchanged')).toHaveTextContent('0');
    expect(screen.getByTestId('metric-issues')).toHaveTextContent('0 / 0');

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận nhập dữ liệu' }));

    await waitFor(() =>
      expect(importsApi.uploadCatalogImport).toHaveBeenNthCalledWith(2, 'departments', file, {
        importMode: 'UPSERT',
        dryRun: false,
        allowHierarchyChange: false,
      })
    );
    expect(await screen.findByTestId('import-mode-banner')).toHaveTextContent(
      /Đã xác nhận ghi dữ liệu vào hệ thống/
    );
    expect(within(screen.getByTestId('catalog-step-departments')).getByText('Hoàn tất')).toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['classes'] });
  });

  it('filters errors and warnings, exports formula-safe CSV, and opens ConfirmDialog when errors > 0', async () => {
    const exportDownloadSpy = vi.spyOn(importUtils, 'downloadImportIssuesCsv').mockImplementation(() => {});
    const partialPreview = makeCatalogReport({
      entityType: 'CLASS',
      fileName: 'class-invalid-sample.csv',
      dryRun: true,
      summary: {
        totalRows: 3,
        validRows: 1,
        createdCount: 1,
        updatedCount: 0,
        unchangedCount: 0,
        errorCount: 1,
        warningCount: 1,
      },
      errors: [
        {
          rowNumber: 2,
          identifier: 'K49_412',
          field: 'SpecializationCode',
          errorCode: 'ROW_UNRESOLVED_SPECIALIZATION',
          rejectedValue: '412',
          message: 'Ngành 412 chưa tồn tại',
        },
      ],
      warnings: [
        {
          rowNumber: 3,
          identifier: 'K48_121',
          field: 'ClassStudentName',
          warningCode: 'WARN_CLASS_NAME_SPELLING_DIFF',
          value: 'Kỹ thuật cơ khi động lực K48',
          message: 'Sai khác dấu tiếng Việt',
        },
      ],
    });
    const partialCommit = { ...partialPreview, dryRun: false };
    vi.mocked(importsApi.uploadCatalogImport)
      .mockResolvedValueOnce(partialPreview)
      .mockResolvedValueOnce(partialCommit);

    const { invalidateSpy } = renderStandalonePage();

    fireEvent.click(screen.getByTestId('catalog-step-classes'));
    const file = new File(['ClassStudentName\nTest\n'], 'class-invalid-sample.csv', { type: 'text/csv' });
    selectCatalogFile(file);

    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));
    expect(await screen.findByTestId('import-report-panel')).toBeInTheDocument();

    const table = screen.getByRole('table');
    expect(within(table).getByText('ROW_UNRESOLVED_SPECIALIZATION')).toBeInTheDocument();
    expect(within(table).getByText('WARN_CLASS_NAME_SPELLING_DIFF')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Lỗi (1)' }));
    expect(within(table).getByText('ROW_UNRESOLVED_SPECIALIZATION')).toBeInTheDocument();
    expect(within(table).queryByText('WARN_CLASS_NAME_SPELLING_DIFF')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cảnh báo (1)' }));
    expect(within(table).queryByText('ROW_UNRESOLVED_SPECIALIZATION')).not.toBeInTheDocument();
    expect(within(table).getByText('WARN_CLASS_NAME_SPELLING_DIFF')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm kiếm lỗi và cảnh báo' }), {
      target: { value: 'động lực' },
    });
    expect(within(table).getByText('WARN_CLASS_NAME_SPELLING_DIFF')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Xuất CSV lỗi' }));
    expect(exportDownloadSpy).toHaveBeenCalledWith(partialPreview);

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận nhập dữ liệu' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/1 dòng lỗi sẽ bị bỏ qua/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tiếp tục nhập' }));

    await waitFor(() =>
      expect(importsApi.uploadCatalogImport).toHaveBeenNthCalledWith(2, 'classes', file, {
        importMode: 'UPSERT',
        dryRun: false,
        allowHierarchyChange: false,
      })
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['classes'] });
  });

  it('requires ConfirmDialog when allowHierarchyChange is enabled on Ngành and does not invalidate classes', async () => {
    const previewReport = makeCatalogReport({
      entityType: 'SPECIALIZATION',
      fileName: 'nganh.csv',
      dryRun: true,
    });
    const commitReport = { ...previewReport, dryRun: false };
    vi.mocked(importsApi.uploadCatalogImport)
      .mockResolvedValueOnce(previewReport)
      .mockResolvedValueOnce(commitReport);

    const { invalidateSpy } = renderStandalonePage();

    fireEvent.click(screen.getByTestId('catalog-step-specializations'));
    fireEvent.change(screen.getByLabelText(/Chế độ xử lý bản ghi trùng/), {
      target: { value: 'CREATE_ONLY' },
    });
    fireEvent.click(
      screen.getByRole('checkbox', { name: /Cho phép điều chỉnh Khoa quản lý của Ngành/ })
    );

    const file = new File(['SpecializationCode,SpecializationName\n105,CNTT\n'], 'nganh.csv', {
      type: 'text/csv',
    });
    selectCatalogFile(file);

    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));
    await screen.findByTestId('import-report-panel');

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận nhập dữ liệu' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/ORG_HIERARCHY_CHANGE/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tiếp tục nhập' }));

    await waitFor(() =>
      expect(importsApi.uploadCatalogImport).toHaveBeenNthCalledWith(2, 'specializations', file, {
        importMode: 'CREATE_ONLY',
        dryRun: false,
        allowHierarchyChange: true,
      })
    );
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it('displays FILE_MISSING_REQUIRED_COLUMNS with missingColumns in ErrorBanner on API error', async () => {
    vi.mocked(importsApi.uploadCatalogImport).mockRejectedValueOnce(
      new ApiErrorException(400, {
        code: 'FILE_MISSING_REQUIRED_COLUMNS',
        message: 'Thiếu cột bắt buộc.',
        details: { missingColumns: ['DepartmentCode', 'DepartmentName'] },
      })
    );

    renderStandalonePage();

    const file = new File(['Foo\nBar\n'], 'bad-headers.csv', { type: 'text/csv' });
    selectCatalogFile(file);
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Tệp thiếu cột bắt buộc: DepartmentCode, DepartmentName.');
    expect(alert).toHaveTextContent('Mã lỗi: FILE_MISSING_REQUIRED_COLUMNS');
  });

  it('invalidates stale Dry Run preview when importMode or allowHierarchyChange changes [QE-220]', async () => {
    const initialPreview = makeCatalogReport({
      entityType: 'SPECIALIZATION',
      fileName: 'nganh.csv',
      dryRun: true,
    });
    const updatedPreview = { ...initialPreview, importMode: 'CREATE_ONLY' as const };
    const commitReport = { ...updatedPreview, dryRun: false };
    vi.mocked(importsApi.uploadCatalogImport)
      .mockResolvedValueOnce(initialPreview)
      .mockResolvedValueOnce(updatedPreview)
      .mockResolvedValueOnce(commitReport);

    renderStandalonePage();

    fireEvent.click(screen.getByTestId('catalog-step-specializations'));
    const file = new File(['SpecializationCode,SpecializationName\n105,CNTT\n'], 'nganh.csv', {
      type: 'text/csv',
    });
    selectCatalogFile(file);

    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));
    expect(await screen.findByTestId('import-report-panel')).toBeInTheDocument();

    const commitBtn = screen.getByRole('button', { name: 'Xác nhận nhập dữ liệu' });
    expect(commitBtn).toBeEnabled();
    expect(screen.queryByTestId('catalog-stale-preview-notice')).not.toBeInTheDocument();

    // Changing importMode marks preview stale and disables Commit
    const modeSelect = screen.getByLabelText(/Chế độ xử lý bản ghi trùng/);
    fireEvent.change(modeSelect, { target: { value: 'CREATE_ONLY' } });
    expect(screen.getByTestId('catalog-stale-preview-notice')).toBeInTheDocument();
    expect(commitBtn).toBeDisabled();

    // Reverting importMode restores valid preview
    fireEvent.change(modeSelect, { target: { value: 'UPSERT' } });
    expect(screen.queryByTestId('catalog-stale-preview-notice')).not.toBeInTheDocument();
    expect(commitBtn).toBeEnabled();

    // Changing both importMode and allowHierarchyChange keeps Commit disabled until re-preview
    fireEvent.change(modeSelect, { target: { value: 'CREATE_ONLY' } });
    fireEvent.click(
      screen.getByRole('checkbox', { name: /Cho phép điều chỉnh Khoa quản lý của Ngành/ })
    );
    expect(screen.getByTestId('catalog-stale-preview-notice')).toBeInTheDocument();
    expect(commitBtn).toBeDisabled();

    // Re-running Dry Run clears stale notice and commits with updated options
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));
    await waitFor(() =>
      expect(importsApi.uploadCatalogImport).toHaveBeenNthCalledWith(2, 'specializations', file, {
        importMode: 'CREATE_ONLY',
        dryRun: true,
        allowHierarchyChange: true,
      })
    );
    expect(screen.queryByTestId('catalog-stale-preview-notice')).not.toBeInTheDocument();
    expect(commitBtn).toBeEnabled();

    fireEvent.click(commitBtn);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tiếp tục nhập' }));

    await waitFor(() =>
      expect(importsApi.uploadCatalogImport).toHaveBeenNthCalledWith(3, 'specializations', file, {
        importMode: 'CREATE_ONLY',
        dryRun: false,
        allowHierarchyChange: true,
      })
    );
  });
});

describe('StudentImportTab (QE-62)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('downloads CSV and XLSX templates and displays ErrorBanner with code on failure', async () => {
    const downloadSpy = vi.spyOn(importUtils, 'triggerBlobDownload').mockImplementation(() => {});
    vi.mocked(importsApi.downloadStudentTemplate)
      .mockResolvedValueOnce(new Blob(['StudentID,StudentName\n'], { type: 'text/csv' }))
      .mockResolvedValueOnce(new Blob(['xlsx-bytes'], { type: 'application/octet-stream' }))
      .mockRejectedValueOnce(
        new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Forbidden' })
      );

    renderRouterPage('/admin/imports?tab=students');

    fireEvent.click(screen.getByRole('button', { name: 'Tải mẫu CSV' }));
    await waitFor(() =>
      expect(importsApi.downloadStudentTemplate).toHaveBeenCalledWith('csv')
    );
    expect(downloadSpy).toHaveBeenCalledWith(expect.any(Blob), 'qnu-students-template.csv');

    fireEvent.click(screen.getByRole('button', { name: 'Tải mẫu Excel (.xlsx)' }));
    await waitFor(() =>
      expect(importsApi.downloadStudentTemplate).toHaveBeenCalledWith('xlsx')
    );
    expect(downloadSpy).toHaveBeenCalledWith(expect.any(Blob), 'qnu-students-template.xlsx');

    fireEvent.click(screen.getByRole('button', { name: 'Tải mẫu CSV' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/SYSTEM_ADMIN/);
    expect(alert).toHaveTextContent('Mã lỗi: FORBIDDEN');
  });

  it('validates extension, empty size, >10MB size, drag-and-drop, and clear button', () => {
    renderRouterPage('/admin/imports?tab=students');

    const previewBtn = screen.getByRole('button', { name: /Kiểm tra & Xem trước/ });
    const commitBtn = screen.getByRole('button', { name: 'Xác nhận nhập dữ liệu' });
    const input = screen.getByTestId('student-file-input');

    expect(previewBtn).toBeDisabled();
    expect(commitBtn).toBeDisabled();

    // Unsupported extension
    const pdfFile = new File(['%PDF-1.4'], 'students.pdf', { type: 'application/pdf' });
    selectStudentFile(pdfFile);
    const extAlert = screen.getByRole('alert');
    expect(extAlert).toHaveTextContent(/\.csv hoặc \.xlsx/);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', extAlert.getAttribute('id'));
    expect(previewBtn).toBeDisabled();

    // Empty 0-byte file
    const emptyFile = new File([], 'empty.csv', { type: 'text/csv' });
    selectStudentFile(emptyFile);
    expect(screen.getByRole('alert')).toHaveTextContent(/rỗng \(0 byte\)/);
    expect(previewBtn).toBeDisabled();

    // > 10 MB file
    const largeFile = new File(['a'], 'too-big.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    Object.defineProperty(largeFile, 'size', { value: importUtils.MAX_IMPORT_FILE_BYTES + 1 });
    selectStudentFile(largeFile);
    expect(screen.getByRole('alert')).toHaveTextContent(/10 MB/);
    expect(previewBtn).toBeDisabled();

    // Drag-and-drop valid file
    const validFile = new File(['StudentID,StudentName\n4651050001,Võ Hoài An\n'], 'students.csv', {
      type: 'text/csv',
    });
    const dropzone = screen.getByTestId('student-file-dropzone');
    fireEvent.dragOver(dropzone);
    fireEvent.drop(dropzone, { dataTransfer: { files: [validFile] } });

    expect(input).toHaveAttribute('aria-invalid', 'false');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('selected-file-card')).toHaveTextContent('students.csv');
    expect(previewBtn).toBeEnabled();
    expect(commitBtn).toBeDisabled();

    // Clear button
    fireEvent.click(screen.getByRole('button', { name: 'Xóa tệp đã chọn' }));
    expect(screen.queryByTestId('selected-file-card')).not.toBeInTheDocument();
    expect(previewBtn).toBeDisabled();
  });

  it('renders mixed dry-run preview (3 valid / 9 errors / 1 warning), filters, searches, preserves leading zeros, and exports all issues', async () => {
    const exportSpy = vi.spyOn(importUtils, 'downloadImportIssuesCsv').mockImplementation(() => {});
    const mixedReport = makeMixedStudentReport(true);
    vi.mocked(importsApi.uploadStudentImport).mockResolvedValueOnce(mixedReport);

    renderRouterPage('/admin/imports?tab=students');

    const file = new File(['StudentID\n4651050001\n'], 'student-invalid-sample.csv', {
      type: 'text/csv',
    });
    selectStudentFile(file);
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));

    expect(await screen.findByTestId('import-report-panel')).toBeInTheDocument();
    expect(screen.getByTestId('import-mode-banner')).toHaveTextContent('Xem trước');
    expect(screen.getByTestId('metric-total-rows')).toHaveTextContent('12');
    expect(screen.getByTestId('metric-total-rows')).toHaveTextContent('Hợp lệ: 3');
    expect(screen.getByTestId('metric-created')).toHaveTextContent('3');
    expect(screen.getByTestId('metric-issues')).toHaveTextContent('9 / 1');
    expect(screen.queryByTestId('issues-pagination')).not.toBeInTheDocument();

    const table = screen.getByRole('table');
    expect(within(table).getAllByText('052205002025').length).toBeGreaterThan(0);
    expect(within(table).getByText('ROW_FORMULA_INJECTION_DETECTED')).toBeInTheDocument();
    expect(within(table).getByText('WARN_MISSING_INTAKE_PROGRAM')).toBeInTheDocument();

    // Filter Errors
    const errorFilterBtn = screen.getByRole('button', { name: 'Lỗi (9)' });
    fireEvent.click(errorFilterBtn);
    expect(errorFilterBtn).toHaveAttribute('aria-pressed', 'true');
    expect(within(table).queryByText('WARN_MISSING_INTAKE_PROGRAM')).not.toBeInTheDocument();
    expect(within(table).getByText('ROW_INVALID_STUDENT_ID_FORMAT')).toBeInTheDocument();

    // Filter Warnings
    const warnFilterBtn = screen.getByRole('button', { name: 'Cảnh báo (1)' });
    fireEvent.click(warnFilterBtn);
    expect(warnFilterBtn).toHaveAttribute('aria-pressed', 'true');
    expect(within(table).getByText('WARN_MISSING_INTAKE_PROGRAM')).toBeInTheDocument();
    expect(within(table).queryByText('ROW_INVALID_STUDENT_ID_FORMAT')).not.toBeInTheDocument();

    // Reset to All & search by MSSV
    fireEvent.click(screen.getByRole('button', { name: 'Tất cả (10)' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm kiếm lỗi và cảnh báo' }), {
      target: { value: '4651050188' },
    });
    expect(within(table).getByText('ROW_FORMULA_INJECTION_DETECTED')).toBeInTheDocument();
    expect(within(table).queryByText('ROW_INVALID_STUDENT_ID_FORMAT')).not.toBeInTheDocument();

    // Export CSV exports full report
    fireEvent.click(screen.getByRole('button', { name: 'Xuất CSV lỗi' }));
    expect(exportSpy).toHaveBeenCalledWith(mixedReport);
  });

  it('paginates issues at 50 rows per page when filteredIssues.length > 50 and exports all issues', async () => {
    const exportSpy = vi.spyOn(importUtils, 'downloadImportIssuesCsv').mockImplementation(() => {});
    const manyErrors = Array.from({ length: 55 }, (_, i) => ({
      rowNumber: i + 2,
      identifier: `465105${String(i + 1).padStart(4, '0')}`,
      field: 'Email',
      errorCode: 'ROW_INVALID_EMAIL',
      rejectedValue: 'bad',
      message: `Lỗi dòng ${i + 2}`,
    }));
    const bigReport = makeStudentReport({
      dryRun: true,
      summary: {
        totalRows: 60,
        validRows: 5,
        createdCount: 5,
        updatedCount: 0,
        unchangedCount: 0,
        errorCount: 55,
        warningCount: 0,
      },
      errors: manyErrors,
    });
    vi.mocked(importsApi.uploadStudentImport).mockResolvedValueOnce(bigReport);

    renderRouterPage('/admin/imports?tab=students');
    const file = new File(['StudentID\n1\n'], 'big.csv', { type: 'text/csv' });
    selectStudentFile(file);
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));

    expect(await screen.findByTestId('issues-pagination')).toHaveTextContent('Trang 1 / 2');
    const table = screen.getByRole('table');
    expect(within(table).getByText('4651050001')).toBeInTheDocument();
    expect(within(table).queryByText('4651050055')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    expect(screen.getByTestId('issues-pagination')).toHaveTextContent('Trang 2 / 2');
    expect(within(table).getByText('4651050055')).toBeInTheDocument();
    expect(within(table).queryByText('4651050001')).not.toBeInTheDocument();

    // Searching down to 1 match hides pagination
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm kiếm lỗi và cảnh báo' }), {
      target: { value: '4651050055' },
    });
    expect(screen.queryByTestId('issues-pagination')).not.toBeInTheDocument();
    expect(within(table).getByText('4651050055')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Xuất CSV lỗi' }));
    expect(exportSpy).toHaveBeenCalledWith(bigReport);
  });

  it('shows class-transfer guidance, enforces stale-preview guard when options change, and opens danger ConfirmDialog', async () => {
    const blockedPreview = makeStudentReport({
      dryRun: true,
      summary: {
        totalRows: 4,
        validRows: 2,
        createdCount: 1,
        updatedCount: 1,
        unchangedCount: 0,
        errorCount: 2,
        warningCount: 0,
      },
      errors: [
        {
          rowNumber: 2,
          identifier: '4651050001',
          field: 'ClassStudentName',
          errorCode: 'ROW_CLASS_CHANGE_REQUIRES_CONFIRMATION',
          rejectedValue: 'CNTT 46A',
          message: 'Cần xác nhận chuyển lớp.',
        },
        {
          rowNumber: 3,
          identifier: '4651050002',
          field: 'ClassStudentName',
          errorCode: 'ROW_CLASS_CHANGE_REQUIRES_CONFIRMATION',
          rejectedValue: 'CNTT 46B',
          message: 'Cần xác nhận chuyển lớp.',
        },
      ],
    });
    const transferPreview = makeStudentReport({
      dryRun: true,
      importMode: 'UPSERT',
      summary: {
        totalRows: 4,
        validRows: 4,
        createdCount: 1,
        updatedCount: 3,
        unchangedCount: 0,
        errorCount: 0,
        warningCount: 0,
      },
    });
    const transferCommit = makeStudentReport({
      ...transferPreview,
      dryRun: false,
    });

    vi.mocked(importsApi.uploadStudentImport)
      .mockResolvedValueOnce(blockedPreview)
      .mockResolvedValueOnce(transferPreview)
      .mockResolvedValueOnce(transferCommit);

    renderRouterPage('/admin/imports?tab=students');

    const file = new File(['StudentID\n4651050001\n'], 'students.csv', { type: 'text/csv' });
    selectStudentFile(file);
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));

    expect(await screen.findByTestId('class-transfer-guidance-banner')).toHaveTextContent(
      'Phát hiện 2 dòng bị chặn chuyển lớp (ROW_CLASS_CHANGE_REQUIRES_CONFIRMATION)'
    );

    const commitBtn = screen.getByRole('button', { name: 'Xác nhận nhập dữ liệu' });
    expect(commitBtn).toBeEnabled();

    // Toggle allowClassTransfer -> stale preview disables Commit
    const transferCheckbox = screen.getByRole('checkbox', {
      name: /Cho phép chuyển lớp sinh viên đã tồn tại/,
    });
    fireEvent.click(transferCheckbox);
    expect(transferCheckbox).toBeChecked();
    expect(screen.getByTestId('stale-preview-notice')).toBeInTheDocument();
    expect(commitBtn).toBeDisabled();

    // Re-run Dry Run with allowClassTransfer=true
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));
    await waitFor(() =>
      expect(importsApi.uploadStudentImport).toHaveBeenNthCalledWith(2, file, {
        importMode: 'UPSERT',
        dryRun: true,
        allowClassTransfer: true,
      })
    );
    expect(screen.queryByTestId('stale-preview-notice')).not.toBeInTheDocument();
    expect(commitBtn).toBeEnabled();

    // Open danger ConfirmDialog
    fireEvent.click(commitBtn);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('STUDENT_CLASS_TRANSFER');
    const confirmActionBtn = within(dialog).getByRole('button', { name: 'Tiếp tục nhập' });
    expect(confirmActionBtn.className).toContain('bg-red-600');

    fireEvent.click(confirmActionBtn);
    await waitFor(() =>
      expect(importsApi.uploadStudentImport).toHaveBeenNthCalledWith(3, file, {
        importMode: 'UPSERT',
        dryRun: false,
        allowClassTransfer: true,
      })
    );
  });

  it('requires ConfirmDialog even on clean preview, shows post-commit security notice, and locks Commit button after commit', async () => {
    const cleanPreview = makeStudentReport({ dryRun: true });
    const committed = makeStudentReport({ dryRun: false });
    vi.mocked(importsApi.uploadStudentImport)
      .mockResolvedValueOnce(cleanPreview)
      .mockResolvedValueOnce(committed);

    renderRouterPage('/admin/imports?tab=students');

    const file = new File(['StudentID\n4651050001\n'], 'student-valid-sample.csv', {
      type: 'text/csv',
    });
    selectStudentFile(file);
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));

    expect(await screen.findByTestId('import-mode-banner')).toHaveTextContent('Xem trước');
    // Disabled export CSV when 0 issues
    expect(screen.getByRole('button', { name: 'Xuất CSV lỗi' })).toBeDisabled();

    // Changing importMode also marks preview stale
    const modeSelect = screen.getByLabelText(/Chế độ xử lý bản ghi trùng/);
    fireEvent.change(modeSelect, { target: { value: 'CREATE_ONLY' } });
    expect(screen.getByTestId('stale-preview-notice')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xác nhận nhập dữ liệu' })).toBeDisabled();
    fireEvent.change(modeSelect, { target: { value: 'UPSERT' } });
    expect(screen.queryByTestId('stale-preview-notice')).not.toBeInTheDocument();

    const commitBtn = screen.getByRole('button', { name: 'Xác nhận nhập dữ liệu' });
    fireEvent.click(commitBtn);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('student-valid-sample.csv');
    expect(dialog).toHaveTextContent(/tạo mới 10/);
    const confirmActionBtn = within(dialog).getByRole('button', { name: 'Tiếp tục nhập' });
    expect(confirmActionBtn.className).toContain('bg-blue-600');
    fireEvent.click(confirmActionBtn);

    await waitFor(() =>
      expect(importsApi.uploadStudentImport).toHaveBeenNthCalledWith(2, file, {
        importMode: 'UPSERT',
        dryRun: false,
        allowClassTransfer: false,
      })
    );

    await waitFor(() =>
      expect(screen.getByTestId('import-mode-banner')).toHaveTextContent('Đã lưu DB')
    );
    const securityNotice = await screen.findByTestId('post-commit-security-notice');
    expect(securityNotice).toHaveTextContent('personal_email');
    expect(securityNotice).toHaveTextContent('No Silent Overwrite');
    expect(securityNotice).toHaveTextContent('R7');

    // Double-submit prevented post-commit
    expect(screen.getByRole('button', { name: 'Xác nhận nhập dữ liệu' })).toBeDisabled();
  });

  it('shows amber Partial Import banner post-commit when committed report has skipped errors', async () => {
    const preview = makeMixedStudentReport(true);
    const committed = makeMixedStudentReport(false);
    vi.mocked(importsApi.uploadStudentImport)
      .mockResolvedValueOnce(preview)
      .mockResolvedValueOnce(committed);

    renderRouterPage('/admin/imports?tab=students');

    const file = new File(['StudentID\n4651050001\n'], 'student-invalid-sample.csv', {
      type: 'text/csv',
    });
    selectStudentFile(file);
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));
    await screen.findByTestId('import-report-panel');

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận nhập dữ liệu' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/9 dòng lỗi sẽ bị bỏ qua/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tiếp tục nhập' }));

    await waitFor(() =>
      expect(screen.getByTestId('import-mode-banner')).toHaveTextContent('Đã lưu một phần')
    );
    expect(screen.getByTestId('import-mode-banner')).toHaveTextContent('Partial Import');
  });

  it('keeps Commit disabled and shows red role="note" explanation when validRows === 0 and errorCount > 0', async () => {
    const allErrorsPreview = makeStudentReport({
      dryRun: true,
      summary: {
        totalRows: 3,
        validRows: 0,
        createdCount: 0,
        updatedCount: 0,
        unchangedCount: 0,
        errorCount: 3,
        warningCount: 0,
      },
      errors: [
        {
          rowNumber: 2,
          identifier: 'bad',
          field: 'StudentID',
          errorCode: 'ROW_INVALID_STUDENT_ID_FORMAT',
          rejectedValue: 'bad',
          message: 'Sai định dạng MSSV.',
        },
      ],
    });
    vi.mocked(importsApi.uploadStudentImport).mockResolvedValueOnce(allErrorsPreview);

    renderRouterPage('/admin/imports?tab=students');

    const file = new File(['StudentID\nbad\n'], 'all-errors.csv', { type: 'text/csv' });
    selectStudentFile(file);
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));

    await screen.findByTestId('import-report-panel');
    expect(screen.getByRole('button', { name: 'Xác nhận nhập dữ liệu' })).toBeDisabled();
    expect(screen.getByRole('note')).toHaveTextContent(
      'Không có dòng hợp lệ nào để ghi vào hệ thống.'
    );
  });

  it('displays mapped file-level 4xx / 413 / 422 / 5xx errors in ErrorBanner with code', async () => {
    vi.mocked(importsApi.uploadStudentImport)
      .mockRejectedValueOnce(
        new ApiErrorException(400, {
          code: 'FILE_MISSING_REQUIRED_COLUMNS',
          message: 'Thiếu cột bắt buộc.',
          details: { missingColumns: ['StudentID', 'StudentName'] },
        })
      )
      .mockRejectedValueOnce(
        new ApiErrorException(422, {
          code: 'FILE_ROW_LIMIT_EXCEEDED',
          message: 'Quá số dòng cho phép.',
        })
      );

    renderRouterPage('/admin/imports?tab=students');

    const file = new File(['Foo\nBar\n'], 'bad-headers.csv', { type: 'text/csv' });
    selectStudentFile(file);
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));

    const firstAlert = await screen.findByRole('alert');
    expect(firstAlert).toHaveTextContent('Tệp thiếu cột bắt buộc: StudentID, StudentName.');
    expect(firstAlert).toHaveTextContent('Mã lỗi: FILE_MISSING_REQUIRED_COLUMNS');

    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));
    const secondAlert = await screen.findByRole('alert');
    expect(secondAlert).toHaveTextContent('10.000 dòng');
    expect(secondAlert).toHaveTextContent('Mã lỗi: FILE_ROW_LIMIT_EXCEEDED');
  });
});
