import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Filter,
  RefreshCw,
  Users,
  XCircle,
  Calendar,
  UserCheck,
  FileCheck2,
  AlertTriangle,
} from 'lucide-react';
import { fetchEvents } from '../../api/events';
import { ApiErrorException } from '../../api/client';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorBanner } from '../../components/ErrorBanner';
import { StatusBadge } from '../../components/StatusBadge';
import { useToast } from '../../components/Toast';
import { formatDateTime } from '../../lib/time';
import { useOptionalAuth } from '../auth/AuthContext';
import { EvidencePreviewImage } from './EvidencePreviewImage';
import { approveEvidence, fetchReviewEvidences, rejectEvidence } from './reviewApi';
import type { EvidenceReviewItem, EvidenceReviewStatus } from './types';

type StatusFilterValue = 'ALL' | EvidenceReviewStatus;

const STATUS_TABS: Array<{ value: StatusFilterValue; label: string }> = [
  { value: 'PENDING', label: 'Chờ duyệt' },
  { value: 'ACCEPTED', label: 'Đã duyệt' },
  { value: 'REJECTED', label: 'Đã từ chối' },
  { value: 'ALL', label: 'Tất cả' },
];

const REJECT_REASON_MAX_LENGTH = 255;
const APPROVE_NOTE_MAX_LENGTH = 500;
const PAGE_SIZE = 20;

const METHOD_LABELS: Record<string, string> = {
  EVIDENCE: 'Tự nộp minh chứng',
  PROXY_EVIDENCE: 'Điểm danh hộ (Proxy)',
};

function resolveDecisionErrorMessage(error: unknown, fallback: string): { message: string; code?: string } {
  if (error instanceof ApiErrorException) {
    const code = error.apiError.code;
    if (code === 'VERSION_CONFLICT') {
      return {
        code,
        message: 'Hồ sơ này đã được người khác xử lý trước đó. Hệ thống đang tải lại trạng thái mới nhất.',
      };
    }
    if (code === 'ALREADY_CHECKED_IN') {
      return {
        code,
        message: 'Sinh viên đã có điểm danh hợp lệ cho sự kiện này. Hệ thống đang tải lại danh sách.',
      };
    }
    if (code === 'FORBIDDEN') {
      const serverMessage = error.apiError.message?.trim();
      if (
        serverMessage &&
        !/ngoài lớp/i.test(serverMessage) &&
        serverMessage !== 'Bạn không có quyền thực hiện thao tác này.'
      ) {
        return {
          code,
          message: serverMessage,
        };
      }
      return {
        code,
        message: 'Hồ sơ này nằm ngoài phạm vi lớp bạn được phân công.',
      };
    }
    if (code === 'NOT_FOUND') {
      return {
        code,
        message: 'Không tìm thấy hồ sơ minh chứng.',
      };
    }
    return {
      code,
      message: error.apiError.message || fallback,
    };
  }
  return { message: fallback };
}

