import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  History,
  MessageSquareWarning,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  X,
} from 'lucide-react';
import { ApiErrorException } from '../../api/client';
import { fetchOwnerRestrictions, liftRestriction } from '../../api/restrictions';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState } from '../../components/EmptyState';
import { ErrorBanner } from '../../components/ErrorBanner';
import { formatDateTime } from '../../lib/time';
import { RestrictionStatusBadge } from './RestrictionStatusBadge';
import {
  LIFT_REASON_MAX_LENGTH,
  mapLiftRestrictionError,
  validateLiftReason,
  validateRestrictionId,
} from './restrictionRules';
import type {
  OwnerRestrictionItem,
  OwnerRestrictionStatusFilter,
  StudentRestrictionDto,
} from './types';

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 250;

const STATUS_TABS: ReadonlyArray<{ value: OwnerRestrictionStatusFilter; label: string }> = [
  { value: 'ACTIVE_OR_PAUSED', label: 'Đang hiệu lực & tạm dừng' },
  { value: 'ALL', label: 'Tất cả' },
  { value: 'ACTIVE', label: 'Đang bị hạn chế' },
  { value: 'PAUSED', label: 'Đang tạm dừng' },
  { value: 'LIFTED', label: 'Đã gỡ chế tài' },
  { value: 'EXPIRED', label: 'Đã hết hạn' },
];

function isLiftableStatus(status: OwnerRestrictionItem['status']): boolean {
  return status === 'ACTIVE' || status === 'PAUSED';
}

/**
 * O-08 / UC014 (QE-14 / QE-226): Giao diện dành riêng cho EVENT_OWNER tra cứu và gỡ thủ công
 * chế tài hạn chế đăng ký 07 ngày phát sinh từ các sự kiện thuộc đơn vị mình.
 */
export const OwnerRestrictionLiftPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const reasonTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const initialQueryId = searchParams.get('id')?.trim() ?? '';

  const [statusFilter, setStatusFilter] = useState<OwnerRestrictionStatusFilter>('ACTIVE_OR_PAUSED');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(0);

  const [selectedRestriction, setSelectedRestriction] = useState<OwnerRestrictionItem | null>(null);
  const [manualOpen, setManualOpen] = useState(() => Boolean(initialQueryId));
  const [restrictionId, setRestrictionId] = useState(() => initialQueryId);
  const [reason, setReason] = useState('');
  const [restrictionIdError, setRestrictionIdError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitErrorCode, setSubmitErrorCode] = useState<string | undefined>(undefined);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [liftedResults, setLiftedResults] = useState<StudentRestrictionDto[]>([]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
      setPage(0);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const effectiveQuery = searchInput.trim() ? debouncedQuery : '';

  const restrictionsQuery = useQuery({
    queryKey: ['owner-restrictions', statusFilter, effectiveQuery, page],
    queryFn: () =>
      fetchOwnerRestrictions({
        status: statusFilter,
        q: effectiveQuery || undefined,
        page,
        size: PAGE_SIZE,
      }),
  });

  const liftMutation = useMutation({
    mutationFn: (vars: { id: string; reason: string }) =>
      liftRestriction(vars.id, { reason: vars.reason }),
    onSuccess: (dto) => {
      setConfirmOpen(false);
      setSubmitError(null);
      setSubmitErrorCode(undefined);
      setRestrictionIdError(null);
      setReasonError(null);
      setSelectedRestriction(null);
      setRestrictionId('');
      setReason('');
      if (searchParams.has('id')) {
        setSearchParams({}, { replace: true });
      }
      setLiftedResults((prev) => [dto, ...prev]);
      void queryClient.invalidateQueries({ queryKey: ['owner-restrictions'] });
      void queryClient.invalidateQueries({ queryKey: ['review-appeals'] });
      void queryClient.invalidateQueries({ queryKey: ['my-restrictions'] });
    },
    onError: (err) => {
      setConfirmOpen(false);
      const mapped = mapLiftRestrictionError(err);
      if (mapped.reasonFieldError) {
        setReasonError(mapped.reasonFieldError);
        setSubmitError(null);
        setSubmitErrorCode(undefined);
        return;
      }
      setSubmitError(mapped.message);
      setSubmitErrorCode(mapped.code);
    },
  });

  const handleSelectRestriction = (item: OwnerRestrictionItem) => {
    setSelectedRestriction(item);
    setRestrictionId(item.id);
    setRestrictionIdError(null);
    setReasonError(null);
    setSubmitError(null);
    setSubmitErrorCode(undefined);
    setTimeout(() => {
      reasonTextareaRef.current?.focus();
    }, 0);
  };

  const handleClearSelection = () => {
    setSelectedRestriction(null);
    setRestrictionId('');
    setReason('');
    setRestrictionIdError(null);
    setReasonError(null);
    setSubmitError(null);
    setSubmitErrorCode(undefined);
  };

  const handleToggleManual = () => {
    setManualOpen((prev) => {
      const next = !prev;
      if (next && selectedRestriction) {
        setSelectedRestriction(null);
      }
      return next;
    });
    setRestrictionIdError(null);
  };

  const handleStatusTabChange = (nextStatus: OwnerRestrictionStatusFilter) => {
    setStatusFilter(nextStatus);
    setPage(0);
  };

  const handleResetFilters = () => {
    setStatusFilter('ACTIVE_OR_PAUSED');
    setSearchInput('');
    setDebouncedQuery('');
    setPage(0);
  };

  const handleRequestLift = (event: React.FormEvent) => {
    event.preventDefault();
    const idErr = validateRestrictionId(restrictionId);
    const reasonErr = validateLiftReason(reason);
    setRestrictionIdError(idErr);
    setReasonError(reasonErr);
    setSubmitError(null);
    setSubmitErrorCode(undefined);
    if (idErr || reasonErr) {
      return;
    }
    setConfirmOpen(true);
  };

  const items = restrictionsQuery.data?.content ?? [];
  const totalElements = restrictionsQuery.data?.totalElements ?? 0;
  const totalPages = restrictionsQuery.data?.totalPages ?? 0;
  const listErrorMessage =
    restrictionsQuery.error instanceof ApiErrorException
      ? restrictionsQuery.error.apiError.message
      : restrictionsQuery.error
        ? 'Không thể tải danh sách chế tài. Vui lòng thử lại.'
        : null;
  const listErrorCode =
    restrictionsQuery.error instanceof ApiErrorException
      ? restrictionsQuery.error.apiError.code
      : undefined;

  const trimmedId = restrictionId.trim();
  const trimmedReason = reason.trim();
  const latestResult = liftedResults[0] ?? null;
  const previousResults = liftedResults.slice(1);
  const showLiftForm = selectedRestriction !== null || manualOpen;
  const hasNonDefaultFilters = statusFilter !== 'ACTIVE_OR_PAUSED' || Boolean(searchInput.trim());

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Gỡ chế tài hạn chế đăng ký (No-show)
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Chỉ Ban tổ chức sở hữu sự kiện nguồn mới được xem và gỡ thủ công chế tài 07 ngày đang
            có hiệu lực hoặc đang tạm dừng để xem xét khiếu nại.
          </p>
        </div>

        <Link to="/owner/appeals" className="shrink-0">
          <Button variant="outline" size="sm" icon={<MessageSquareWarning className="w-4 h-4" />}>
            Xem phúc khảo &amp; xin miễn no-show
          </Button>
        </Link>
      </div>

      {submitError && (
        <ErrorBanner
          message={submitError}
          code={submitErrorCode}
          onDismiss={() => {
            setSubmitError(null);
            setSubmitErrorCode(undefined);
          }}
        />
      )}

      {latestResult && (
        <section
          role="status"
          data-testid="lift-success-card"
          aria-label="Kết quả gỡ chế tài"
          className="rounded-2xl border border-emerald-200 bg-emerald-50/90 p-5 text-emerald-950 shadow-2xs space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
              <h2 className="text-base font-bold text-emerald-950">Đã gỡ chế tài thành công</h2>
            </div>
            <RestrictionStatusBadge status={latestResult.status} />
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs sm:text-sm">
            <div className="min-w-0">
              <dt className="text-emerald-800/80 font-medium">Mã chế tài</dt>
              <dd className="font-mono text-xs break-all text-emerald-950 mt-0.5">
                {latestResult.id}
              </dd>
            </div>
            <div>
              <dt className="text-emerald-800/80 font-medium">Sự kiện nguồn</dt>
              <dd className="mt-0.5">
                <Link
                  to={`/events/${latestResult.sourceEventId}`}
                  className="inline-flex items-center gap-1 font-semibold text-emerald-900 underline hover:text-emerald-700"
                >
                  <span>{latestResult.sourceEventTitle}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </Link>
              </dd>
            </div>
            <div>
              <dt className="text-emerald-800/80 font-medium">Thời hạn hạn chế ban đầu</dt>
              <dd className="font-medium text-emerald-950 mt-0.5">
                {formatDateTime(latestResult.bannedUntil)}
              </dd>
            </div>
            <div>
              <dt className="text-emerald-800/80 font-medium">Thời điểm gỡ</dt>
              <dd className="font-medium text-emerald-950 mt-0.5">
                {formatDateTime(latestResult.liftedAt)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-emerald-800/80 font-medium">Lý do gỡ đã ghi nhận</dt>
              <dd className="mt-0.5 text-emerald-950 whitespace-pre-wrap break-words">
                {latestResult.liftedReason}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {/* Owner Restrictions List & Search/Filter */}
      <section
        aria-label="Danh sách chế tài thuộc sự kiện của bạn"
        className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
      >
        <div className="p-4 sm:p-5 border-b border-slate-200 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Danh sách chế tài ({totalElements})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Chọn trực tiếp sinh viên cần gỡ chế tài mà không cần sao chép mã UUID.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-72">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <label htmlFor="owner-restrictions-search" className="sr-only">
                  Tìm theo MSSV, họ tên hoặc sự kiện
                </label>
                <input
                  id="owner-restrictions-search"
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Tìm MSSV, họ tên hoặc tên sự kiện..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0789B7]/30 focus:border-[#0789B7]"
                />
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={restrictionsQuery.isFetching && !restrictionsQuery.isLoading}
                icon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
                onClick={() => void restrictionsQuery.refetch()}
              >
                Làm mới
              </Button>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Lọc trạng thái chế tài"
            className="flex flex-wrap gap-2"
          >
            {STATUS_TABS.map((tab) => {
              const active = statusFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleStatusTabChange(tab.value)}
                  className={`px-3 py-1.5 rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0789B7] text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-[#E5F4FC] hover:text-[#0789B7]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {listErrorMessage ? (
          <div className="p-5 space-y-3">
            <ErrorBanner message={listErrorMessage} code={listErrorCode} />
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void restrictionsQuery.refetch()}
            >
              Thử lại
            </Button>
          </div>
        ) : restrictionsQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Đang tải danh sách chế tài...
          </div>
        ) : items.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<ShieldCheck className="w-6 h-6" />}
              title={
                hasNonDefaultFilters
                  ? 'Không tìm thấy chế tài phù hợp'
                  : 'Không có chế tài đang hiệu lực'
              }
              description={
                hasNonDefaultFilters
                  ? 'Thử thay đổi trạng thái hoặc từ khóa tìm kiếm.'
                  : 'Hiện không có sinh viên nào bị hạn chế đăng ký từ các sự kiện do bạn quản lý.'
              }
              action={
                hasNonDefaultFilters ? (
                  <Button type="button" variant="outline" size="sm" onClick={handleResetFilters}>
                    Đặt lại bộ lọc
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Danh sách chế tài no-show của sinh viên</caption>
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      Sinh viên
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Sự kiện nguồn
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Hạn chế đến
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Trạng thái
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((item) => {
                    const isSelected = selectedRestriction?.id === item.id;
                    const liftable = isLiftableStatus(item.status);
                    return (
                      <tr
                        key={item.id}
                        className={
                          isSelected ? 'bg-[#E5F4FC]/60' : 'hover:bg-slate-50/70 transition-colors'
                        }
                      >
                        <td className="px-4 py-3 align-top">
                          <p className="font-semibold text-slate-900">{item.studentFullName}</p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {[item.studentCode, item.className].filter(Boolean).join(' · ') || '—'}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <Link
                            to={`/events/${item.sourceEventId}`}
                            className="font-medium text-[#0789B7] hover:underline inline-flex items-center gap-1"
                          >
                            <span>{item.sourceEventTitle}</span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          </Link>
                          {item.status === 'LIFTED' && item.liftedReason && (
                            <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                              Lý do gỡ: {item.liftedReason}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top whitespace-nowrap text-slate-700">
                          {formatDateTime(item.bannedUntil)}
                        </td>
                        <td className="px-4 py-3 align-top whitespace-nowrap">
                          <RestrictionStatusBadge status={item.status} />
                        </td>
                        <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                          {liftable ? (
                            <Button
                              type="button"
                              variant={isSelected ? 'secondary' : 'primary'}
                              size="sm"
                              onClick={() => handleSelectRestriction(item)}
                              icon={<ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />}
                            >
                              {isSelected ? 'Đang chọn' : 'Gỡ chế tài'}
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-400">Không khả dụng</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-600">
                  Trang <span className="font-semibold text-slate-800">{page + 1}</span> /{' '}
                  <span className="font-semibold text-slate-800">{totalPages}</span> ({totalElements}{' '}
                  chế tài)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page === 0}
                    icon={<ChevronLeft className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    Trước
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page + 1 >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  >
                    <span>Sau</span>
                    <ChevronRight className="w-4 h-4 ml-1" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* Manual UUID Toggle */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          aria-expanded={manualOpen}
          aria-controls="manual-restriction-lift-section"
          onClick={handleToggleManual}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#0789B7] hover:text-[#056B8F] cursor-pointer"
        >
          {manualOpen ? (
            <ChevronUp className="w-4 h-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4" aria-hidden="true" />
          )}
          <span>Nhập mã chế tài thủ công</span>
        </button>
      </div>

      {/* Lift Form (Selected Restriction or Manual UUID Fallback) */}
      {showLiftForm && (
        <div
          id="manual-restriction-lift-section"
          className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs"
        >
          <form
            aria-label="Biểu mẫu gỡ chế tài"
            onSubmit={handleRequestLift}
            className="space-y-5"
            noValidate
          >
            {selectedRestriction ? (
              <div
                data-testid="selected-restriction-summary"
                className="rounded-xl border border-[#0789B7]/30 bg-[#F3F8FC] p-4 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-[#0789B7] uppercase tracking-wide">
                      Chế tài đã chọn từ danh sách
                    </p>
                    <p className="text-base font-bold text-slate-900 mt-0.5">
                      <span>{selectedRestriction.studentFullName}</span>
                      {selectedRestriction.studentCode && (
                        <span className="font-normal text-sm text-slate-600">
                          {' '}
                          ({selectedRestriction.studentCode})
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {selectedRestriction.className
                        ? `Lớp ${selectedRestriction.className} · `
                        : ''}
                      Sự kiện: <span className="font-medium">{selectedRestriction.sourceEventTitle}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <RestrictionStatusBadge status={selectedRestriction.status} />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      icon={<X className="w-3.5 h-3.5" aria-hidden="true" />}
                      onClick={handleClearSelection}
                    >
                      Bỏ chọn
                    </Button>
                  </div>
                </div>
                <p className="text-xs text-slate-500">
                  Mã chế tài:{' '}
                  <code className="font-mono text-slate-700 break-all">
                    {selectedRestriction.id}
                  </code>{' '}
                  · Hạn chế đến: {formatDateTime(selectedRestriction.bannedUntil)}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="restriction-id" className="text-sm font-medium text-slate-700">
                  Mã chế tài (UUID) <span className="text-red-500" aria-hidden="true">*</span>
                </label>
                <input
                  id="restriction-id"
                  type="text"
                  value={restrictionId}
                  onChange={(e) => {
                    setRestrictionId(e.target.value);
                    if (restrictionIdError) setRestrictionIdError(null);
                  }}
                  placeholder="VD: 11111111-2222-3333-4444-555555555555"
                  aria-invalid={Boolean(restrictionIdError)}
                  aria-describedby={
                    restrictionIdError ? 'restriction-id-error' : 'restriction-id-hint'
                  }
                  className={`w-full px-3.5 py-2 border rounded-lg text-sm font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                    restrictionIdError
                      ? 'border-red-400 focus:border-red-500 focus:ring-red-200 bg-red-50/30'
                      : 'border-slate-300 focus:border-blue-500 focus:ring-blue-200'
                  }`}
                />
                {restrictionIdError ? (
                  <p id="restriction-id-error" className="text-xs font-medium text-red-600">
                    {restrictionIdError}
                  </p>
                ) : (
                  <p id="restriction-id-hint" className="text-xs text-slate-500">
                    Nhập chính xác mã chế tài do sinh viên cung cấp (định dạng UUID). Chế tài phải
                    phát sinh từ sự kiện do bạn tạo và chưa ở trạng thái Đã gỡ hoặc Hết hạn.
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="restriction-lift-reason"
                className="text-sm font-medium text-slate-700"
              >
                Lý do gỡ chế tài <span className="text-red-500" aria-hidden="true">*</span>
              </label>
              <textarea
                ref={reasonTextareaRef}
                id="restriction-lift-reason"
                rows={3}
                maxLength={LIFT_REASON_MAX_LENGTH}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (reasonError) setReasonError(null);
                }}
                placeholder="Ghi rõ lý do gỡ hạn chế cho sinh viên (1–500 ký tự)..."
                aria-invalid={Boolean(reasonError)}
                aria-describedby={
                  reasonError ? 'restriction-lift-reason-error' : 'restriction-lift-reason-count'
                }
                className={`w-full px-3.5 py-2 border rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                  reasonError
                    ? 'border-red-400 focus:border-red-500 focus:ring-red-200 bg-red-50/30'
                    : 'border-slate-300 focus:border-blue-500 focus:ring-blue-200'
                }`}
              />
              <div className="flex items-start justify-between gap-3">
                {reasonError ? (
                  <p id="restriction-lift-reason-error" className="text-xs font-medium text-red-600">
                    {reasonError}
                  </p>
                ) : (
                  <span className="text-xs text-slate-500">
                    Lý do này được lưu vào nhật ký kiểm toán và hồ sơ chế tài.
                  </span>
                )}
                <span
                  id="restriction-lift-reason-count"
                  className="text-xs text-slate-500 shrink-0"
                >
                  {trimmedReason.length}/{LIFT_REASON_MAX_LENGTH}
                </span>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                variant="primary"
                loading={liftMutation.isPending}
                icon={<ShieldOff className="w-4 h-4" />}
              >
                Gỡ chế tài
              </Button>
            </div>
          </form>
        </div>
      )}

      {previousResults.length > 0 && (
        <section
          aria-label="Lịch sử gỡ trong phiên này"
          className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <History className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <h2>Lịch sử gỡ trong phiên này</h2>
          </div>
          <ul className="divide-y divide-slate-100">
            {previousResults.map((item) => (
              <li key={item.id} className="py-3 first:pt-0 last:pb-0 space-y-1 text-xs sm:text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    to={`/events/${item.sourceEventId}`}
                    className="font-semibold text-slate-900 hover:text-blue-600 underline"
                  >
                    {item.sourceEventTitle}
                  </Link>
                  <RestrictionStatusBadge status={item.status} />
                </div>
                <p className="font-mono text-xs text-slate-600 break-all">{item.id}</p>
                <p className="text-slate-600">
                  Lý do: {item.liftedReason} · Gỡ lúc {formatDateTime(item.liftedAt)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Xác nhận gỡ chế tài no-show"
        description={
          <div className="space-y-2 text-sm text-slate-600">
            {selectedRestriction ? (
              <p>
                Bạn sắp gỡ bỏ hạn chế đăng ký cho sinh viên{' '}
                <span className="font-semibold text-slate-900">
                  {selectedRestriction.studentFullName}
                </span>
                {selectedRestriction.studentCode ? ` (${selectedRestriction.studentCode})` : ''} của
                sự kiện{' '}
                <span className="font-semibold text-slate-900">
                  {selectedRestriction.sourceEventTitle}
                </span>{' '}
                (mã{' '}
                <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded break-all text-slate-900">
                  {trimmedId}
                </code>
                ).
              </p>
            ) : (
              <p>
                Bạn sắp gỡ bỏ hạn chế đăng ký cho mã chế tài{' '}
                <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded break-all text-slate-900">
                  {trimmedId}
                </code>
                .
              </p>
            )}
            <p className="break-words">
              <span className="font-medium text-slate-800">Lý do:</span> {trimmedReason}
            </p>
            <p className="text-xs text-slate-500">
              Sau khi gỡ, sinh viên có thể đăng ký lại ngay nếu không còn chế tài khác đang hiệu
              lực, và thao tác này sẽ được ghi nhận vào nhật ký kiểm toán.
            </p>
          </div>
        }
        confirmLabel="Xác nhận gỡ"
        cancelLabel="Hủy"
        loading={liftMutation.isPending}
        onConfirm={() => {
          if (liftMutation.isPending) return;
          liftMutation.mutate({ id: trimmedId, reason: trimmedReason });
        }}
        onCancel={() => {
          if (!liftMutation.isPending) {
            setConfirmOpen(false);
          }
        }}
      />
    </div>
  );
};
