import React, { useId, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  AlertTriangle,
  Download,
  Eye,
  FileSpreadsheet,
  Info,
  ShieldAlert,
  ShieldCheck,
  Upload,
  UploadCloud,
  X,
} from 'lucide-react';
import { downloadStudentTemplate, uploadStudentImport } from '../../api/imports';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ErrorBanner } from '../../components/ErrorBanner';
import { useToast } from '../../components/Toast';
import { ImportReportPanel } from './ImportReportPanel';
import {
  countClassTransferBlockedErrors,
  describeImportApiError,
  extractImportErrorCode,
  formatFileSize,
  IMPORT_MODE_OPTIONS,
  STUDENT_TEMPLATE_BASE_NAME,
  triggerBlobDownload,
  validateImportFile,
} from './importUtils';
import type { ImportMode, ImportReport, TemplateFormat } from './types';

interface ApiErrorState {
  message: string;
  code: string | null;
}

function buildPreviewSignature(
  file: File | null,
  importMode: ImportMode,
  allowClassTransfer: boolean
): string | null {
  if (!file) {
    return null;
  }
  return `${file.name}:${file.size}:${file.lastModified}|${importMode}|${allowClassTransfer}`;
}

export const StudentImportTab: React.FC = () => {
  const fileInputId = useId();
  const fileHintId = useId();
  const fileErrorId = useId();
  const modeSelectId = useId();
  const transferCheckboxId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { success, error, info } = useToast();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [apiError, setApiError] = useState<ApiErrorState | null>(null);
  const [importMode, setImportMode] = useState<ImportMode>('UPSERT');
  const [allowClassTransfer, setAllowClassTransfer] = useState(false);
  const [downloadingFormat, setDownloadingFormat] = useState<TemplateFormat | null>(null);
  const [currentReport, setCurrentReport] = useState<ImportReport | null>(null);
  const [lastPreviewSignature, setLastPreviewSignature] = useState<string | null>(null);
  const [reportRenderKey, setReportRenderKey] = useState(0);
  const [confirmCommitOpen, setConfirmCommitOpen] = useState(false);

  const currentSignature = buildPreviewSignature(selectedFile, importMode, allowClassTransfer);
  const isPreviewStale = Boolean(
    selectedFile &&
      currentReport?.dryRun &&
      lastPreviewSignature !== null &&
      currentSignature !== lastPreviewSignature
  );

  const clearInputElement = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const resetAllSelection = () => {
    setSelectedFile(null);
    setFileError(null);
    setApiError(null);
    setCurrentReport(null);
    setLastPreviewSignature(null);
    setConfirmCommitOpen(false);
    clearInputElement();
  };

  const applyCandidateFile = (file: File | null, allowEmptyReset: boolean) => {
    setApiError(null);
    setConfirmCommitOpen(false);

    if (!file && allowEmptyReset) {
      setSelectedFile(null);
      setFileError(null);
      setCurrentReport(null);
      setLastPreviewSignature(null);
      return;
    }

    const validationError = validateImportFile(file);
    if (validationError || !file) {
      setSelectedFile(null);
      setFileError(validationError ?? 'Vui lòng chọn tệp .csv hoặc .xlsx để tải lên.');
      setCurrentReport(null);
      setLastPreviewSignature(null);
      clearInputElement();
      return;
    }

    setFileError(null);
    setSelectedFile(file);
    if (currentReport && !currentReport.dryRun) {
      setCurrentReport(null);
      setLastPreviewSignature(null);
    }
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    applyCandidateFile(file, true);
  };

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!importMutation.isPending) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!importMutation.isPending && !isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (importMutation.isPending) {
      return;
    }
    const file = event.dataTransfer?.files?.[0] ?? null;
    applyCandidateFile(file, false);
  };

  const importMutation = useMutation({
    mutationFn: ({
      file,
      dryRun,
      mode,
      classTransfer,
    }: {
      file: File;
      dryRun: boolean;
      mode: ImportMode;
      classTransfer: boolean;
      signature: string | null;
    }) =>
      uploadStudentImport(file, {
        importMode: mode,
        dryRun,
        allowClassTransfer: classTransfer,
      }),
    onSuccess: (report, variables) => {
      setApiError(null);
      setConfirmCommitOpen(false);
      setCurrentReport(report);
      setReportRenderKey((prev) => prev + 1);

      if (variables.dryRun) {
        setLastPreviewSignature(variables.signature);
        info(
          `Xem trước hoàn tất: ${report.summary.validRows}/${report.summary.totalRows} dòng hợp lệ, ${report.summary.errorCount} lỗi.`
        );
        return;
      }

      setLastPreviewSignature(null);
      success(
        `Đã nhập hồ sơ sinh viên: tạo mới ${report.summary.createdCount}, cập nhật ${report.summary.updatedCount}, không đổi ${report.summary.unchangedCount}.`
      );
    },
    onError: (err) => {
      setConfirmCommitOpen(false);
      const message = describeImportApiError(err);
      const code = extractImportErrorCode(err);
      setApiError({ message, code });
      error(message);
    },
  });

  const handleDownloadTemplate = async (format: TemplateFormat) => {
    setApiError(null);
    setDownloadingFormat(format);
    try {
      const blob = await downloadStudentTemplate(format);
      triggerBlobDownload(blob, `${STUDENT_TEMPLATE_BASE_NAME}.${format}`);
      success(
        `Đã tải tệp mẫu ${format === 'csv' ? 'CSV' : 'Excel (.xlsx)'} nhập hồ sơ sinh viên.`
      );
    } catch (err) {
      const message = describeImportApiError(err, 'Không thể tải tệp mẫu nhập sinh viên.');
      const code = extractImportErrorCode(err);
      setApiError({ message, code });
      error(message);
    } finally {
      setDownloadingFormat(null);
    }
  };

  const handlePreview = () => {
    if (!selectedFile || importMutation.isPending) {
      return;
    }
    setApiError(null);
    importMutation.mutate({
      file: selectedFile,
      dryRun: true,
      mode: importMode,
      classTransfer: allowClassTransfer,
      signature: currentSignature,
    });
  };

  const executeCommit = () => {
    if (!selectedFile || importMutation.isPending) {
      return;
    }
    setApiError(null);
    importMutation.mutate({
      file: selectedFile,
      dryRun: false,
      mode: importMode,
      classTransfer: allowClassTransfer,
      signature: currentSignature,
    });
  };

  const canCommitPreview = Boolean(
    selectedFile &&
      currentReport &&
      currentReport.dryRun &&
      !isPreviewStale &&
      currentReport.summary.validRows > 0
  );

  const selectedModeOption = IMPORT_MODE_OPTIONS.find((opt) => opt.value === importMode);
  const blockedClassTransferCount = countClassTransferBlockedErrors(currentReport);

  const confirmDescription = (() => {
    if (!currentReport || !selectedFile) {
      return '';
    }
    const { summary } = currentReport;
    const parts: string[] = [
      `Tệp: ${selectedFile.name}. Chế độ: ${selectedModeOption?.label ?? importMode}.`,
      `Dự kiến ghi ${summary.validRows} dòng hợp lệ (tạo mới ${summary.createdCount}, cập nhật ${summary.updatedCount}, không đổi ${summary.unchangedCount}).`,
    ];
    if (summary.errorCount > 0) {
      parts.push(
        `Có ${summary.errorCount} dòng lỗi sẽ bị bỏ qua (Partial Import); chỉ các dòng hợp lệ được lưu vào hệ thống.`
      );
    }
    if (allowClassTransfer) {
      parts.push(
        'Cảnh báo: Bạn đã bật cho phép chuyển lớp (allowClassTransfer); hệ thống sẽ cập nhật lớp của sinh viên đã tồn tại và ghi nhận nhật ký kiểm toán STUDENT_CLASS_TRANSFER.'
      );
    }
    parts.push('Bạn có chắc chắn muốn xác nhận nhập dữ liệu?');
    return parts.join(' ');
  })();

  const noticeBanner = (() => {
    if (!currentReport) {
      return undefined;
    }
    if (currentReport.dryRun && blockedClassTransferCount > 0 && !allowClassTransfer) {
      return (
        <div
          role="note"
          data-testid="class-transfer-guidance-banner"
          className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 flex items-start gap-3 min-w-0"
        >
          <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1 break-words">
            <p className="font-semibold">
              Phát hiện {blockedClassTransferCount} dòng bị chặn chuyển lớp (
              <span className="break-all">ROW_CLASS_CHANGE_REQUIRES_CONFIRMATION</span>)
            </p>
            <p className="leading-relaxed">
              Mặc định hệ thống không tự động đổi lớp sinh hoạt của sinh viên đã tồn tại (
              <code className="font-mono break-all">allowClassTransfer = false</code>). Nếu bạn chủ động muốn chuyển lớp cho các sinh viên này, hãy tích chọn{' '}
              <span className="font-semibold">Cho phép chuyển lớp sinh viên đã tồn tại</span> ở trên và chạy lại{' '}
              <span className="font-semibold">Kiểm tra &amp; Xem trước (Dry Run)</span>.
            </p>
          </div>
        </div>
      );
    }
    if (!currentReport.dryRun) {
      return (
        <div
          role="note"
          data-testid="post-commit-security-notice"
          className="rounded-xl border border-[#0789B7]/25 bg-[#E5F4FC]/60 p-4 text-xs text-[#25435E] flex items-start gap-3 min-w-0"
        >
          <ShieldCheck className="w-4 h-4 text-[#0789B7] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1.5 break-words">
            <p className="font-semibold">
              Thông báo cấp phát tài khoản &amp; bảo mật thông tin (R7 / No Silent Overwrite)
            </p>
            <ul className="list-disc pl-4 space-y-1 leading-relaxed">
              <li>
                <span className="font-medium">Phân tách Email QNU &amp; Email cá nhân:</span> Cột{' '}
                <code className="font-mono">Email</code> trong tệp được lưu vào hồ sơ cá nhân (
                <code className="font-mono break-all">student_profile.personal_email</code>), tách biệt với email đăng nhập QNU tự sinh{' '}
                <code className="font-mono break-all">
                  app_user.email = &lt;ten-khong-dau&gt;&lt;mssv&gt;@st.qnu.edu.vn
                </code>{' '}
                (hoặc <code className="font-mono">QnuEmail</code> nếu được cung cấp).
              </li>
              <li>
                <span className="font-medium">No Silent Overwrite:</span> Tài khoản sinh viên đã tồn tại được giữ nguyên mật khẩu (
                <code className="font-mono break-all">password_hash</code>), trạng thái khóa (
                <code className="font-mono">LOCKED</code>), vai trò bổ sung (như{' '}
                <code className="font-mono break-all">CLASS_REPRESENTATIVE</code>) và liên kết{' '}
                <code className="font-mono break-all">google_sub</code>.
              </li>
              <li>
                <span className="font-medium">Bảo mật credential (R7):</span> Không dùng mật khẩu mặc định chung; không hiển thị hoặc ghi nhật ký mật khẩu thô, mã băm hay token kích hoạt.
              </li>
            </ul>
          </div>
        </div>
      );
    }
    return undefined;
  })();

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-[#DCE5EE] shadow-2xs p-4 sm:p-6 space-y-5">
        {/* Header & Template Downloads */}
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="space-y-1 min-w-0">
            <h2 className="text-lg font-bold text-[#25435E]">Nhập hồ sơ Sinh viên QNU</h2>
            <p className="text-sm text-slate-600">
              Nhập danh sách sinh viên từ tệp CSV hoặc Excel (.xlsx) với bước kiểm tra xem trước (Dry Run) trước khi ghi vào hệ thống.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={downloadingFormat === 'csv'}
              disabled={downloadingFormat !== null || importMutation.isPending}
              onClick={() => void handleDownloadTemplate('csv')}
              icon={<Download className="w-3.5 h-3.5" />}
            >
              Tải mẫu CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={downloadingFormat === 'xlsx'}
              disabled={downloadingFormat !== null || importMutation.isPending}
              onClick={() => void handleDownloadTemplate('xlsx')}
              icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
            >
              Tải mẫu Excel (.xlsx)
            </Button>
          </div>
        </div>

        {/* Concise QNU Data Rules Card */}
        <div
          data-testid="student-import-rules"
          className="rounded-xl border border-[#DCE5EE] bg-[#F3F8FC] p-3.5 sm:p-4 text-xs text-[#25435E] flex items-start gap-3 min-w-0"
        >
          <Info className="w-4 h-4 text-[#0789B7] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1 leading-relaxed break-words">
            <p className="font-semibold">Quy chuẩn tệp dữ liệu QNU</p>
            <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
              <li>
                Hỗ trợ đồng thời <span className="font-medium">Profile A</span> (45 cột xuất trực tiếp từ hệ thống đào tạo QNU) và{' '}
                <span className="font-medium">Profile B</span> (12 cột chuẩn + cột tùy chọn{' '}
                <code className="font-mono">QnuEmail</code>).
              </li>
              <li>
                Bảo toàn chữ số <code className="font-mono">0</code> ở đầu cho{' '}
                <code className="font-mono">StudentID</code> (10 chữ số),{' '}
                <code className="font-mono">IDCard</code>,{' '}
                <code className="font-mono break-all">DepartmentCode</code>,{' '}
                <code className="font-mono break-all">SpecializationCode</code>; từ chối giá trị chứa công thức (<code className="font-mono">=</code>, <code className="font-mono">+</code>, <code className="font-mono">-</code>, <code className="font-mono">@</code>, tab, CR).
              </li>
              <li>
                Cột <code className="font-mono">Email</code> lưu vào{' '}
                <code className="font-mono break-all">student_profile.personal_email</code>, tách biệt với email đăng nhập QNU tự sinh{' '}
                <code className="font-mono break-all">
                  app_user.email = &lt;ten-khong-dau&gt;&lt;mssv&gt;@st.qnu.edu.vn
                </code>{' '}
                (ưu tiên <code className="font-mono">QnuEmail</code>).
              </li>
              <li>
                Khuyến nghị nhập danh mục <span className="font-medium">Khoa → Ngành → Khóa/CTĐT → Lớp</span> trước khi nhập sinh viên để đảm bảo khớp lớp sinh hoạt.
              </li>
            </ul>
          </div>
        </div>

        {apiError && (
          <ErrorBanner
            message={apiError.message}
            code={apiError.code ?? undefined}
            onDismiss={() => setApiError(null)}
            className="[&>div]:min-w-0 break-words [&_p]:break-words"
          />
        )}

        {/* File Dropzone + Import Options */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* File Dropzone & Picker */}
          <div className="space-y-2.5 min-w-0">
            <label htmlFor={fileInputId} className="block text-sm font-medium text-slate-700">
              Chọn tệp hồ sơ sinh viên (.csv hoặc .xlsx, tối đa 10 MB)
            </label>

            <div
              data-testid="student-file-dropzone"
              onDragEnter={handleDragEnter}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`rounded-xl border-2 border-dashed p-4 transition-colors space-y-3 min-w-0 overflow-hidden ${
                fileError
                  ? 'border-red-300 bg-red-50/40'
                  : isDragging
                    ? 'border-[#0789B7] bg-[#E5F4FC]/60'
                    : 'border-slate-300 bg-slate-50/60 hover:border-[#0789B7]/60'
              }`}
            >
              <div className="flex items-start gap-2.5 text-xs text-slate-600">
                <UploadCloud className="w-5 h-5 text-[#0789B7] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="font-medium text-slate-800">Kéo thả tệp vào đây hoặc chọn từ máy</p>
                  <p id={fileHintId} className="text-slate-500 mt-0.5">
                    Chấp nhận tệp .csv (UTF-8) hoặc .xlsx, dung lượng &gt; 0 B và tối đa 10 MB (tối đa 10.000 dòng).
                  </p>
                </div>
              </div>

              <input
                id={fileInputId}
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                disabled={importMutation.isPending}
                aria-invalid={Boolean(fileError)}
                aria-describedby={fileError ? fileErrorId : fileHintId}
                onChange={handleFileChange}
                data-testid="student-file-input"
                className="block w-full max-w-full min-w-0 text-xs text-slate-700 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-300 file:text-xs file:font-medium file:bg-white file:text-slate-700 hover:file:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#0789B7] rounded-lg border border-slate-200 bg-white p-1.5 disabled:opacity-50"
              />
            </div>

            {fileError && (
              <p id={fileErrorId} role="alert" className="text-xs font-medium text-red-600">
                {fileError}
              </p>
            )}

            {selectedFile && (
              <div
                data-testid="selected-file-card"
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-800 truncate">{selectedFile.name}</p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {formatFileSize(selectedFile.size)}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={importMutation.isPending}
                  onClick={resetAllSelection}
                  aria-label="Xóa tệp đã chọn"
                  icon={<X className="w-3.5 h-3.5" />}
                >
                  Xóa
                </Button>
              </div>
            )}
          </div>

          {/* Import Mode & Class Transfer Policy */}
          <div className="space-y-4 min-w-0">
            <div className="space-y-1.5">
              <label htmlFor={modeSelectId} className="block text-sm font-medium text-slate-700">
                Chế độ xử lý bản ghi trùng (importMode)
              </label>
              <select
                id={modeSelectId}
                value={importMode}
                disabled={importMutation.isPending}
                onChange={(e) => setImportMode(e.target.value as ImportMode)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0789B7] focus:border-[#0789B7] cursor-pointer"
              >
                {IMPORT_MODE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500">{selectedModeOption?.description}</p>
            </div>

            <div
              className={`rounded-xl border p-3.5 space-y-2 transition-colors min-w-0 ${
                allowClassTransfer
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <label
                htmlFor={transferCheckboxId}
                className="flex items-start gap-2.5 text-sm font-medium cursor-pointer min-w-0"
              >
                <input
                  id={transferCheckboxId}
                  type="checkbox"
                  checked={allowClassTransfer}
                  disabled={importMutation.isPending}
                  onChange={(e) => setAllowClassTransfer(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-[#0789B7] focus:ring-[#0789B7] shrink-0"
                />
                <span className="min-w-0 flex-1 break-words">
                  Cho phép chuyển lớp sinh viên đã tồn tại (
                  <span className="break-all">allowClassTransfer</span>)
                </span>
              </label>
              <div className="flex items-start gap-2 text-xs text-amber-900/90 pl-6 min-w-0">
                <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="min-w-0 flex-1 break-words">
                  Mặc định tắt (<code className="font-mono">false</code>): mọi dòng đổi lớp của sinh viên đã tồn tại sẽ bị chặn với mã{' '}
                  <code className="font-mono break-all">ROW_CLASS_CHANGE_REQUIRES_CONFIRMATION</code>. Khi bật, hệ thống cho phép cập nhật lớp và ghi nhật ký kiểm toán{' '}
                  <code className="font-mono break-all">STUDENT_CLASS_TRANSFER</code>.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Stale Preview Notice */}
        {isPreviewStale && (
          <div
            role="status"
            data-testid="stale-preview-notice"
            className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900 flex items-start gap-2 min-w-0"
          >
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="min-w-0 flex-1 break-words">
              Tệp hoặc tùy chọn nhập dữ liệu đã thay đổi sau lần xem trước gần nhất. Vui lòng chạy lại{' '}
              <span className="font-semibold">Kiểm tra &amp; Xem trước (Dry Run)</span> trước khi xác nhận lưu.
            </p>
          </div>
        )}

        {/* 2-Step Action Bar: Preview -> Commit */}
        <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-slate-100">
          <Button
            type="button"
            variant="secondary"
            disabled={!selectedFile || importMutation.isPending}
            loading={importMutation.isPending && importMutation.variables?.dryRun === true}
            onClick={handlePreview}
            icon={<Eye className="w-4 h-4" />}
          >
            Kiểm tra &amp; Xem trước (Dry Run)
          </Button>

          <Button
            type="button"
            variant="primary"
            disabled={!canCommitPreview || importMutation.isPending}
            loading={importMutation.isPending && importMutation.variables?.dryRun === false}
            onClick={() => setConfirmCommitOpen(true)}
            icon={<Upload className="w-4 h-4" />}
          >
            Xác nhận nhập dữ liệu
          </Button>
        </div>

        {currentReport?.dryRun &&
          currentReport.summary.validRows === 0 &&
          currentReport.summary.errorCount > 0 && (
            <p role="note" className="text-xs font-medium text-red-600">
              Không có dòng hợp lệ nào để ghi vào hệ thống. Vui lòng sửa các dòng lỗi và kiểm tra lại.
            </p>
          )}
      </div>

      {/* Report Panel */}
      {currentReport && (
        <ImportReportPanel
          key={reportRenderKey}
          report={currentReport}
          noticeBanner={noticeBanner}
        />
      )}

      {/* Confirmation Dialog (Always required before Commit) */}
      <ConfirmDialog
        open={confirmCommitOpen}
        title="Xác nhận nhập dữ liệu"
        description={confirmDescription}
        confirmLabel="Tiếp tục nhập"
        cancelLabel="Hủy"
        variant={allowClassTransfer ? 'danger' : 'primary'}
        loading={importMutation.isPending}
        onConfirm={executeCommit}
        onCancel={() => setConfirmCommitOpen(false)}
      />
    </div>
  );
};
