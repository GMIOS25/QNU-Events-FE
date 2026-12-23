import React, { useId, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { downloadCatalogTemplate, uploadCatalogImport } from '../../api/imports';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ErrorBanner } from '../../components/ErrorBanner';
import { useToast } from '../../components/Toast';
import { ImportReportPanel } from './ImportReportPanel';
import {
  CATALOG_STEPS,
  describeImportApiError,
  extractImportErrorCode,
  formatFileSize,
  IMPORT_MODE_OPTIONS,
  INVALIDATE_CLASSES_STEPS,
  triggerBlobDownload,
  validateImportFile,
} from './importUtils';
import type { CatalogEntityKey, ImportMode, ImportReport, TemplateFormat } from './types';

interface ApiErrorState {
  message: string;
  code: string | null;
}

function buildCatalogPreviewSignature(
  file: File | null,
  importMode: ImportMode,
  allowHierarchyChange: boolean
): string | null {
  if (!file) return null;
  return `${file.name}:${file.size}:${file.lastModified}:${importMode}:${allowHierarchyChange ? '1' : '0'}`;
}

export const OrganizationCatalogImportTab: React.FC = () => {
  const fileInputId = useId();
  const modeSelectId = useId();
  const hierarchyCheckboxId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const queryClient = useQueryClient();
  const { success, error, info } = useToast();

  const [activeStepKey, setActiveStepKey] = useState<CatalogEntityKey>('departments');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<ApiErrorState | null>(null);
  const [importMode, setImportMode] = useState<ImportMode>('UPSERT');
  const [allowHierarchyChange, setAllowHierarchyChange] = useState(false);
  const [confirmCommitOpen, setConfirmCommitOpen] = useState(false);
  const [downloadingFormat, setDownloadingFormat] = useState<TemplateFormat | null>(null);
  const [reportsByStep, setReportsByStep] = useState<Partial<Record<CatalogEntityKey, ImportReport>>>({});
  const [previewSignaturesByStep, setPreviewSignaturesByStep] = useState<
    Partial<Record<CatalogEntityKey, string>>
  >({});
  const [completedSteps, setCompletedSteps] = useState<Partial<Record<CatalogEntityKey, boolean>>>({});
  const [reportRenderKey, setReportRenderKey] = useState(0);

  const activeStepIndex = CATALOG_STEPS.findIndex((step) => step.key === activeStepKey);
  const activeStep = CATALOG_STEPS[activeStepIndex] ?? CATALOG_STEPS[0];
  const currentReport = reportsByStep[activeStep.key] ?? null;
  const effectiveAllowHierarchyChange = activeStep.supportsHierarchyChange && allowHierarchyChange;
  const currentPreviewSignature = buildCatalogPreviewSignature(
    selectedFile,
    importMode,
    effectiveAllowHierarchyChange
  );
  const savedPreviewSignature = previewSignaturesByStep[activeStep.key] ?? null;
  const isPreviewStale = Boolean(
    selectedFile &&
      currentReport &&
      currentReport.dryRun &&
      currentPreviewSignature !== savedPreviewSignature
  );
  const previousStep = activeStepIndex > 0 ? CATALOG_STEPS[activeStepIndex - 1] : null;
  const isPreviousStepPending = previousStep ? !completedSteps[previousStep.key] : false;

  const resetFileSelection = () => {
    setSelectedFile(null);
    setFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const selectStep = (nextKey: CatalogEntityKey) => {
    if (nextKey === activeStepKey) return;
    setActiveStepKey(nextKey);
    resetFileSelection();
    setApiError(null);
    setAllowHierarchyChange(false);
    setConfirmCommitOpen(false);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setApiError(null);
    setConfirmCommitOpen(false);
    setReportsByStep((prev) => ({ ...prev, [activeStep.key]: undefined }));
    setPreviewSignaturesByStep((prev) => ({ ...prev, [activeStep.key]: undefined }));

    if (!file) {
      setSelectedFile(null);
      setFileError(null);
      return;
    }

    const validationError = validateImportFile(file);
    if (validationError) {
      setSelectedFile(null);
      setFileError(validationError);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      return;
    }

    setFileError(null);
    setSelectedFile(file);
  };

  const importMutation = useMutation({
    mutationFn: ({
      entity,
      file,
      dryRun,
      mode,
      hierarchyChange,
    }: {
      entity: CatalogEntityKey;
      file: File;
      dryRun: boolean;
      mode: ImportMode;
      hierarchyChange: boolean;
    }) =>
      uploadCatalogImport(entity, file, {
        importMode: mode,
        dryRun,
        allowHierarchyChange: hierarchyChange,
      }),
    onSuccess: (report, variables) => {
      setApiError(null);
      setConfirmCommitOpen(false);
      setReportsByStep((prev) => ({ ...prev, [variables.entity]: report }));
      setReportRenderKey((prev) => prev + 1);

      if (variables.dryRun) {
        const signature = buildCatalogPreviewSignature(
          variables.file,
          variables.mode,
          variables.hierarchyChange
        );
        setPreviewSignaturesByStep((prev) => ({
          ...prev,
          [variables.entity]: signature ?? undefined,
        }));
        info(
          `Xem trước hoàn tất: ${report.summary.validRows}/${report.summary.totalRows} dòng hợp lệ, ${report.summary.errorCount} lỗi.`
        );
        return;
      }

      setPreviewSignaturesByStep((prev) => ({ ...prev, [variables.entity]: undefined }));

      if (report.summary.validRows > 0 || report.summary.errorCount === 0) {
        setCompletedSteps((prev) => ({ ...prev, [variables.entity]: true }));
      }

      if (INVALIDATE_CLASSES_STEPS.has(variables.entity)) {
        void queryClient.invalidateQueries({ queryKey: ['classes'] });
      }

      success(
        `Đã nhập dữ liệu: tạo mới ${report.summary.createdCount}, cập nhật ${report.summary.updatedCount}, không đổi ${report.summary.unchangedCount}.`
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
      const blob = await downloadCatalogTemplate(activeStep.key, format);
      triggerBlobDownload(blob, `${activeStep.templateBaseName}.${format}`);
      success(`Đã tải tệp mẫu ${format.toUpperCase()} cho ${activeStep.shortLabel}.`);
    } catch (err) {
      const message = describeImportApiError(err, 'Không thể tải tệp mẫu nhập dữ liệu.');
      const code = extractImportErrorCode(err);
      setApiError({ message, code });
      error(message);
    } finally {
      setDownloadingFormat(null);
    }
  };

  const handlePreview = () => {
    if (!selectedFile || importMutation.isPending) return;
    setApiError(null);
    importMutation.mutate({
      entity: activeStep.key,
      file: selectedFile,
      dryRun: true,
      mode: importMode,
      hierarchyChange: activeStep.supportsHierarchyChange && allowHierarchyChange,
    });
  };

  const executeCommit = () => {
    if (!selectedFile || importMutation.isPending) return;
    setApiError(null);
    importMutation.mutate({
      entity: activeStep.key,
      file: selectedFile,
      dryRun: false,
      mode: importMode,
      hierarchyChange: activeStep.supportsHierarchyChange && allowHierarchyChange,
    });
  };

  const canCommitPreview = Boolean(
    selectedFile &&
      currentReport &&
      currentReport.dryRun &&
      !isPreviewStale &&
      (currentReport.summary.validRows > 0 || currentReport.summary.errorCount === 0)
  );

  const needsConfirmDialog = Boolean(
    currentReport &&
      (currentReport.summary.errorCount > 0 ||
        (activeStep.supportsHierarchyChange && allowHierarchyChange))
  );

  const handleCommitClick = () => {
    if (!canCommitPreview || importMutation.isPending) return;
    if (needsConfirmDialog) {
      setConfirmCommitOpen(true);
      return;
    }
    executeCommit();
  };

  const confirmDescription = (() => {
    if (!currentReport) return '';
    const parts: string[] = [];
    if (currentReport.summary.errorCount > 0) {
      parts.push(
        `Tệp hiện có ${currentReport.summary.errorCount} dòng lỗi sẽ bị bỏ qua; chỉ ${currentReport.summary.validRows} dòng hợp lệ được ghi vào hệ thống.`
      );
    }
    if (activeStep.supportsHierarchyChange && allowHierarchyChange) {
      parts.push(
        'Bạn đã bật cho phép thay đổi phân cấp tổ chức; hệ thống sẽ cập nhật liên kết Khoa/Ngành và ghi nhận nhật ký ORG_HIERARCHY_CHANGE.'
      );
    }
    parts.push('Bạn có chắc chắn muốn xác nhận nhập dữ liệu?');
    return parts.join(' ');
  })();

  const nextStep =
    activeStepIndex >= 0 && activeStepIndex < CATALOG_STEPS.length - 1
      ? CATALOG_STEPS[activeStepIndex + 1]
      : null;

  return (
    <div className="space-y-6">
      {/* 4 Sequential Steps Stepper */}
      <nav aria-label="Quy trình 4 bước nhập danh mục tổ chức">
        <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {CATALOG_STEPS.map((step) => {
            const isActive = step.key === activeStep.key;
            const isDone = Boolean(completedSteps[step.key]);

            return (
              <li key={step.key}>
                <button
                  type="button"
                  onClick={() => selectStep(step.key)}
                  aria-current={isActive ? 'step' : undefined}
                  data-testid={`catalog-step-${step.key}`}
                  className={`w-full text-left p-3.5 rounded-2xl border transition-colors cursor-pointer flex items-start justify-between gap-2 ${
                    isActive
                      ? 'bg-[#E5F4FC] border-[#0789B7] text-[#25435E] shadow-2xs'
                      : isDone
                        ? 'bg-emerald-50/50 border-emerald-200 text-[#25435E] hover:bg-emerald-50'
                        : 'bg-white border-[#DCE5EE] text-[#25435E] hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-semibold uppercase tracking-wider ${
                        isActive ? 'text-[#0789B7]' : isDone ? 'text-emerald-700' : 'text-[#73899B]'
                      }`}
                    >
                      Bước {step.stepNumber} / 4
                    </p>
                    <p className="text-sm font-bold mt-0.5 break-words">{step.shortLabel}</p>
                  </div>
                  {isDone && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 shrink-0">
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      Hoàn tất
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Active Step Workspace Card */}
      <div className="bg-white rounded-2xl border border-[#DCE5EE] shadow-2xs p-4 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="space-y-1 min-w-0">
            <h2 className="text-lg font-bold text-[#25435E]">{activeStep.title}</h2>
            <p className="text-sm text-slate-600 break-words">{activeStep.description}</p>
            <p className="text-xs text-slate-500 break-words">{activeStep.requiredColumnsHint}</p>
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

        {isPreviousStepPending && previousStep && (
          <div
            role="note"
            className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 flex items-start gap-2.5 min-w-0"
          >
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="min-w-0 flex-1 break-words">
              Khuyến nghị hoàn tất <span className="font-semibold">{previousStep.shortLabel}</span> trước khi nhập{' '}
              <span className="font-semibold">{activeStep.shortLabel}</span> để tránh lỗi thiếu dữ liệu tham chiếu (trừ khi dữ liệu nền đã được nhập trước đó).
            </p>
          </div>
        )}

        {apiError && (
          <ErrorBanner
            message={apiError.message}
            code={apiError.code ?? undefined}
            onDismiss={() => setApiError(null)}
            className="[&>div]:min-w-0 break-words [&_p]:break-words"
          />
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* File Picker */}
          <div className="space-y-2 min-w-0">
            <label htmlFor={fileInputId} className="block text-sm font-medium text-slate-700">
              Chọn tệp dữ liệu (.csv hoặc .xlsx, tối đa 10 MB)
            </label>
            <input
              id={fileInputId}
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={importMutation.isPending}
              aria-invalid={Boolean(fileError)}
              onChange={handleFileChange}
              data-testid="catalog-file-input"
              className="block w-full max-w-full min-w-0 text-xs text-slate-700 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-300 file:text-xs file:font-medium file:bg-white file:text-slate-700 hover:file:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#0789B7] rounded-xl border border-slate-200 bg-slate-50/50 p-2 disabled:opacity-50"
            />

            {fileError && (
              <p role="alert" className="text-xs font-medium text-red-600">
                {fileError}
              </p>
            )}

            {selectedFile && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 truncate">{selectedFile.name}</p>
                  <p className="text-[11px] text-slate-500">{formatFileSize(selectedFile.size)}</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={importMutation.isPending}
                  onClick={() => {
                    resetFileSelection();
                    setConfirmCommitOpen(false);
                    setReportsByStep((prev) => ({ ...prev, [activeStep.key]: undefined }));
                    setPreviewSignaturesByStep((prev) => ({ ...prev, [activeStep.key]: undefined }));
                  }}
                  aria-label="Xóa tệp đã chọn"
                  icon={<X className="w-3.5 h-3.5" />}
                >
                  Xóa
                </Button>
              </div>
            )}
          </div>

          {/* Import Mode & Hierarchy Option */}
          <div className="space-y-4 min-w-0">
            <div className="space-y-1.5">
              <label htmlFor={modeSelectId} className="block text-sm font-medium text-slate-700">
                Chế độ xử lý bản ghi trùng (importMode)
              </label>
              <select
                id={modeSelectId}
                value={importMode}
                disabled={importMutation.isPending}
                onChange={(e) => {
                  setImportMode(e.target.value as ImportMode);
                  setConfirmCommitOpen(false);
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0789B7] focus:border-[#0789B7] cursor-pointer"
              >
                {IMPORT_MODE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500">
                {IMPORT_MODE_OPTIONS.find((opt) => opt.value === importMode)?.description}
              </p>
            </div>

            {activeStep.supportsHierarchyChange && (
              <div
                className={`rounded-xl border p-3.5 space-y-2 transition-colors min-w-0 ${
                  allowHierarchyChange
                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <label className="flex items-start gap-2.5 text-sm font-medium cursor-pointer min-w-0">
                  <input
                    id={hierarchyCheckboxId}
                    type="checkbox"
                    checked={allowHierarchyChange}
                    disabled={importMutation.isPending}
                    onChange={(e) => {
                      setAllowHierarchyChange(e.target.checked);
                      setConfirmCommitOpen(false);
                    }}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-[#0789B7] focus:ring-[#0789B7] shrink-0"
                  />
                  <span className="min-w-0 flex-1 break-words">{activeStep.hierarchyChangeLabel}</span>
                </label>
                {activeStep.hierarchyChangeWarning && (
                  <div className="flex items-start gap-2 text-xs text-amber-800 pl-6 min-w-0">
                    <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="min-w-0 flex-1 break-words">{activeStep.hierarchyChangeWarning}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 2-step Action Bar: Preview -> Commit */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-3">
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
              onClick={handleCommitClick}
              icon={<Upload className="w-4 h-4" />}
            >
              Xác nhận nhập dữ liệu
            </Button>
          </div>

          {currentReport && !currentReport.dryRun && nextStep && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => selectStep(nextStep.key)}
              icon={<ArrowRight className="w-3.5 h-3.5" />}
            >
              Tiếp tục: {nextStep.shortLabel}
            </Button>
          )}
        </div>

        {isPreviewStale && (
          <div
            role="status"
            data-testid="catalog-stale-preview-notice"
            className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900"
          >
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Tùy chọn nhập dữ liệu đã thay đổi sau lần xem trước gần nhất. Vui lòng chạy lại
              &quot;Kiểm tra &amp; Xem trước&quot; trước khi xác nhận ghi dữ liệu.
            </span>
          </div>
        )}

        {currentReport?.dryRun && currentReport.summary.validRows === 0 && currentReport.summary.errorCount > 0 && (
          <p role="note" className="text-xs font-medium text-red-600">
            Không có dòng hợp lệ nào để ghi vào hệ thống. Vui lòng sửa các dòng lỗi và kiểm tra lại.
          </p>
        )}
      </div>

      {/* Report Panel */}
      {currentReport && (
        <ImportReportPanel
          key={`${activeStep.key}-${reportRenderKey}`}
          report={currentReport}
        />
      )}

      {/* Confirmation Dialog for partial commit (errors > 0) or allowHierarchyChange */}
      <ConfirmDialog
        open={confirmCommitOpen}
        title="Xác nhận nhập dữ liệu"
        description={confirmDescription}
        confirmLabel="Tiếp tục nhập"
        cancelLabel="Hủy"
        variant={allowHierarchyChange ? 'danger' : 'primary'}
        loading={importMutation.isPending}
        onConfirm={executeCommit}
        onCancel={() => setConfirmCommitOpen(false)}
      />
    </div>
  );
};
