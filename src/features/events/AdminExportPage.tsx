import React, { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Award,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Filter,
  MapPin,
  RotateCcw,
  Search,
  Users,
} from 'lucide-react';
import { fetchAdminExportEvents } from '../../api/exports';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorBanner } from '../../components/ErrorBanner';
import { StatusBadge } from '../../components/StatusBadge';
import { formatDateTime } from '../../lib/time';
import { EventExportModal } from './EventExportModal';
import { describeExportApiError } from './exportUtils';
import type { EventSummary } from './types';

type EventStatusFilter = 'ALL' | EventSummary['status'];

const SEARCH_DEBOUNCE_MS = 300;
const PAGE_SIZE = 12;

export const AdminExportPage: React.FC = () => {
  const statusSelectId = useId();
  const searchInputId = useId();

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<EventStatusFilter>('ALL');
  const [page, setPage] = useState(0);
  const [exportModalState, setExportModalState] = useState<{ open: boolean; eventId?: string }>({
    open: false,
  });

  useEffect(() => {
    const nextQuery = searchQuery.trim();
    if (nextQuery === debouncedQuery) {
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedQuery(nextQuery);
      setPage(0);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchQuery, debouncedQuery]);

  const queryParams = {
    q: debouncedQuery || undefined,
    status: statusFilter !== 'ALL' ? statusFilter : undefined,
    page,
    size: PAGE_SIZE,
  };

  const { data: pageData, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-export-events', queryParams],
    queryFn: () => fetchAdminExportEvents(queryParams),
    retry: false,
  });

  const events = pageData?.content ?? [];
  const totalPages = pageData?.totalPages ?? 0;
  const totalElements = pageData?.totalElements ?? 0;
  const hasActiveFilters = Boolean(searchQuery.trim()) || statusFilter !== 'ALL';

  const handleResetFilters = () => {
    setSearchQuery('');
    setDebouncedQuery('');
    setStatusFilter('ALL');
    setPage(0);
  };

  const errorMessage = error ? describeExportApiError(error).message : null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Xuất báo cáo điểm danh</h1>
          <p className="text-sm text-slate-500 mt-1">
            Tra cứu tất cả sự kiện trong hệ thống và xuất danh sách tham gia (CSV UTF-8 / Excel) theo bộ lọc.
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          disabled={events.length === 0}
          title={events.length === 0 ? 'Chưa có sự kiện để xuất' : 'Xuất báo cáo điểm danh'}
          icon={<Download className="w-4 h-4" aria-hidden="true" />}
          onClick={() => setExportModalState({ open: true, eventId: events[0]?.id })}
        >
          Xuất điểm danh
        </Button>
      </div>

      {/* Search & Status Filter Bar */}
      <div className="mb-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
        <div className="relative flex-1">
          <label htmlFor={searchInputId} className="sr-only">
            Tìm kiếm sự kiện theo tên tiêu đề
          </label>
          <Search
            className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id={searchInputId}
            type="search"
            placeholder="Tìm kiếm sự kiện theo tên tiêu đề..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <div className="relative min-w-[180px]">
            <label htmlFor={statusSelectId} className="sr-only">
              Trạng thái sự kiện
            </label>
            <select
              id={statusSelectId}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as EventStatusFilter);
                setPage(0);
              }}
              className="w-full pl-3 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 cursor-pointer"
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="PUBLISHED">Đã công bố</option>
              <option value="DRAFT">Bản nháp</option>
              <option value="CANCELLED">Đã hủy</option>
            </select>
          </div>

          {hasActiveFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleResetFilters}
              icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
              className="shrink-0 text-slate-600 hover:text-slate-900"
            >
              Đặt lại
            </Button>
          )}
        </div>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500 text-sm shadow-xs">
          Đang tải danh sách sự kiện...
        </div>
      ) : errorMessage ? (
        <div className="space-y-3">
          <ErrorBanner message={errorMessage} />
          <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
            Thử lại
          </Button>
        </div>
      ) : events.length > 0 ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {events.map((evt) => (
              <div
                key={evt.id}
                className="bg-white rounded-2xl border border-slate-200 hover:border-slate-300 transition-all duration-200 shadow-xs hover:shadow-md flex flex-col overflow-hidden"
              >
                <div className="p-6 flex-1 flex flex-col">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <StatusBadge status={evt.status} />
                    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                      <Award className="w-3 h-3 text-amber-600" aria-hidden="true" />
                      +{evt.activityPoints} đ • {evt.activityType}
                    </span>
                  </div>

                  <h2 className="font-bold text-slate-900 text-lg line-clamp-2 mb-2">{evt.title}</h2>

                  <div className="space-y-2 text-xs text-slate-500 mt-2 flex-1">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      <span>{formatDateTime(evt.startAt)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      <span className="truncate">{evt.location}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Users className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      <span>
                        {evt.registeredCount}/{evt.quotaTotal} đã đăng ký
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-slate-50/70 border-t border-slate-100 px-6 py-3 flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-500 font-mono truncate">{evt.id}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Xuất điểm danh: ${evt.title}`}
                    icon={<Download className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => setExportModalState({ open: true, eventId: evt.id })}
                  >
                    Xuất
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="mt-8 px-6 py-4 bg-white rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between gap-4">
              <p className="text-xs text-slate-500">
                Trang <span className="font-semibold text-slate-700">{page + 1}</span> /{' '}
                <span className="font-semibold text-slate-700">{totalPages}</span> ({totalElements} sự kiện)
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page === 0}
                  onClick={() => setPage((prev) => Math.max(0, prev - 1))}
                  icon={<ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  Trước
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages - 1}
                  onClick={() => setPage((prev) => prev + 1)}
                  icon={<ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  Sau
                </Button>
              </div>
            </div>
          )}
        </>
      ) : hasActiveFilters ? (
        <EmptyState
          icon={<Filter className="w-6 h-6" />}
          title="Không tìm thấy sự kiện phù hợp"
          description="Không tìm thấy sự kiện nào khớp với tiêu chí tìm kiếm hoặc trạng thái hiện tại."
          action={
            <Button type="button" variant="secondary" onClick={handleResetFilters}>
              Đặt lại bộ lọc
            </Button>
          }
        />
      ) : (
        <EmptyState
          icon={<FileSpreadsheet className="w-6 h-6" />}
          title="Chưa có sự kiện nào trong hệ thống"
          description="Hiện tại chưa có sự kiện nào để xuất báo cáo điểm danh."
        />
      )}

      <EventExportModal
        open={exportModalState.open}
        events={events}
        initialEventId={exportModalState.eventId}
        onClose={() => setExportModalState({ open: false })}
      />
    </div>
  );
};
