import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Loader2,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { exportEventAttendance, fetchExportClasses, fetchExportDepartments } from '../../api/exports';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { StatusBadge } from '../../components/StatusBadge';
import type { EventAudienceClass, EventSummary, RegistrationStatus } from './types';
import {
  APPROVED_EXPORT_COLUMNS,
  EXPORT_ATTENDANCE_OPTIONS,
  EXPORT_FORMAT_OPTIONS,
  EXPORT_MAX_KEYWORD_LENGTH,
  EXPORT_METHOD_OPTIONS,
  EXPORT_STATUS_OPTIONS,
  describeExportApiError,
  formatRowCountVi,
  summarizeActiveExportFilters,
  triggerExportDownload,
  validateExportFilters,
  type EventAttendanceExportFilters,
  type EventAttendanceExportResult,
  type ExportAttendanceMethod,
  type ExportAttendanceStatus,
  type ExportFormat,
} from './exportUtils';

export interface ExportableEventOption {
  readonly id: string;
  readonly title: string;
  readonly status?: EventSummary['status'];
  readonly registeredCount?: number;
  readonly audienceClasses?: readonly EventAudienceClass[];
}

export interface EventExportModalProps {
  readonly open: boolean;
  readonly events: readonly ExportableEventOption[];
  readonly initialEventId?: string;
  readonly initialFilters?: Partial<EventAttendanceExportFilters>;
  readonly sourceRowCount?: number;
  readonly onClose: () => void;
  readonly onExportSuccess?: (result: EventAttendanceExportResult) => void;
}

interface ExportErrorState {
  readonly message: string;
  readonly code?: string;
}

interface ExportSuccessState {
  readonly result: EventAttendanceExportResult;
  readonly filterSummary: string[];
  readonly matchesInitialSource: boolean;
}

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500';

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (typeof err === 'object' && err !== null && 'name' in err && (err as { name?: string }).name === 'AbortError')
  );
}

function resolveInitialEventId(
  events: readonly ExportableEventOption[],
  initialEventId?: string
): string {
  if (initialEventId && events.some((evt) => evt.id === initialEventId)) {
    return initialEventId;
  }
  return events[0]?.id ?? '';
}

function filtersMatchSource(
  current: EventAttendanceExportFilters,
  initial: Partial<EventAttendanceExportFilters> | undefined,
  currentEventId: string,
  initialEventId?: string
): boolean {
  if (initialEventId && currentEventId !== initialEventId) {
    return false;
  }
  return (
    (current.status ?? '') === (initial?.status ?? '') &&
    (current.attendance ?? '') === (initial?.attendance ?? '') &&
    (current.method ?? '') === (initial?.method ?? '') &&
    (current.classId ?? '') === (initial?.classId ?? '') &&
    (current.departmentId ?? '') === (initial?.departmentId ?? '') &&
    (current.q?.trim() ?? '') === (initial?.q?.trim() ?? '')
  );
}

