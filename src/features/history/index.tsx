import React, { useState, useEffect, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchHistory, fetchAllHistory, cancelRegistration } from '../../api/events';
import type { HistoryFilterParams, HistoryItem } from '../events/types';
import { StatusBadge } from '../../components/StatusBadge';
import { EmptyState } from '../../components/EmptyState';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { Link } from 'react-router-dom';
import { formatDateTime } from '../../lib/time';
import { useNow } from '../../lib/useNow';
import { AppealModal } from '../appeal/AppealModal';
import { canOpenNewAppeal } from '../appeal/appealRules';
import { evaluateCancelEligibility, mapCancelError } from '../registration/cancelRules';
import { CancelRegistrationDialog } from '../registration/CancelRegistrationDialog';
import { MyEvidenceDialog } from './MyEvidenceDialog';
import { StudentRestrictionBanner } from '../restrictions/StudentRestrictionBanner';
import {
  History,
  Award,
  CheckCircle2,
  Calendar,
  MapPin,
  Compass,
  Filter,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  RefreshCw,
  MessageSquareWarning,
  X,
  Image as ImageIcon,
} from 'lucide-react';

const ATTENDANCE_METHOD_LABELS: Record<HistoryItem['method'], string> = {
  DYNAMIC_QR: 'QR động',
  GPS: 'GPS',
  EVIDENCE: 'Minh chứng',
  OFFLINE_QR: 'QR ngoại tuyến',
  OFFLINE_GPS: 'GPS ngoại tuyến',
  PROXY_EVIDENCE: 'Điểm danh thay (minh chứng)',
};

const EVIDENCE_STATUS_LABELS: Record<NonNullable<HistoryItem['evidenceStatus']>, string> = {
  PENDING: 'Minh chứng đang chờ duyệt',
  ACCEPTED: 'Minh chứng đã được duyệt',
  REJECTED: 'Minh chứng bị từ chối',
};

const APPEAL_STATUS_LABELS: Record<NonNullable<HistoryItem['appealStatus']>, string> = {
  PENDING: 'đang xử lý',
  ACCEPTED: 'được chấp nhận',
  REJECTED: 'bị bác',
  EXPIRED: 'hết hạn',
};

const STATUS_TONE: Record<'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED', string> = {
  PENDING: 'bg-sky-50 text-sky-800 border-sky-200',
  ACCEPTED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  REJECTED: 'bg-red-50 text-red-800 border-red-200',
  EXPIRED: 'bg-slate-100 text-slate-700 border-slate-300',
};

/**
 * KPI tổng quan (QE-153):
 * - "Đã đăng ký": không đếm các đăng ký đã CANCELLED.
 * - "Đã điểm danh" / điểm: chỉ tính ACCEPTED (PENDING/REJECTED không được coi là đã điểm danh).
 */
export function computeHistoryKpis(items: HistoryItem[]) {
  const accepted = items.filter((item) => item.attendanceStatus === 'ACCEPTED');
  return {
    totalRegistered: items.filter((item) => item.registrationStatus !== 'CANCELLED').length,
    totalAttended: accepted.length,
    totalPoints: accepted.reduce((sum, item) => sum + (item.activityPoints || 0), 0),
  };
}

