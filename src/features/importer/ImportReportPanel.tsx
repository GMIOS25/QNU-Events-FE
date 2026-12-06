import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Filter,
  RotateCcw,
  Search,
  XCircle,
} from 'lucide-react';
import { Button } from '../../components/Button';
import { formatDateTime } from '../../lib/time';
import { downloadImportIssuesCsv } from './importUtils';
import type { ImportIssueFilter, ImportMode, ImportReport } from './types';

export interface ImportReportPanelProps {
  report: ImportReport;
  noticeBanner?: React.ReactNode;
}

interface UnifiedIssueRow {
  key: string;
  kind: 'ERROR' | 'WARNING';
  rowNumber: number;
  identifier: string;
  field: string;
  code: string;
  value: string;
  message: string;
}

const ISSUES_PAGE_SIZE = 50;

const IMPORT_MODE_LABELS: Record<ImportMode, string> = {
  UPSERT: 'Cập nhật & thêm mới (UPSERT)',
  CREATE_ONLY: 'Chỉ thêm mới (CREATE_ONLY)',
  SKIP_EXISTING: 'Bỏ qua đã tồn tại (SKIP_EXISTING)',
};

export const ImportReportPanel: React.FC<ImportReportPanelProps> = ({
  report,
  noticeBanner,
}) => {
  const [filterKind, setFilterKind] = useState<ImportIssueFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [requestedPage, setRequestedPage] = useState(1);

  const { summary } = report;

  const allIssues = useMemo<UnifiedIssueRow[]>(() => {
    const errorRows: UnifiedIssueRow[] = (report.errors ?? []).map((err, index) => ({
      key: `err-${err.rowNumber}-${err.errorCode}-${index}`,
      kind: 'ERROR',
      rowNumber: err.rowNumber,
      identifier: err.identifier ?? '',
      field: err.field ?? '',
      code: err.errorCode,
      value: err.rejectedValue ?? '',
      message: err.message,
    }));

    const warningRows: UnifiedIssueRow[] = (report.warnings ?? []).map((warn, index) => ({
      key: `warn-${warn.rowNumber}-${warn.warningCode}-${index}`,
      kind: 'WARNING',
      rowNumber: warn.rowNumber,
      identifier: warn.identifier ?? '',
      field: warn.field ?? '',
      code: warn.warningCode,
      value: warn.value ?? '',
      message: warn.message,
    }));

    return [...errorRows, ...warningRows].sort((a, b) => a.rowNumber - b.rowNumber);
  }, [report.errors, report.warnings]);

  const filteredIssues = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return allIssues.filter((item) => {
      if (filterKind !== 'ALL' && item.kind !== filterKind) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        String(item.rowNumber).includes(query) ||
        item.identifier.toLowerCase().includes(query) ||
        item.field.toLowerCase().includes(query) ||
        item.code.toLowerCase().includes(query) ||
        item.value.toLowerCase().includes(query) ||
        item.message.toLowerCase().includes(query)
      );
    });
  }, [allIssues, filterKind, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredIssues.length / ISSUES_PAGE_SIZE));
  const currentPage = Math.min(Math.max(1, requestedPage), totalPages);
  const startIndex = (currentPage - 1) * ISSUES_PAGE_SIZE;
  const paginatedIssues = filteredIssues.slice(startIndex, startIndex + ISSUES_PAGE_SIZE);

  const isDryRun = report.dryRun;
  const hasErrors = summary.errorCount > 0;
  const hasAnyIssues = allIssues.length > 0;

  return (
    <section
      aria-label="Báo cáo kết quả nhập dữ liệu"
      className="bg-white rounded-2xl border border-[#DCE5EE] shadow-2xs p-4 sm:p-5 space-y-5 min-w-0"
      data-testid="import-report-panel"
    >
      {/* Mode Banner: Dry Run / Partial Import / Committed */}
      <div
        role="status"
        data-testid="import-mode-banner"
        className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
          isDryRun
            ? 'bg-sky-50 border-sky-200 text-sky-900'
            : hasErrors
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0 flex-1">
          {isDryRun ? (
            <Eye className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
          ) : hasErrors ? (
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <div className="min-w-0 flex-1 break-words">
            <p className="text-sm font-semibold">
              {isDryRun
                ? 'Chế độ Xem trước (Dry Run) — Chưa ghi dữ liệu vào hệ thống'
                : hasErrors
                  ? 'Đã ghi một phần dữ liệu vào hệ thống (Partial Import)'
                  : 'Đã xác nhận ghi dữ liệu vào hệ thống'}
            </p>
            <p className="text-xs opacity-90 mt-0.5 break-words">
              Tệp: <span className="font-medium break-all">{report.fileName}</span> · Chế độ:{' '}
              <span className="font-medium">
                {IMPORT_MODE_LABELS[report.importMode] ?? report.importMode}
              </span>{' '}
              · Xử lý lúc {formatDateTime(report.processedAt)} ({report.durationMs} ms)
            </p>
          </div>
        </div>

        <span
          className={`self-start sm:self-center shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${
            isDryRun
              ? 'bg-white text-sky-700 border-sky-200'
              : hasErrors
                ? 'bg-white text-amber-800 border-amber-200'
                : 'bg-white text-emerald-700 border-emerald-200'
          }`}
        >
          {isDryRun ? 'Xem trước' : hasErrors ? 'Đã lưu một phần' : 'Đã lưu DB'}
        </span>
      </div>

      {/* 5 Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div
          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
          data-testid="metric-total-rows"
        >
          <p className="text-xs font-medium text-slate-500">Tổng dòng</p>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{summary.totalRows}</p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            Hợp lệ: {summary.validRows}
          </p>
        </div>

        <div
          className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5"
          data-testid="metric-created"
        >
          <p className="text-xs font-medium text-emerald-700">Tạo mới</p>
          <p className="text-2xl font-bold text-emerald-800 mt-1 tabular-nums">
            {summary.createdCount}
          </p>
          <p className="text-[11px] text-emerald-700/80 mt-0.5">Bản ghi mới</p>
        </div>

        <div
          className="rounded-xl border border-sky-200 bg-sky-50/50 p-3.5"
          data-testid="metric-updated"
        >
          <p className="text-xs font-medium text-sky-700">Cập nhật</p>
          <p className="text-2xl font-bold text-sky-800 mt-1 tabular-nums">
            {summary.updatedCount}
          </p>
          <p className="text-[11px] text-sky-700/80 mt-0.5">Bản ghi thay đổi</p>
        </div>

        <div
          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
          data-testid="metric-unchanged"
        >
          <p className="text-xs font-medium text-slate-600">Không đổi</p>
          <p className="text-2xl font-bold text-slate-800 mt-1 tabular-nums">
            {summary.unchangedCount}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Giữ nguyên</p>
        </div>

        <div
          className={`col-span-2 sm:col-span-1 rounded-xl border p-3.5 ${
            hasErrors
              ? 'border-red-200 bg-red-50/60'
              : summary.warningCount > 0
                ? 'border-amber-200 bg-amber-50/60'
                : 'border-slate-200 bg-slate-50/70'
          }`}
          data-testid="metric-issues"
        >
          <p
            className={`text-xs font-medium ${
              hasErrors
                ? 'text-red-700'
                : summary.warningCount > 0
                  ? 'text-amber-700'
                  : 'text-slate-600'
            }`}
          >
            Lỗi / Cảnh báo
          </p>
          <p
            className={`text-2xl font-bold mt-1 tabular-nums ${
              hasErrors
                ? 'text-red-800'
                : summary.warningCount > 0
                  ? 'text-amber-800'
                  : 'text-slate-800'
            }`}
          >
            {summary.errorCount} / {summary.warningCount}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {summary.errorCount} lỗi · {summary.warningCount} cảnh báo
          </p>
        </div>
      </div>

      {/* Optional Contextual Notice Banner */}
      {noticeBanner}

      {/* Filter Toolbar & Formula-Safe CSV Export */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-slate-100">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Lọc loại phản hồi">
          <Filter className="w-4 h-4 text-slate-400 mr-1 shrink-0" aria-hidden="true" />
          <button
            type="button"
            onClick={() => {
              setFilterKind('ALL');
              setRequestedPage(1);
            }}
            aria-pressed={filterKind === 'ALL'}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              filterKind === 'ALL'
                ? 'bg-[#E5F4FC] text-[#0789B7] border-[#0789B7]/30'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            Tất cả ({allIssues.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setFilterKind('ERROR');
              setRequestedPage(1);
            }}
            aria-pressed={filterKind === 'ERROR'}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              filterKind === 'ERROR'
                ? 'bg-red-50 text-red-700 border-red-300'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            Lỗi ({report.errors.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setFilterKind('WARNING');
              setRequestedPage(1);
            }}
            aria-pressed={filterKind === 'WARNING'}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              filterKind === 'WARNING'
                ? 'bg-amber-50 text-amber-800 border-amber-300'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            Cảnh báo ({report.warnings.length})
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          {hasAnyIssues && (
            <div className="relative flex-1 sm:w-64">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setRequestedPage(1);
                }}
                aria-label="Tìm kiếm lỗi và cảnh báo"
                placeholder="Tìm dòng, MSSV, cột, thông báo..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0789B7]/30 focus:border-[#0789B7]"
              />
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasAnyIssues}
            onClick={() => downloadImportIssuesCsv(report)}
            icon={<Download className="w-3.5 h-3.5" />}
          >
            Xuất CSV lỗi
          </Button>
        </div>
      </div>

      {/* Errors / Warnings Table & Pagination */}
      {!hasAnyIssues ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-5 text-center text-sm text-emerald-800">
          Không có lỗi hoặc cảnh báo nào được phát hiện.
        </div>
      ) : filteredIssues.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center space-y-2.5">
          <p className="text-sm text-slate-600">
            Không tìm thấy dòng lỗi hoặc cảnh báo phù hợp với bộ lọc.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setFilterKind('ALL');
              setSearchQuery('');
              setRequestedPage(1);
            }}
            icon={<RotateCcw className="w-3.5 h-3.5" />}
          >
            Đặt lại bộ lọc
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs">
              <caption className="sr-only">Chi tiết lỗi và cảnh báo nhập dữ liệu</caption>
              <thead>
                <tr className="bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <th scope="col" className="px-3.5 py-2.5">
                    Loại
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Dòng
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Định danh
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Trường
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Mã
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Giá trị
                  </th>
                  <th scope="col" className="px-3.5 py-2.5">
                    Chi tiết
                  </th>
                </tr>
              </thead>
              <tbody>
                {paginatedIssues.map((issue) => (
                  <tr
                    key={issue.key}
                    className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50/70 align-top"
                  >
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      {issue.kind === 'ERROR' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium bg-red-50 text-red-700 border border-red-200">
                          <XCircle className="w-3 h-3" aria-hidden="true" />
                          Lỗi
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium bg-amber-50 text-amber-800 border border-amber-200">
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                          Cảnh báo
                        </span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono font-semibold tabular-nums text-slate-800">
                      {issue.rowNumber}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                      {issue.identifier !== '' ? issue.identifier : '—'}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                      {issue.field !== '' ? issue.field : '—'}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-slate-800 whitespace-nowrap">
                      {issue.code}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-slate-600 max-w-[180px] break-all">
                      {issue.value !== '' ? issue.value : '—'}
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-700 leading-relaxed min-w-[220px]">
                      {issue.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {filteredIssues.length > ISSUES_PAGE_SIZE && (
            <div
              data-testid="issues-pagination"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl border border-slate-200 bg-slate-50/70"
            >
              <p className="text-xs text-slate-600 tabular-nums">
                Hiển thị <span className="font-semibold text-slate-800">{startIndex + 1}</span>–
                <span className="font-semibold text-slate-800">
                  {Math.min(startIndex + ISSUES_PAGE_SIZE, filteredIssues.length)}
                </span>{' '}
                / <span className="font-semibold text-slate-800">{filteredIssues.length}</span> mục
                · Trang <span className="font-semibold text-slate-800">{currentPage}</span> /{' '}
                <span className="font-semibold text-slate-800">{totalPages}</span>
              </p>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => setRequestedPage(currentPage - 1)}
                  icon={<ChevronLeft className="w-3.5 h-3.5" />}
                >
                  Trước
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setRequestedPage(currentPage + 1)}
                  icon={<ChevronRight className="w-3.5 h-3.5" />}
                >
                  Sau
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