const EventExportModalDialog: React.FC<Omit<EventExportModalProps, 'open'>> = ({
  events,
  initialEventId,
  initialFilters,
  sourceRowCount,
  onClose,
  onExportSuccess,
}) => {
  const titleId = useId();
  const descriptionId = useId();
  const eventSelectId = useId();
  const formatRadioName = useId();
  const statusId = useId();
  const attendanceId = useId();
  const methodId = useId();
  const classId = useId();
  const departmentSelectId = useId();
  const departmentErrorId = useId();
  const keywordId = useId();
  const keywordErrorId = useId();
  const keywordCountId = useId();

  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [selectedEventId, setSelectedEventId] = useState<string>(() =>
    resolveInitialEventId(events, initialEventId)
  );
  const [format, setFormat] = useState<ExportFormat>(initialFilters?.format ?? 'csv');
  const [status, setStatus] = useState<RegistrationStatus | ''>(initialFilters?.status ?? '');
  const [attendance, setAttendance] = useState<ExportAttendanceStatus | ''>(
    initialFilters?.attendance ?? ''
  );
  const [method, setMethod] = useState<ExportAttendanceMethod | ''>(initialFilters?.method ?? '');
  const [selectedClassId, setSelectedClassId] = useState<string>(initialFilters?.classId ?? '');
  const [departmentId, setDepartmentId] = useState<string>(initialFilters?.departmentId ?? '');
  const [keyword, setKeyword] = useState<string>(initialFilters?.q ?? '');

  const [isExporting, setIsExporting] = useState(false);
  const [cancelledNotice, setCancelledNotice] = useState<string | null>(null);
  const [error, setError] = useState<ExportErrorState | null>(null);
  const [serverFieldErrors, setServerFieldErrors] = useState<Record<string, string>>({});
  const [successState, setSuccessState] = useState<ExportSuccessState | null>(null);

  const classesQuery = useQuery({
    queryKey: ['classes'],
    queryFn: fetchExportClasses,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const departmentsQuery = useQuery({
    queryKey: ['export-departments'],
    queryFn: fetchExportDepartments,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const selectedEvent = useMemo(
    () => events.find((evt) => evt.id === selectedEventId) ?? events[0],
    [events, selectedEventId]
  );

  const classOptions = useMemo(() => {
    const remoteClasses = classesQuery.data;
    if (remoteClasses && remoteClasses.length > 0) {
      return remoteClasses;
    }
    return [...(selectedEvent?.audienceClasses ?? [])];
  }, [classesQuery.data, selectedEvent?.audienceClasses]);

  const departmentOptions = useMemo(
    () => departmentsQuery.data ?? [],
    [departmentsQuery.data]
  );

  const currentFilters: EventAttendanceExportFilters = useMemo(
    () => ({
      format,
      status: status || undefined,
      attendance: attendance || undefined,
      method: method || undefined,
      classId: selectedClassId || undefined,
      departmentId: departmentId.trim() || undefined,
      q: keyword.trim() || undefined,
    }),
    [format, status, attendance, method, selectedClassId, departmentId, keyword]
  );

  const clientFieldErrors = useMemo(() => validateExportFilters(currentFilters), [currentFilters]);
  const mergedFieldErrors = useMemo(
    () => ({ ...serverFieldErrors, ...clientFieldErrors }),
    [serverFieldErrors, clientFieldErrors]
  );
  const keywordError = mergedFieldErrors.q;
  const classError = mergedFieldErrors.classId;
  const departmentError = mergedFieldErrors.departmentId;

  const selectedClassLabel = useMemo(() => {
    if (!selectedClassId) return undefined;
    const matched = classOptions.find((cls) => cls.id === selectedClassId);
    return matched ? `${matched.code} — ${matched.name}` : selectedClassId;
  }, [classOptions, selectedClassId]);

  const selectedDepartmentLabel = useMemo(() => {
    const trimmed = departmentId.trim();
    if (!trimmed) return undefined;
    const matched = departmentOptions.find((dept) => dept.id === trimmed);
    return matched ? `${matched.code} — ${matched.name}` : trimmed;
  }, [departmentId, departmentOptions]);

  const activeFilterSummary = useMemo(
    () => summarizeActiveExportFilters(currentFilters, selectedClassLabel, selectedDepartmentLabel),
    [currentFilters, selectedClassLabel, selectedDepartmentLabel]
  );

  const hasActiveFilters = activeFilterSummary.length > 0;

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();

    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus();
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isExporting) {
        onClose();
        return;
      }

      if (event.key === 'Tab' && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) {
          event.preventDefault();
          panelRef.current.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === panelRef.current)
        ) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExporting, onClose]);

  const clearFeedback = () => {
    setError(null);
    setServerFieldErrors({});
    setCancelledNotice(null);
    setSuccessState(null);
  };

  const handleResetFilters = () => {
    setStatus('');
    setAttendance('');
    setMethod('');
    setSelectedClassId('');
    setDepartmentId('');
    setKeyword('');
    clearFeedback();
  };

  const handleCancelDownload = () => {
    const active = abortControllerRef.current;
    abortControllerRef.current = null;
    active?.abort();
    setIsExporting(false);
    setCancelledNotice('Đã hủy lượt tải xuống báo cáo.');
  };

  const handleExport = async () => {
    if (!selectedEventId || isExporting) {
      return;
    }

    const validationErrors = validateExportFilters(currentFilters);
    if (Object.keys(validationErrors).length > 0) {
      setServerFieldErrors(validationErrors);
      setError({
        message: Object.values(validationErrors)[0] || 'Tham số xuất báo cáo không hợp lệ.',
      });
      return;
    }

    clearFeedback();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsExporting(true);

    try {
      const result = await exportEventAttendance(selectedEventId, currentFilters, {
        signal: controller.signal,
      });
      if (controller.signal.aborted || abortControllerRef.current !== controller) {
        return;
      }

      triggerExportDownload(result.blob, result.filename);
      setSuccessState({
        result,
        filterSummary: activeFilterSummary,
        matchesInitialSource: filtersMatchSource(
          currentFilters,
          initialFilters,
          selectedEventId,
          initialEventId
        ),
      });
      onExportSuccess?.(result);
    } catch (err) {
      if (
        controller.signal.aborted ||
        abortControllerRef.current !== controller ||
        isAbortError(err)
      ) {
        return;
      }
      const mapped = describeExportApiError(err);
      setError({ message: mapped.message, code: mapped.code });
      setServerFieldErrors(mapped.fieldErrors);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsExporting(false);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClick={(event) => {
        if (event.target === event.currentTarget && !isExporting) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-200 focus:outline-none overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-100">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#E5F4FC] text-[#0789B7] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-lg font-bold text-slate-900 leading-snug">
                Xuất báo cáo điểm danh
              </h2>
              <p id={descriptionId} className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Chọn sự kiện, bộ lọc đối soát và định dạng tệp tải xuống từ máy chủ.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            aria-label="Đóng hộp thoại xuất báo cáo"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
          {error && (
            <ErrorBanner
              message={error.message}
              code={error.code}
              onDismiss={() => setError(null)}
            />
          )}

          {events.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              Không có sự kiện nào trong danh sách để xuất báo cáo.
            </div>
          ) : events.length > 1 ? (
            <div>
              <label htmlFor={eventSelectId} className="block text-sm font-medium text-slate-700 mb-1">
                Sự kiện cần xuất
              </label>
              <select
                id={eventSelectId}
                value={selectedEventId}
                disabled={isExporting}
                onChange={(e) => {
                  setSelectedEventId(e.target.value);
                  clearFeedback();
                }}
                className={INPUT_CLASS}
              >
                {events.map((evt) => (
                  <option key={evt.id} value={evt.id}>
                    {evt.title}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500">Sự kiện đang chọn</p>
                <p className="text-sm font-semibold text-slate-900 break-words">
                  {selectedEvent?.title}
                </p>
              </div>
              {selectedEvent?.status && <StatusBadge status={selectedEvent.status} />}
            </div>
          )}

          {/* Format Selection */}
          <fieldset disabled={isExporting}>
            <legend className="block text-sm font-medium text-slate-700 mb-2">
              Định dạng tệp
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {EXPORT_FORMAT_OPTIONS.map((opt) => {
                const selected = format === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[#E5F4FC]/60 border-[#0789B7] text-slate-900'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    } ${isExporting ? 'opacity-60 cursor-not-allowed' : ''}`}
                  >
                    <input
                      type="radio"
                      name={formatRadioName}
                      value={opt.value}
                      checked={selected}
                      onChange={() => {
                        setFormat(opt.value);
                        clearFeedback();
                      }}
                      className="mt-1 text-[#0789B7] focus:ring-[#0789B7]"
                    />
                    <div className="min-w-0">
                      <span className="block text-sm font-semibold">{opt.label}</span>
                      {opt.description && (
                        <span className="block text-xs text-slate-500 mt-0.5 leading-relaxed">
                          {opt.description}
                        </span>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* Filters */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Bộ lọc dữ liệu máy chủ</h3>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isExporting}
                  onClick={handleResetFilters}
                  icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  Đặt lại bộ lọc
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor={statusId} className="block text-xs font-medium text-slate-600 mb-1">
                  Trạng thái đăng ký
                </label>
                <select
                  id={statusId}
                  value={status}
                  disabled={isExporting}
                  onChange={(e) => {
                    setStatus(e.target.value as RegistrationStatus | '');
                    clearFeedback();
                  }}
                  className={INPUT_CLASS}
                >
                  <option value="">Tất cả trạng thái (gồm Đã hủy &amp; Vắng mặt)</option>
                  {EXPORT_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1">
                  Để trống để xuất lần đăng ký mới nhất của mọi sinh viên trong sự kiện.
                </p>
              </div>

              <div>
                <label htmlFor={attendanceId} className="block text-xs font-medium text-slate-600 mb-1">
                  Trạng thái điểm danh
                </label>
                <select
                  id={attendanceId}
                  value={attendance}
                  disabled={isExporting}
                  onChange={(e) => {
                    setAttendance(e.target.value as ExportAttendanceStatus | '');
                    clearFeedback();
                  }}
                  className={INPUT_CLASS}
                >
                  <option value="">Tất cả trạng thái</option>
                  {EXPORT_ATTENDANCE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={methodId} className="block text-xs font-medium text-slate-600 mb-1">
                  Phương thức điểm danh
                </label>
                <select
                  id={methodId}
                  value={method}
                  disabled={isExporting}
                  onChange={(e) => {
                    setMethod(e.target.value as ExportAttendanceMethod | '');
                    clearFeedback();
                  }}
                  className={INPUT_CLASS}
                >
                  <option value="">Tất cả phương thức</option>
                  {EXPORT_METHOD_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={classId} className="block text-xs font-medium text-slate-600 mb-1">
                  Lớp sinh hoạt
                </label>
                <select
                  id={classId}
                  value={selectedClassId}
                  disabled={isExporting}
                  aria-invalid={Boolean(classError)}
                  onChange={(e) => {
                    setSelectedClassId(e.target.value);
                    clearFeedback();
                  }}
                  className={INPUT_CLASS}
                >
                  <option value="">Tất cả các lớp</option>
                  {classOptions.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.code} — {cls.name}
                    </option>
                  ))}
                </select>
                {classError && (
                  <p className="text-xs font-medium text-red-600 mt-1">{classError}</p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor={departmentSelectId}
                  className="block text-xs font-medium text-slate-600 mb-1"
                >
                  Khoa / Đơn vị
                </label>
                <select
                  id={departmentSelectId}
                  value={departmentId}
                  disabled={isExporting}
                  aria-invalid={Boolean(departmentError)}
                  aria-describedby={departmentError ? departmentErrorId : undefined}
                  onChange={(e) => {
                    setDepartmentId(e.target.value);
                    clearFeedback();
                  }}
                  className={INPUT_CLASS}
                >
                  <option value="">Tất cả các khoa</option>
                  {departmentOptions.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.code} — {dept.name}
                    </option>
                  ))}
                </select>
                {departmentError && (
                  <p id={departmentErrorId} className="text-xs font-medium text-red-600 mt-1">
                    {departmentError}
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor={keywordId} className="block text-xs font-medium text-slate-600 mb-1">
                  Tìm theo MSSV hoặc họ tên
                </label>
                <input
                  id={keywordId}
                  type="search"
                  value={keyword}
                  disabled={isExporting}
                  placeholder="Nhập tiền tố MSSV hoặc một phần họ tên..."
                  aria-invalid={Boolean(keywordError)}
                  aria-describedby={keywordError ? keywordErrorId : keywordCountId}
                  onChange={(e) => {
                    setKeyword(e.target.value);
                    if (serverFieldErrors.q || error || successState || cancelledNotice) {
                      clearFeedback();
                    }
                  }}
                  className={`${INPUT_CLASS} ${
                    keywordError
                      ? 'border-red-400 focus:border-red-500 focus:ring-red-200 bg-red-50/30'
                      : ''
                  }`}
                />
                <div className="flex items-start justify-between gap-2 mt-1">
                  {keywordError ? (
                    <p
                      id={keywordErrorId}
                      className="text-xs font-medium text-red-600"
                    >
                      {keywordError}
                    </p>
                  ) : (
                    <span className="text-[11px] text-slate-500">
                      Khớp tiền tố MSSV hoặc họ tên không phân biệt hoa thường.
                    </span>
                  )}
                  <span
                    id={keywordCountId}
                    className={`text-xs shrink-0 tabular-nums ${
                      keyword.trim().length > EXPORT_MAX_KEYWORD_LENGTH
                        ? 'text-red-600 font-semibold'
                        : 'text-slate-500'
                    }`}
                  >
                    {keyword.trim().length}/{EXPORT_MAX_KEYWORD_LENGTH}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Active Filters Pills */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-medium text-slate-600">Phạm vi xuất:</span>
            {activeFilterSummary.length > 0 ? (
              activeFilterSummary.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 font-medium break-words"
                >
                  {item}
                </span>
              ))
            ) : (
              <span className="text-slate-500">Toàn bộ bản ghi của sự kiện (không lọc thêm)</span>
            )}
          </div>

          {/* Scope & Security Notice */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-slate-800">
              <ShieldCheck className="w-4 h-4 text-[#0789B7] shrink-0" aria-hidden="true" />
              <span>Dữ liệu được phê duyệt &amp; an toàn thông tin</span>
            </div>
            <p className="leading-relaxed">
              Tệp xuất gồm đúng <strong>{APPROVED_EXPORT_COLUMNS.length} cột</strong> ({APPROVED_EXPORT_COLUMNS.slice(0, 6).join(', ')}, …, {APPROVED_EXPORT_COLUMNS[APPROVED_EXPORT_COLUMNS.length - 1]}) theo múi giờ <strong>GMT+7</strong>, tự động chống Formula Injection.
            </p>
            <p className="leading-relaxed text-slate-500">
              Không bao gồm email cá nhân, CCCD, ngày sinh, tọa độ GPS, hay ảnh/URL minh chứng ngoài quyền.
            </p>
          </div>

          {/* In-progress Banner */}
          {isExporting && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-blue-200 bg-blue-50 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-blue-900"
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" aria-hidden="true" />
                <span>
                  Đang tạo và tải báo cáo từ máy chủ… Tập dữ liệu lớn (tối đa 50.000 dòng) có thể mất vài giây.
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCancelDownload}
              >
                Hủy tải xuống
              </Button>
            </div>
          )}

          {/* Cancelled Banner */}
          {!isExporting && cancelledNotice && (
            <div
              role="status"
              className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-center gap-2.5 text-xs sm:text-sm text-slate-700"
            >
              <Info className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
              <span>{cancelledNotice}</span>
            </div>
          )}

          {/* Post-Export Reconciliation Banner */}
          {!isExporting && successState && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-xl border p-3.5 text-xs sm:text-sm space-y-1 ${
                successState.result.rowCount === 0
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {successState.result.rowCount === 0 ? (
                  <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  {successState.result.rowCount === 0 ? (
                    <p className="font-medium break-words">
                      Tập dữ liệu rỗng (<strong>0 dòng</strong> khớp bộ lọc). Đã tải xuống tệp{' '}
                      <span className="font-mono break-all">{successState.result.filename}</span> chỉ gồm dòng tiêu đề 15 cột.
                    </p>
                  ) : successState.result.rowCount !== null ? (
                    <p className="font-medium break-words">
                      Đã xuất <strong>{formatRowCountVi(successState.result.rowCount)} dòng</strong> dữ liệu →{' '}
                      <span className="font-mono break-all">{successState.result.filename}</span>.
                    </p>
                  ) : (
                    <p className="font-medium break-words">
                      Đã tải xuống tệp{' '}
                      <span className="font-mono break-all">{successState.result.filename}</span>.
                    </p>
                  )}

                  {sourceRowCount !== undefined &&
                    successState.matchesInitialSource &&
                    successState.result.rowCount !== null && (
                      <p className="text-xs opacity-90">
                        {successState.result.rowCount === sourceRowCount
                          ? `Đối chiếu khớp với danh sách nguồn (${formatRowCountVi(sourceRowCount)} dòng).`
                          : `Số dòng xuất (${formatRowCountVi(successState.result.rowCount)}) khác với danh sách nguồn đang hiển thị (${formatRowCountVi(sourceRowCount)}) — dữ liệu máy chủ có thể vừa thay đổi.`}
                      </p>
                    )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 flex flex-wrap items-center justify-end gap-3 px-4 sm:px-6 py-4 border-t border-slate-100 bg-white">
          <Button
            type="button"
            variant="outline"
            disabled={isExporting}
            onClick={onClose}
          >
            Đóng
          </Button>
          <Button
            type="button"
            variant="primary"
            loading={isExporting}
            disabled={!selectedEventId || isExporting}
            onClick={handleExport}
            icon={<Download className="w-4 h-4" aria-hidden="true" />}
          >
            {isExporting ? 'Đang xuất báo cáo...' : 'Tải xuống báo cáo'}
          </Button>
        </div>
      </div>
    </div>
  );
};

export const EventExportModal: React.FC<EventExportModalProps> = (props) => {
  if (!props.open) {
    return null;
  }
  return <EventExportModalDialog {...props} />;
};
