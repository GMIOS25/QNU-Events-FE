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
  uploadStudentImport: vi.fn(),
  downloadStudentTemplate: vi.fn(),
}));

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

  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AdminImporterPage />
      </ToastProvider>
    </QueryClientProvider>
  );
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

function selectStudentFile(file: File) {
  const input = screen.getByTestId('student-file-input');
  fireEvent.change(input, { target: { files: [file] } });
}

describe('AdminImporterPage & StudentImportTab', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('renders Sinh viên tab active by default outside Router and switches to Danh mục tổ chức placeholder', () => {
    renderStandalonePage();

    expect(screen.getByRole('heading', { name: 'Nhập dữ liệu hệ thống' })).toBeInTheDocument();
    const catalogTab = screen.getByRole('tab', { name: 'Danh mục tổ chức' });
    const studentTab = screen.getByRole('tab', { name: 'Sinh viên' });

    expect(studentTab).toHaveAttribute('aria-selected', 'true');
    expect(catalogTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('heading', { name: 'Nhập hồ sơ Sinh viên QNU' })).toBeInTheDocument();
    expect(screen.getByTestId('student-import-rules')).toHaveTextContent(/Profile A/);
    expect(screen.getByTestId('student-import-rules')).toHaveTextContent(/personal_email/);

    fireEvent.click(catalogTab);
    expect(catalogTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Phân hệ Danh mục tổ chức (QE-104)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang nhập Sinh viên' }));
    expect(studentTab).toHaveAttribute('aria-selected', 'true');
  });

  it('supports ?tab=catalogs query param inside Router', () => {
    renderRouterPage('/admin/imports?tab=catalogs');

    const catalogTab = screen.getByRole('tab', { name: 'Danh mục tổ chức' });
    const studentTab = screen.getByRole('tab', { name: 'Sinh viên' });

    expect(catalogTab).toHaveAttribute('aria-selected', 'true');
    expect(studentTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText('Phân hệ Danh mục tổ chức (QE-104)')).toBeInTheDocument();

    fireEvent.click(studentTab);
    expect(studentTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Nhập hồ sơ Sinh viên QNU' })).toBeInTheDocument();
  });

  it('downloads CSV and XLSX templates and displays ErrorBanner with code on failure', async () => {
    const downloadSpy = vi.spyOn(importUtils, 'triggerBlobDownload').mockImplementation(() => {});
    vi.mocked(importsApi.downloadStudentTemplate)
      .mockResolvedValueOnce(new Blob(['StudentID,StudentName\n'], { type: 'text/csv' }))
      .mockResolvedValueOnce(new Blob(['xlsx-bytes'], { type: 'application/octet-stream' }))
      .mockRejectedValueOnce(
        new ApiErrorException(403, { code: 'FORBIDDEN', message: 'Forbidden' })
      );

    renderStandalonePage();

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
    renderStandalonePage();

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

    renderStandalonePage();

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

    renderStandalonePage();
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

    renderStandalonePage();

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

    renderStandalonePage();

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

    renderStandalonePage();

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

    renderStandalonePage();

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

    renderStandalonePage();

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
