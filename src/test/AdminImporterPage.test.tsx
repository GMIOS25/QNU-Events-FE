import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../components/Toast';
import { ApiErrorException } from '../api/client';
import * as importsApi from '../api/imports';
import * as importUtils from '../features/importer/importUtils';
import { AdminImporterPage } from '../features/importer/AdminImporterPage';
import type { ImportReport } from '../features/importer/types';

vi.mock('../api/imports', () => ({
  uploadCatalogImport: vi.fn(),
  downloadCatalogTemplate: vi.fn(),
}));

function makeReport(overrides: Partial<ImportReport> = {}): ImportReport {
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

function renderImporterPage() {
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

function selectFile(file: File) {
  const input = screen.getByTestId('catalog-file-input');
  fireEvent.change(input, { target: { files: [file] } });
}

describe('AdminImporterPage & OrganizationCatalogImportTab', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('renders top-level tabs with Danh mục tổ chức active and Sinh viên QE-62 slot', () => {
    renderImporterPage();

    const catalogTab = screen.getByRole('tab', { name: 'Danh mục tổ chức' });
    const studentTab = screen.getByRole('tab', { name: 'Sinh viên' });

    expect(catalogTab).toHaveAttribute('aria-selected', 'true');
    expect(studentTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText('Bước 1: Khoa / Đơn vị')).toBeInTheDocument();

    fireEvent.click(studentTab);
    expect(studentTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Phân hệ nhập hồ sơ Sinh viên (QE-62)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Quay lại Danh mục tổ chức' }));
    expect(catalogTab).toHaveAttribute('aria-selected', 'true');
  });

  it('navigates all 4 sequential steps and shows allowHierarchyChange warning only on Ngành and Lớp', () => {
    renderImporterPage();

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

    renderImporterPage();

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
    expect(await screen.findByRole('alert')).toHaveTextContent(/SYSTEM_ADMIN/);
  });

  it('validates client file extension and size <= 10 MB before enabling Preview', () => {
    renderImporterPage();

    const previewBtn = screen.getByRole('button', { name: /Kiểm tra & Xem trước/ });
    expect(previewBtn).toBeDisabled();

    const pdfFile = new File(['%PDF-1.4'], 'bad.pdf', { type: 'application/pdf' });
    selectFile(pdfFile);
    expect(screen.getByRole('alert')).toHaveTextContent(/\.csv hoặc \.xlsx/);
    expect(previewBtn).toBeDisabled();

    const largeFile = new File(['a'], 'big.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    Object.defineProperty(largeFile, 'size', { value: importUtils.MAX_IMPORT_FILE_BYTES + 1 });
    selectFile(largeFile);
    expect(screen.getByRole('alert')).toHaveTextContent(/10 MB/);
    expect(previewBtn).toBeDisabled();
  });

  it('runs 2-step Preview -> Commit for Khoa, shows 5 metric cards, marks step completed, and invalidates classes query', async () => {
    const previewReport = makeReport({ dryRun: true });
    const commitReport = makeReport({ dryRun: false });
    vi.mocked(importsApi.uploadCatalogImport)
      .mockResolvedValueOnce(previewReport)
      .mockResolvedValueOnce(commitReport);

    const { invalidateSpy } = renderImporterPage();

    const file = new File(['DepartmentCode,DepartmentName\n105,CNTT\n'], 'department-valid-sample.csv', {
      type: 'text/csv',
    });
    selectFile(file);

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
    const partialPreview = makeReport({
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

    const { invalidateSpy } = renderImporterPage();

    fireEvent.click(screen.getByTestId('catalog-step-classes'));
    const file = new File(['ClassStudentName\nTest\n'], 'class-invalid-sample.csv', { type: 'text/csv' });
    selectFile(file);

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
    const previewReport = makeReport({
      entityType: 'SPECIALIZATION',
      fileName: 'nganh.csv',
      dryRun: true,
    });
    const commitReport = { ...previewReport, dryRun: false };
    vi.mocked(importsApi.uploadCatalogImport)
      .mockResolvedValueOnce(previewReport)
      .mockResolvedValueOnce(commitReport);

    const { invalidateSpy } = renderImporterPage();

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
    selectFile(file);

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

    renderImporterPage();

    const file = new File(['Foo\nBar\n'], 'bad-headers.csv', { type: 'text/csv' });
    selectFile(file);
    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra & Xem trước/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Tệp thiếu cột bắt buộc: DepartmentCode, DepartmentName.'
    );
  });
});