export const HistoryPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [attendanceStatus, setAttendanceStatus] = useState<string>('ALL');
  const [upcoming, setUpcoming] = useState<string>('ALL');
  const [academicYear, setAcademicYear] = useState<string>('');
  const [debouncedYear, setDebouncedYear] = useState<string>('');
  const [semester, setSemester] = useState<string>('ALL');
  const [activityType, setActivityType] = useState<string>('');
  const [debouncedActivityType, setDebouncedActivityType] = useState<string>('');
  const [page, setPage] = useState<number>(0);
  const [appealItem, setAppealItem] = useState<HistoryItem | null>(null);
  const [cancelTarget, setCancelTarget] = useState<HistoryItem | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelErrorCode, setCancelErrorCode] = useState<string | undefined>(undefined);
  const [cancelSuccess, setCancelSuccess] = useState<string | null>(null);
  const [serverBlockedEventIds, setServerBlockedEventIds] = useState<Record<string, boolean>>({});
  const [evidenceItem, setEvidenceItem] = useState<HistoryItem | null>(null);
  // Ổn định tham chiếu để listener Escape trong MyEvidenceDialog không bị gắn lại mỗi lần render
  const closeEvidenceDialog = useCallback(() => setEvidenceItem(null), []);
  const nowMs = useNow(15_000);

  // Debounce academicYear and activityType inputs (~350ms) to avoid firing API requests on every keystroke
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedYear(academicYear);
      setDebouncedActivityType(activityType);
      setPage(0);
    }, 350);
    return () => clearTimeout(timer);
  }, [academicYear, activityType]);

  const queryParams: HistoryFilterParams = {
    page,
    size: 20,
    attendanceStatus: attendanceStatus !== 'ALL' ? attendanceStatus : undefined,
    upcoming: upcoming === 'true' ? true : upcoming === 'false' ? false : undefined,
    academicYear: debouncedYear.trim() || undefined,
    semester: debouncedYear.trim() && semester !== 'ALL' ? Number(semester) : undefined,
    activityType: debouncedActivityType.trim() || undefined,
  };

  // Query cho danh sách lịch sử theo bộ lọc và phân trang
  const {
    data: pageData,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['history', queryParams],
    queryFn: () => fetchHistory(queryParams),
  });

  // Query cho tổng quan KPI tích lũy (không bị phụ thuộc vào bộ lọc trang hiện tại).
  // Đặt dưới tiền tố ['history'] để invalidateQueries({ queryKey: ['history'] }) sau khi
  // đăng ký / điểm danh cũng làm mới KPI. Tải toàn bộ theo từng trang, không cắt cứng (QE-153).
  const {
    data: summaryItems,
    refetch: refetchSummary,
  } = useQuery({
    queryKey: ['history', 'summary'],
    queryFn: () => fetchAllHistory(),
    staleTime: 30000,
  });

  const historyItems = pageData?.content ?? [];
  const totalElements = pageData?.totalElements ?? historyItems.length;
  const totalPages = pageData?.totalPages ?? 0;

  // Dữ liệu KPI tích lũy toàn bộ (khi chưa tải xong KPI thì tạm tính trên trang hiện tại)
  const { totalRegistered, totalAttended, totalPoints } = computeHistoryKpis(summaryItems ?? historyItems);

  const isYearEntered = Boolean(academicYear.trim());

  const hasActiveFilters =
    attendanceStatus !== 'ALL' ||
    upcoming !== 'ALL' ||
    Boolean(academicYear.trim()) ||
    semester !== 'ALL' ||
    Boolean(activityType.trim());

  const handleResetFilters = () => {
    setAttendanceStatus('ALL');
    setUpcoming('ALL');
    setAcademicYear('');
    setDebouncedYear('');
    setSemester('ALL');
    setActivityType('');
    setDebouncedActivityType('');
    setPage(0);
  };

  const handleYearChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setAcademicYear(val);
    if (!val.trim()) {
      setSemester('ALL');
    }
  };

  const handleFilterChange = (setter: (val: string) => void) => (
    e: React.ChangeEvent<HTMLSelectElement | HTMLInputElement>
  ) => {
    setter(e.target.value);
    setPage(0);
  };

  const handleRetry = () => {
    refetch();
    refetchSummary();
  };

  const invalidateRegistrationQueries = (eventId: string) => {
    const keys = [
      ['history'],
      ['events'],
      ['event', eventId],
      ['my-registration', eventId],
      ['my-attendance', eventId],
    ];
    for (const queryKey of keys) {
      queryClient.invalidateQueries({ queryKey });
    }
  };

  const cancelMutation = useMutation({
    mutationFn: ({ eventId }: { eventId: string; registrationStatus: 'REGISTERED' | 'WAITING_LIST' }) =>
      cancelRegistration(eventId),
    onSuccess: (_data, variables) => {
      setCancelTarget(null);
      setCancelError(null);
      setCancelErrorCode(undefined);
      setCancelSuccess(
        variables.registrationStatus === 'WAITING_LIST'
          ? 'Đã rời danh sách chờ thành công.'
          : 'Đã hủy đăng ký thành công.'
      );
      invalidateRegistrationQueries(variables.eventId);
    },
    onError: (err, variables) => {
      setCancelTarget(null);
      setCancelSuccess(null);
      const mapped = mapCancelError(err);
      setCancelError(mapped.message);
      setCancelErrorCode(mapped.code);
      if (mapped.isCutoffError) {
        setServerBlockedEventIds((prev) => ({ ...prev, [variables.eventId]: true }));
      }
      if (mapped.shouldRefetch) {
        invalidateRegistrationQueries(variables.eventId);
      }
    },
  });

  const cancelTargetEligibility = cancelTarget
    ? evaluateCancelEligibility({
        status: cancelTarget.registrationStatus,
        startAt: cancelTarget.startAt,
        attendanceStatus: cancelTarget.attendanceStatus,
        nowMs,
        serverCutoffBlocked: Boolean(serverBlockedEventIds[cancelTarget.eventId]),
      })
    : null;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Lịch sử sự kiện & Điểm rèn luyện</h1>
        <p className="text-sm text-slate-500 mt-1">
          Theo dõi các sự kiện bạn đã tham gia và điểm rèn luyện tích lũy.
        </p>
      </div>

      <StudentRestrictionBanner enabled={true} context="history" className="mb-6" />

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <History className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">Đã đăng ký</p>
            <p className="text-2xl font-bold text-slate-900 mt-0.5">{totalRegistered}</p>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">Đã điểm danh</p>
            <p className="text-2xl font-bold text-teal-700 mt-0.5">{totalAttended}</p>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Award className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">Điểm tích lũy</p>
            <p className="text-2xl font-bold text-amber-700 mt-0.5">+{totalPoints} đ</p>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 mb-6 shadow-xs">
        <div className="flex items-center gap-2 mb-3 text-xs font-semibold uppercase tracking-wider text-slate-600">
          <Filter className="w-3.5 h-3.5" />
          <span>Bộ lọc nâng cao</span>
          {hasActiveFilters && (
            <button
              onClick={handleResetFilters}
              className="ml-auto inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-medium cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Đặt lại
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label htmlFor="filter-attendance" className="block text-xs font-medium text-slate-600 mb-1">
              Trạng thái điểm danh
            </label>
            <select
              id="filter-attendance"
              value={attendanceStatus}
              onChange={handleFilterChange(setAttendanceStatus)}
              className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 cursor-pointer"
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="ACCEPTED">Đã điểm danh</option>
              <option value="PENDING">Chờ duyệt</option>
              <option value="REJECTED">Bị từ chối</option>
              <option value="NOT_CHECKED_IN">Chưa điểm danh</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-upcoming" className="block text-xs font-medium text-slate-600 mb-1">
              Thời gian sự kiện
            </label>
            <select
              id="filter-upcoming"
              value={upcoming}
              onChange={handleFilterChange(setUpcoming)}
              className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 cursor-pointer"
            >
              <option value="ALL">Tất cả thời gian</option>
              <option value="true">Sắp diễn ra</option>
              <option value="false">Đã kết thúc</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-year" className="block text-xs font-medium text-slate-600 mb-1">
              Năm học
            </label>
            <input
              id="filter-year"
              type="text"
              placeholder="VD: 2026-2027"
              value={academicYear}
              onChange={handleYearChange}
              className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="filter-semester" className="block text-xs font-medium text-slate-600">
                Học kỳ
              </label>
              {!isYearEntered && (
                <span className="text-[10px] text-amber-600 font-normal">Cần nhập năm học</span>
              )}
            </div>
            <select
              id="filter-semester"
              value={semester}
              disabled={!isYearEntered}
              onChange={handleFilterChange(setSemester)}
              title={!isYearEntered ? 'Vui lòng nhập năm học trước khi chọn học kỳ' : ''}
              className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 cursor-pointer"
            >
              <option value="ALL">Tất cả học kỳ</option>
              <option value="1">Học kỳ 1</option>
              <option value="2">Học kỳ 2</option>
              <option value="3">Học kỳ 3 (Hè)</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-activity" className="block text-xs font-medium text-slate-600 mb-1">
              Loại hoạt động
            </label>
            <input
              id="filter-activity"
              type="text"
              placeholder="VD: Hội thảo, Tình nguyện..."
              value={activityType}
              onChange={handleFilterChange(setActivityType)}
              className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>
        </div>
      </div>

      {/* Content */}
      {cancelError && (
        <ErrorBanner
          message={cancelError}
          code={cancelErrorCode}
          onDismiss={() => {
            setCancelError(null);
            setCancelErrorCode(undefined);
          }}
          className="mb-4"
        />
      )}

      {cancelSuccess && (
        <div
          role="status"
          className="mb-4 flex items-start gap-3 p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800"
        >
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="flex-1 text-sm font-medium text-emerald-900">{cancelSuccess}</p>
          <button
            type="button"
            onClick={() => setCancelSuccess(null)}
            className="text-emerald-600 hover:text-emerald-800 p-1 rounded-md hover:bg-emerald-100 transition-colors cursor-pointer"
            aria-label="Đóng thông báo thành công"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-500 text-sm">
          Đang tải lịch sử tham gia sự kiện...
        </div>
      ) : error ? (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-2xl p-6 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
          <div className="space-y-1">
            <p className="font-semibold text-red-800">Không thể tải dữ liệu lịch sử sự kiện</p>
            <p className="text-xs text-red-600">Đã xảy ra lỗi khi kết nối đến máy chủ. Vui lòng thử lại sau.</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRetry}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
            className="shrink-0 bg-white border-red-300 text-red-700 hover:bg-red-100 hover:text-red-900 cursor-pointer"
          >
            Thử lại
          </Button>
        </div>
      ) : historyItems && historyItems.length > 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="divide-y divide-slate-100">
            {historyItems.map((item) => {
              const eligibility = evaluateCancelEligibility({
                status: item.registrationStatus,
                startAt: item.startAt,
                attendanceStatus: item.attendanceStatus,
                nowMs,
                serverCutoffBlocked: Boolean(serverBlockedEventIds[item.eventId]),
              });

              return (
              <div key={item.eventId} className="p-5 sm:p-6 hover:bg-slate-50/60 transition-colors">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <Link
                      to={`/events/${item.eventId}`}
                      className="text-base font-semibold text-slate-900 hover:text-blue-600 transition-colors"
                    >
                      {item.title}
                    </Link>

                    {/* REQ-REV-008: trạng thái đăng ký và trạng thái điểm danh hiển thị riêng biệt */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
                      <span className="flex items-center gap-1.5">
                        <span>Đăng ký:</span>
                        <StatusBadge status={item.registrationStatus} />
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span>Điểm danh:</span>
                        <StatusBadge status={item.attendanceStatus} />
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {formatDateTime(item.startAt)}
                      </span>
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {item.location}
                      </span>
                      <span>Đăng ký lúc: {formatDateTime(item.registeredAt)}</span>
                      {/* REQ-REV-009: phương thức + thời điểm ghi nhận; chỉ hiện khi đã có điểm danh
                          (BE hiện trả method mặc định cho dòng chưa điểm danh). */}
                      {item.attendanceStatus === 'ACCEPTED' && item.attendanceAt && (
                        <span className="text-emerald-700 font-medium">
                          Điểm danh lúc: {formatDateTime(item.attendanceAt)} ·{' '}
                          {ATTENDANCE_METHOD_LABELS[item.method] ?? item.method}
                        </span>
                      )}
                      {/* PENDING/REJECTED: hiện thời điểm nộp nhưng KHÔNG dùng màu/nhãn "đã điểm danh" */}
                      {(item.attendanceStatus === 'PENDING' || item.attendanceStatus === 'REJECTED') &&
                        item.attendanceAt && (
                          <span>
                            Ghi nhận lúc: {formatDateTime(item.attendanceAt)} ·{' '}
                            {ATTENDANCE_METHOD_LABELS[item.method] ?? item.method}
                          </span>
                        )}
                    </div>

                    {/* QE-153: trạng thái minh chứng & khiếu nại (REQ-REV-009, REQ-REV-013) */}
                    {(item.evidenceStatus || item.appealStatus) && (
                      <div className="flex flex-wrap items-start gap-2 text-xs">
                        {item.evidenceStatus && (
                          <span
                            data-testid="evidence-status"
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full border font-medium ${STATUS_TONE[item.evidenceStatus]}`}
                          >
                            {EVIDENCE_STATUS_LABELS[item.evidenceStatus]}
                          </span>
                        )}
                        {item.appealStatus && (
                          <span
                            data-testid="appeal-status"
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full border font-medium ${STATUS_TONE[item.appealStatus]}`}
                          >
                            Khiếu nại{item.appealRound ? ` vòng ${item.appealRound}` : ''}:{' '}
                            {APPEAL_STATUS_LABELS[item.appealStatus]}
                          </span>
                        )}
                      </div>
                    )}
                    {item.evidenceStatus === 'REJECTED' && item.evidenceRejectionReason && (
                      <p className="text-xs text-red-700 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
                        Lý do từ chối: {item.evidenceRejectionReason}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                    {item.attendanceStatus === 'ACCEPTED' ? (
                      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                        <Award className="w-3.5 h-3.5 text-amber-600" />
                        +{item.activityPoints} điểm ({item.activityType})
                      </span>
                    ) : (
                      // Chưa điểm danh hợp lệ thì không trình bày như điểm đã đạt được.
                      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-slate-50 text-slate-600 border border-slate-200">
                        <Award className="w-3.5 h-3.5 text-slate-400" />
                        {item.activityPoints} điểm ({item.activityType})
                      </span>
                    )}

                    {/* QE-40: Hủy đăng ký / rời danh sách chờ */}
                    {eligibility.showCancelAction && eligibility.canCancel && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setCancelError(null);
                          setCancelErrorCode(undefined);
                          setCancelTarget(item);
                        }}
                        className="border-red-200 text-red-700 hover:bg-red-50"
                      >
                        Hủy đăng ký
                      </Button>
                    )}
                    {eligibility.showCancelAction && !eligibility.canCancel && eligibility.isCutoffPassed && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled
                          className="border-red-200 text-red-700"
                        >
                          Hủy đăng ký
                        </Button>
                        <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
                          Đã quá mốc hủy 12h ({formatDateTime(eligibility.cutoffAt)})
                        </span>
                      </div>
                    )}

                    {/* QE-162: SV xem ảnh minh chứng của chính mình qua API proxy bảo mật */}
                    {item.evidenceId && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setEvidenceItem(item)}
                        icon={<ImageIcon className="w-3.5 h-3.5" />}
                      >
                        Xem minh chứng
                      </Button>
                    )}

                    {/* QE-156: khiếu nại vòng 1 / xem tiến trình & phúc khảo vòng 2 */}
                    {item.appealStatus ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setAppealItem(item)}
                        icon={<MessageSquareWarning className="w-3.5 h-3.5" />}
                      >
                        Xem khiếu nại
                      </Button>
                    ) : (
                      canOpenNewAppeal(item, nowMs) && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setAppealItem(item)}
                          icon={<MessageSquareWarning className="w-3.5 h-3.5" />}
                        >
                          Gửi khiếu nại
                        </Button>
                      )
                    )}

                    <Link to={`/events/${item.eventId}`}>
                      <Button variant="ghost" size="sm">
                        Xem chi tiết
                      </Button>
                    </Link>
                  </div>
                </div>
              </div>
              );
            })}
          </div>

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div className="px-6 py-4 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-4">
              <p className="text-xs text-slate-500">
                Trang <span className="font-semibold text-slate-700">{page + 1}</span> /{' '}
                <span className="font-semibold text-slate-700">{totalPages}</span> ({totalElements} sự kiện)
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === 0}
                  onClick={() => setPage((prev) => Math.max(0, prev - 1))}
                  icon={<ChevronLeft className="w-3.5 h-3.5" />}
                >
                  Trước
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages - 1}
                  onClick={() => setPage((prev) => prev + 1)}
                  icon={<ChevronRight className="w-3.5 h-3.5" />}
                >
                  Sau
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : hasActiveFilters ? (
        <EmptyState
          icon={<Filter className="w-6 h-6" />}
          title="Không tìm thấy lịch sử phù hợp"
          description="Không có sự kiện nào khớp với các tiêu chí bộ lọc đã chọn. Bạn có thể đặt lại bộ lọc để xem toàn bộ."
          action={
            <Button variant="secondary" onClick={handleResetFilters}>
              Đặt lại bộ lọc
            </Button>
          }
        />
      ) : (
        <EmptyState
          icon={<Compass className="w-6 h-6" />}
          title="Bạn chưa có lịch sử sự kiện nào"
          description="Hãy khám phá các sự kiện đang mở dành cho lớp của bạn và đăng ký tham gia ngay nhé!"
          action={
            <Link to="/events">
              <Button variant="primary">Khám phá sự kiện</Button>
            </Link>
          }
        />
      )}

      {appealItem && <AppealModal item={appealItem} onClose={() => setAppealItem(null)} />}
      {evidenceItem?.evidenceId && (
        <MyEvidenceDialog
          evidenceId={evidenceItem.evidenceId}
          eventTitle={evidenceItem.title}
          evidenceStatus={evidenceItem.evidenceStatus}
          rejectionReason={evidenceItem.evidenceRejectionReason}
          onClose={closeEvidenceDialog}
        />
      )}

      <CancelRegistrationDialog
        open={Boolean(cancelTarget)}
        eventTitle={cancelTarget?.title}
        registrationStatus={
          cancelTarget?.registrationStatus === 'WAITING_LIST' ? 'WAITING_LIST' : 'REGISTERED'
        }
        cutoffAt={cancelTargetEligibility?.cutoffAt}
        loading={cancelMutation.isPending}
        onConfirm={() => {
          if (!cancelTarget || cancelMutation.isPending) return;
          cancelMutation.mutate({
            eventId: cancelTarget.eventId,
            registrationStatus:
              cancelTarget.registrationStatus === 'WAITING_LIST' ? 'WAITING_LIST' : 'REGISTERED',
          });
        }}
        onCancel={() => {
          if (!cancelMutation.isPending) {
            setCancelTarget(null);
          }
        }}
      />
    </div>
  );
};