export const EvidenceReviewPage: React.FC = () => {
  const queryClient = useQueryClient();
  const toast = useToast();
  const auth = useOptionalAuth();
  const currentUserId = auth?.user?.id ?? null;
  const isSelfEvidence = (item: EvidenceReviewItem) =>
    Boolean(currentUserId && item.studentId === currentUserId);

  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('PENDING');
  const [eventIdFilter, setEventIdFilter] = useState<string>('');
  const [page, setPage] = useState<number>(0);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] = useState<EvidenceReviewItem | null>(null);
  const [pinnedEventOption, setPinnedEventOption] = useState<{ id: string; title: string } | null>(null);

  const [approveNote, setApproveNote] = useState<string>('');
  const [rejectReason, setRejectReason] = useState<string>('');
  const [reasonFieldError, setReasonFieldError] = useState<string | null>(null);
  const [noteFieldError, setNoteFieldError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ message: string; code?: string } | null>(null);

  const queryParams = useMemo(
    () => ({
      eventId: eventIdFilter || undefined,
      status: statusFilter === 'ALL' ? undefined : statusFilter,
      page,
      size: PAGE_SIZE,
    }),
    [eventIdFilter, statusFilter, page]
  );

  const {
    data: reviewPage,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ['review-evidences', queryParams],
    queryFn: () => fetchReviewEvidences(queryParams),
  });

  const { data: eventsPage } = useQuery({
    queryKey: ['review-evidences-event-options'],
    queryFn: () => fetchEvents({ page: 0, size: 100 }),
    staleTime: 60_000,
    retry: false,
  });

  const items = useMemo(() => reviewPage?.content ?? [], [reviewPage]);
  const totalElements = reviewPage?.totalElements ?? 0;
  const totalPages = reviewPage?.totalPages ?? 0;
  const eventOptions = useMemo(() => {
    const byId = new Map<string, { id: string; title: string }>();
    for (const evt of eventsPage?.content ?? []) {
      byId.set(evt.id, { id: evt.id, title: evt.title });
    }
    for (const item of items) {
      if (!byId.has(item.eventId)) {
        byId.set(item.eventId, { id: item.eventId, title: item.eventTitle });
      }
    }
    if (pinnedEventOption && eventIdFilter === pinnedEventOption.id && !byId.has(pinnedEventOption.id)) {
      byId.set(pinnedEventOption.id, pinnedEventOption);
    }
    return Array.from(byId.values());
  }, [eventsPage, items, pinnedEventOption, eventIdFilter]);

  const selectedItem = useMemo<EvidenceReviewItem | null>(() => {
    const decidedSnapshot =
      selectedSnapshot && selectedSnapshot.reviewedAt != null ? selectedSnapshot : null;
    if (selectedId) {
      const fromList = items.find((item) => item.id === selectedId);
      if (decidedSnapshot && decidedSnapshot.id === selectedId && (!fromList || !fromList.reviewedAt)) {
        return decidedSnapshot;
      }
      if (fromList) return fromList;
      if (decidedSnapshot && decidedSnapshot.id === selectedId) return decidedSnapshot;
    }
    return items[0] ?? null;
  }, [items, selectedId, selectedSnapshot]);

  const resetDecisionDraft = () => {
    setApproveNote('');
    setRejectReason('');
    setReasonFieldError(null);
    setNoteFieldError(null);
    setActionError(null);
  };

  const handleSelectItem = (item: EvidenceReviewItem) => {
    setSelectedId(item.id);
    setSelectedSnapshot(null);
    resetDecisionDraft();
  };

  const handleStatusChange = (nextStatus: StatusFilterValue) => {
    setStatusFilter(nextStatus);
    setPage(0);
    setSelectedId(null);
    setSelectedSnapshot(null);
    resetDecisionDraft();
  };

  const handleEventFilterChange = (nextEventId: string) => {
    setEventIdFilter(nextEventId);
    setPinnedEventOption(
      nextEventId ? (eventOptions.find((evt) => evt.id === nextEventId) ?? null) : null
    );
    setPage(0);
    setSelectedId(null);
    setSelectedSnapshot(null);
    resetDecisionDraft();
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    setSelectedId(null);
    setSelectedSnapshot(null);
    resetDecisionDraft();
  };

  const handleRefresh = () => {
    setSelectedSnapshot(null);
    void refetch();
  };

  const handleResetFilters = () => {
    setStatusFilter('PENDING');
    setEventIdFilter('');
    setPinnedEventOption(null);
    setPage(0);
    setSelectedId(null);
    setSelectedSnapshot(null);
    resetDecisionDraft();
  };

  const approveMutation = useMutation({
    mutationFn: ({ evidenceId, note }: { evidenceId: string; note?: string }) =>
      approveEvidence(evidenceId, note),
    onSuccess: (updated) => {
      setSelectedId(updated.id);
      setSelectedSnapshot(updated);
      resetDecisionDraft();
      toast.success(`Đã phê duyệt minh chứng cho ${updated.studentFullName}.`);
      void queryClient.invalidateQueries({ queryKey: ['review-evidences'] });
    },
    onError: (err) => {
      const resolved = resolveDecisionErrorMessage(err, 'Không thể phê duyệt minh chứng. Vui lòng thử lại.');
      setActionError(resolved);
      if (resolved.code === 'VERSION_CONFLICT' || resolved.code === 'ALREADY_CHECKED_IN') {
        setSelectedId(null);
        setSelectedSnapshot(null);
        void queryClient.invalidateQueries({ queryKey: ['review-evidences'] });
      }
    },
  });

  const rejectMutation = useMutation({
    mutationFn: ({ evidenceId, reason }: { evidenceId: string; reason: string }) =>
      rejectEvidence(evidenceId, reason),
    onSuccess: (updated) => {
      setSelectedId(updated.id);
      setSelectedSnapshot(updated);
      resetDecisionDraft();
      toast.info(`Đã từ chối minh chứng của ${updated.studentFullName}.`);
      void queryClient.invalidateQueries({ queryKey: ['review-evidences'] });
    },
    onError: (err) => {
      const resolved = resolveDecisionErrorMessage(err, 'Không thể từ chối minh chứng. Vui lòng thử lại.');
      setActionError(resolved);
      if (resolved.code === 'VERSION_CONFLICT' || resolved.code === 'ALREADY_CHECKED_IN') {
        setSelectedId(null);
        setSelectedSnapshot(null);
        void queryClient.invalidateQueries({ queryKey: ['review-evidences'] });
      }
    },
  });

  const isMutating = approveMutation.isPending || rejectMutation.isPending;
  const isSelectedSelfEvidence = selectedItem ? isSelfEvidence(selectedItem) : false;
  const decisionDisabled = isMutating || isSelectedSelfEvidence;
  const selfReviewTooltip = 'Bạn không thể tự duyệt hoặc từ chối minh chứng của chính mình.';

  const handleApprove = () => {
    if (!selectedItem || decisionDisabled) return;
    setActionError(null);
    setNoteFieldError(null);

    const trimmedNote = approveNote.trim();
    if (trimmedNote.length > APPROVE_NOTE_MAX_LENGTH) {
      setNoteFieldError(`Ghi chú duyệt không được vượt quá ${APPROVE_NOTE_MAX_LENGTH} ký tự.`);
      return;
    }

    approveMutation.mutate({
      evidenceId: selectedItem.id,
      note: trimmedNote || undefined,
    });
  };

  const handleReject = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedItem || decisionDisabled) return;
    setActionError(null);
    setReasonFieldError(null);

    const trimmedReason = rejectReason.trim();
    if (!trimmedReason) {
      setReasonFieldError('Vui lòng nhập lý do từ chối (1–255 ký tự).');
      return;
    }
    if (trimmedReason.length > REJECT_REASON_MAX_LENGTH) {
      setReasonFieldError(`Lý do từ chối không được vượt quá ${REJECT_REASON_MAX_LENGTH} ký tự.`);
      return;
    }

    rejectMutation.mutate({
      evidenceId: selectedItem.id,
      reason: trimmedReason,
    });
  };

  const loadErrorMessage =
    error instanceof ApiErrorException
      ? error.apiError.message
      : error
        ? 'Không thể tải danh sách minh chứng. Vui lòng thử lại.'
        : null;

  const loadErrorCode = error instanceof ApiErrorException ? error.apiError.code : undefined;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#E5F4FC] text-[#0789B7] border border-[#0789B7]/20 flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-[#25435E] tracking-tight">
              Duyệt minh chứng điểm danh
            </h1>
            <p className="text-sm text-[#73899B] mt-0.5">
              Xem và phê duyệt hoặc từ chối ảnh minh chứng của sinh viên thuộc các lớp bạn được phân công.
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          loading={isFetching && !isLoading}
          icon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
          onClick={handleRefresh}
        >
          Làm mới
        </Button>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-[#DCE5EE] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div role="tablist" aria-label="Lọc theo trạng thái duyệt" className="flex flex-wrap gap-2">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleStatusChange(tab.value)}
                className={`px-3.5 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0789B7] text-white shadow-xs'
                    : 'bg-[#F3F8FC] text-[#25435E] hover:bg-[#E5F4FC] hover:text-[#0789B7]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 min-w-0 sm:min-w-[260px]">
          <Filter className="w-4 h-4 text-[#73899B] shrink-0" aria-hidden="true" />
          <label htmlFor="review-event-filter" className="sr-only">
            Lọc theo sự kiện
          </label>
          <select
            id="review-event-filter"
            value={eventIdFilter}
            onChange={(e) => handleEventFilterChange(e.target.value)}
            className="w-full rounded-xl border border-[#DCE5EE] bg-white px-3 py-2 text-sm text-[#25435E] focus:outline-none focus:ring-2 focus:ring-[#0789B7]/30 focus:border-[#0789B7]"
          >
            <option value="">Tất cả sự kiện</option>
            {eventOptions.map((evt) => (
              <option key={evt.id} value={evt.id}>
                {evt.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Load Error */}
      {loadErrorMessage && (
        <div className="space-y-3">
          <ErrorBanner message={loadErrorMessage} code={loadErrorCode} />
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
              onClick={() => void refetch()}
            >
              Thử lại
            </Button>
          </div>
        </div>
      )}

      {/* Main Content */}
      {isLoading ? (
        <div
          data-testid="review-queue-loading"
          className="grid grid-cols-1 lg:grid-cols-12 gap-6"
        >
          <div className="lg:col-span-5 space-y-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-28 rounded-2xl bg-white border border-[#DCE5EE] p-4 animate-pulse"
              >
                <div className="h-4 w-2/3 bg-slate-200 rounded mb-3" />
                <div className="h-3 w-1/2 bg-slate-200 rounded mb-2" />
                <div className="h-3 w-1/3 bg-slate-200 rounded" />
              </div>
            ))}
          </div>
          <div className="lg:col-span-7 h-96 rounded-2xl bg-white border border-[#DCE5EE] p-6 animate-pulse" />
        </div>
      ) : !loadErrorMessage && items.length === 0 && !selectedItem ? (
        <div className="space-y-4">
          {actionError && (
            <ErrorBanner
              message={actionError.message}
              code={actionError.code}
              onDismiss={() => setActionError(null)}
            />
          )}
          <div className="bg-white rounded-2xl border border-[#DCE5EE]">
            <EmptyState
              icon={<FileCheck2 className="w-7 h-7" />}
              title={
                statusFilter === 'PENDING' && !eventIdFilter
                  ? 'Không còn hồ sơ chờ duyệt'
                  : 'Không có hồ sơ minh chứng phù hợp'
              }
              description={
                statusFilter === 'PENDING' && !eventIdFilter
                  ? 'Tất cả minh chứng thuộc lớp bạn phụ trách đã được xử lý hoặc chưa có sinh viên nào nộp mới.'
                  : 'Thử thay đổi bộ lọc trạng thái hoặc sự kiện để xem các hồ sơ khác.'
              }
              action={
                statusFilter !== 'PENDING' || eventIdFilter ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleResetFilters}
                  >
                    Đặt lại bộ lọc
                  </Button>
                ) : undefined
              }
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Queue List */}
          <section
            aria-label="Danh sách hồ sơ minh chứng"
            className="lg:col-span-5 bg-white rounded-2xl border border-[#DCE5EE] overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[#DCE5EE] bg-[#F8FBFD] flex items-center justify-between">
              <span className="text-sm font-semibold text-[#25435E]">
                Hàng chờ minh chứng ({totalElements})
              </span>
              {totalPages > 1 && (
                <span className="text-xs text-[#73899B]">
                  Trang {page + 1}/{totalPages}
                </span>
              )}
            </div>

            {items.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#73899B]">
                Không còn hồ sơ nào trong bộ lọc hiện tại.
              </div>
            ) : (
              <ul className="divide-y divide-[#DCE5EE]">
                {items.map((item) => {
                  const isSelected = selectedItem?.id === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectItem(item)}
                        aria-current={isSelected ? 'true' : undefined}
                        className={`w-full text-left p-4 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#E5F4FC]/70 border-l-4 border-l-[#0789B7]'
                            : 'hover:bg-[#F3F8FC] border-l-4 border-l-transparent'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#25435E] truncate">
                              {item.studentFullName}
                            </p>
                            <p className="text-xs text-[#73899B] mt-0.5">
                              {item.studentCode || 'Chưa có MSSV'}
                              {item.classCode ? ` · ${item.classCode}` : ''}
                            </p>
                          </div>
                          <StatusBadge status={item.status} className="shrink-0" />
                        </div>

                        <p className="text-xs font-medium text-[#25435E] mt-2 line-clamp-1">
                          {item.eventTitle}
                        </p>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#73899B]">
                          <span>Nộp lúc: {formatDateTime(item.submittedAt)}</span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.status === 'PENDING' && isSelfEvidence(item) && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-300 font-medium">
                                Của bạn
                              </span>
                            )}
                            {item.isProxy && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-medium">
                                <Users className="w-3 h-3" aria-hidden="true" />
                                Điểm danh hộ
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-[#DCE5EE] bg-[#F8FBFD] flex items-center justify-between">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page === 0}
                  icon={<ChevronLeft className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => handlePageChange(Math.max(0, page - 1))}
                >
                  Trước
                </Button>
                <span className="text-xs font-medium text-[#73899B]">
                  Trang {page + 1} / {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page + 1 >= totalPages}
                  onClick={() => handlePageChange(Math.min(totalPages - 1, page + 1))}
                >
                  <span>Sau</span>
                  <ChevronRight className="w-4 h-4 ml-1" aria-hidden="true" />
                </Button>
              </div>
            )}
          </section>

          {/* Right: Detail & Decision Panel */}
          <section
            aria-label="Chi tiết hồ sơ minh chứng"
            className="lg:col-span-7 bg-white rounded-2xl border border-[#DCE5EE] p-5 sm:p-6 space-y-5"
          >
            {selectedItem ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#DCE5EE]">
                  <div>
                    <h2 className="text-lg font-bold text-[#25435E]">
                      {selectedItem.studentFullName}
                    </h2>
                    <p className="text-sm text-[#73899B] mt-0.5">
                      MSSV: <span className="font-medium text-[#25435E]">{selectedItem.studentCode || '—'}</span>
                      {selectedItem.classCode && (
                        <>
                          {' '}· Lớp:{' '}
                          <span className="font-medium text-[#25435E]">
                            {selectedItem.classCode}
                            {selectedItem.className ? ` (${selectedItem.className})` : ''}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                  <StatusBadge status={selectedItem.status} />
                </div>

                {/* Metadata Summary */}
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <div className="rounded-xl bg-[#F8FBFD] border border-[#DCE5EE] p-3">
                    <dt className="text-xs font-medium text-[#73899B] flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#0789B7]" aria-hidden="true" />
                      Sự kiện
                    </dt>
                    <dd className="font-semibold text-[#25435E] mt-1">{selectedItem.eventTitle}</dd>
                  </div>

                  <div className="rounded-xl bg-[#F8FBFD] border border-[#DCE5EE] p-3">
                    <dt className="text-xs font-medium text-[#73899B] flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-[#0789B7]" aria-hidden="true" />
                      Phương thức &amp; Thời điểm nộp
                    </dt>
                    <dd className="font-semibold text-[#25435E] mt-1">
                      {METHOD_LABELS[selectedItem.method] || selectedItem.method}
                    </dd>
                    <dd className="text-xs text-[#73899B] mt-0.5">
                      {formatDateTime(selectedItem.submittedAt)}
                    </dd>
                  </div>
                </dl>

                {/* Proxy Banner */}
                {selectedItem.isProxy && (
                  <div
                    data-testid="proxy-review-banner"
                    className="rounded-xl bg-indigo-50 border border-indigo-200 p-3.5 text-sm text-indigo-900 flex items-start gap-2.5"
                  >
                    <Users className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">Hồ sơ điểm danh hộ (Proxy)</p>
                      <p className="text-xs text-indigo-800 mt-0.5">
                        SV {selectedItem.studentFullName} ({selectedItem.studentCode || '—'}) được điểm danh · SV{' '}
                        {selectedItem.submittedByFullName} ({selectedItem.submittedByStudentCode || '—'}) nộp thay.
                      </p>
                    </div>
                  </div>
                )}

                {/* Secure Evidence Image */}
                <EvidencePreviewImage
                  evidenceId={selectedItem.id}
                  studentFullName={selectedItem.studentFullName}
                  mimeType={selectedItem.mimeType}
                  fileSizeBytes={selectedItem.fileSizeBytes}
                />

                {/* Action Error */}
                {actionError && (
                  <ErrorBanner
                    message={actionError.message}
                    code={actionError.code}
                    onDismiss={() => setActionError(null)}
                  />
                )}

                {/* Decision Area */}
                {selectedItem.status === 'PENDING' ? (
                  <div className="space-y-5 pt-2 border-t border-[#DCE5EE]">
                    {isSelectedSelfEvidence && (
                      <div
                        role="status"
                        data-testid="self-review-notice"
                        className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950 flex items-start gap-2.5"
                      >
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                        <p className="font-medium">
                          Minh chứng của chính bạn — cần BCS khác trong lớp duyệt.
                        </p>
                      </div>
                    )}

                    {/* Approve Section */}
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="approve-note-input"
                          className="text-sm font-semibold text-emerald-950"
                        >
                          Phê duyệt minh chứng
                        </label>
                        <span className="text-xs text-emerald-800">
                          {approveNote.trim().length}/{APPROVE_NOTE_MAX_LENGTH}
                        </span>
                      </div>
                      <input
                        id="approve-note-input"
                        type="text"
                        value={approveNote}
                        onChange={(e) => {
                          setApproveNote(e.target.value);
                          if (noteFieldError) setNoteFieldError(null);
                        }}
                        disabled={decisionDisabled}
                        placeholder="Ghi chú duyệt (tùy chọn)..."
                        aria-invalid={Boolean(noteFieldError)}
                        aria-describedby={noteFieldError ? 'approve-note-error' : undefined}
                        className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-[#25435E] focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 disabled:bg-slate-100"
                      />
                      {noteFieldError && (
                        <p id="approve-note-error" className="text-xs text-red-700 font-medium">
                          {noteFieldError}
                        </p>
                      )}
                      <div>
                        <Button
                          type="button"
                          variant="primary"
                          loading={approveMutation.isPending}
                          disabled={decisionDisabled}
                          title={isSelectedSelfEvidence ? selfReviewTooltip : undefined}
                          icon={<CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
                          onClick={handleApprove}
                          className="!bg-emerald-600 hover:!bg-emerald-700"
                        >
                          Phê duyệt (ACCEPTED)
                        </Button>
                      </div>
                    </div>

                    {/* Reject Section */}
                    <form
                      onSubmit={handleReject}
                      noValidate
                      className="rounded-xl border border-red-200 bg-red-50/40 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="reject-reason-input"
                          className="text-sm font-semibold text-red-950"
                        >
                          Từ chối minh chứng <span className="text-red-600">*</span>
                        </label>
                        <span
                          className={`text-xs ${
                            rejectReason.trim().length > REJECT_REASON_MAX_LENGTH
                              ? 'text-red-700 font-semibold'
                              : 'text-red-800'
                          }`}
                        >
                          {rejectReason.trim().length}/{REJECT_REASON_MAX_LENGTH}
                        </span>
                      </div>
                      <textarea
                        id="reject-reason-input"
                        rows={3}
                        value={rejectReason}
                        onChange={(e) => {
                          setRejectReason(e.target.value);
                          if (reasonFieldError) setReasonFieldError(null);
                        }}
                        disabled={decisionDisabled}
                        placeholder="Nhập lý do từ chối bắt buộc (1–255 ký tự, sẽ hiển thị cho sinh viên)..."
                        aria-invalid={Boolean(reasonFieldError)}
                        aria-describedby={reasonFieldError ? 'reject-reason-error' : 'reject-reason-hint'}
                        className="w-full rounded-xl border border-red-200 bg-white px-3 py-2 text-sm text-[#25435E] focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500 disabled:bg-slate-100"
                      />
                      {reasonFieldError ? (
                        <p id="reject-reason-error" role="alert" className="text-xs text-red-700 font-medium">
                          {reasonFieldError}
                        </p>
                      ) : (
                        <p id="reject-reason-hint" className="text-xs text-[#73899B]">
                          Thời điểm từ chối sẽ là mốc T0 để sinh viên gửi khiếu nại vòng 1 tới CVHT (trong 5 ngày).
                        </p>
                      )}
                      <div>
                        <Button
                          type="submit"
                          variant="danger"
                          loading={rejectMutation.isPending}
                          disabled={decisionDisabled}
                          title={isSelectedSelfEvidence ? selfReviewTooltip : undefined}
                          icon={<XCircle className="w-4 h-4" aria-hidden="true" />}
                        >
                          Từ chối minh chứng (REJECTED)
                        </Button>
                      </div>
                    </form>
                  </div>
                ) : (
                  <div
                    data-testid="evidence-decided-summary"
                    className={`rounded-xl border p-4 space-y-2 ${
                      selectedItem.status === 'ACCEPTED'
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                        : 'bg-red-50/70 border-red-200 text-red-950'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold text-sm">
                      {selectedItem.status === 'ACCEPTED' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-red-600" aria-hidden="true" />
                      )}
                      <span>
                        Hồ sơ đã được quyết định ({selectedItem.status}) — không thể chỉnh sửa lại.
                      </span>
                    </div>
                    <div className="text-xs space-y-1 opacity-90">
                      {selectedItem.reviewedByFullName && (
                        <p>
                          Người duyệt: <span className="font-medium">{selectedItem.reviewedByFullName}</span>
                        </p>
                      )}
                      {selectedItem.reviewedAt && (
                        <p>
                          Thời điểm duyệt: <span className="font-medium">{formatDateTime(selectedItem.reviewedAt)}</span>
                        </p>
                      )}
                      {selectedItem.rejectionReason && (
                        <p>
                          Lý do từ chối: <span className="font-medium">{selectedItem.rejectionReason}</span>
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="py-12 text-center text-sm text-[#73899B]">
                Chọn một hồ sơ minh chứng bên trái để xem chi tiết và xử lý.
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
