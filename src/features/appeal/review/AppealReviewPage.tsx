import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Inbox, RefreshCw, ShieldOff } from 'lucide-react';
import { Button } from '../../../components/Button';
import { EmptyState } from '../../../components/EmptyState';
import { fetchReviewAppeals, type AppealReviewerRole } from '../../../api/appeals';
import { formatDateTime, formatElapsed } from '../../../lib/time';
import { useNow } from '../../../lib/useNow';
import { CATEGORY_LABELS } from '../appealRules';
import type { AppealDto, AppealStatus } from '../types';
import { AppealDecisionPanel } from './AppealDecisionPanel';

const PAGE_SIZE = 20;

const COPY: Record<AppealReviewerRole, { title: string; subtitle: string; empty: string }> = {
  CVHT: {
    title: 'Khiếu nại vòng 1',
    subtitle: 'Đơn chứng minh có tham gia của sinh viên thuộc các lớp bạn phụ trách.',
    empty: 'Không có khiếu nại nào cần xử lý.',
  },
  EVENT_OWNER: {
    title: 'Phúc khảo & xin miễn no-show',
    subtitle: 'Đơn phúc khảo vòng 2 và đơn xin miễn chế tài no-show thuộc sự kiện của bạn.',
    empty: 'Không có đơn nào cần xử lý.',
  },
};

const STATUS_OPTIONS: Array<{ value: AppealStatus | 'ALL'; label: string }> = [
  { value: 'PENDING', label: 'Chờ xử lý' },
  { value: 'ACCEPTED', label: 'Đã chấp nhận' },
  { value: 'REJECTED', label: 'Đã bác' },
  { value: 'EXPIRED', label: 'Hết hạn' },
  { value: 'ALL', label: 'Tất cả' },
];

const STATUS_TONE: Record<AppealStatus, string> = {
  PENDING: 'bg-sky-50 text-sky-800 border-sky-200',
  ACCEPTED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  REJECTED: 'bg-red-50 text-red-800 border-red-200',
  EXPIRED: 'bg-slate-100 text-slate-700 border-slate-300',
};
const STATUS_LABEL: Record<AppealStatus, string> = {
  PENDING: 'Chờ xử lý',
  ACCEPTED: 'Đã chấp nhận',
  REJECTED: 'Đã bác',
  EXPIRED: 'Hết hạn',
};

/** V-01 (CVHT, /advisor/appeals) và O-06 (EVENT_OWNER, /owner/appeals) — QE-159. */
export const AppealReviewPage: React.FC<{ role: AppealReviewerRole }> = ({ role }) => {
  const [status, setStatus] = useState<AppealStatus | 'ALL'>('PENDING');
  const [page, setPage] = useState(0);
  // Lưu id + bản chụp lúc mở; khi hàng chờ tải lại thì dùng bản mới nhất của cùng đơn (tránh dữ liệu cũ)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] = useState<AppealDto | null>(null);
  const now = useNow(60000);
  const copy = COPY[role];

  const params = { status: status === 'ALL' ? undefined : status, page, size: PAGE_SIZE };
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['review-appeals', role, params],
    queryFn: () => fetchReviewAppeals(role, params),
  });
  const appeals = data?.content ?? [];
  const totalPages = data?.totalPages ?? 0;
  const selected = selectedId ? (appeals.find((a) => a.id === selectedId) ?? selectedSnapshot) : null;
  const openAppeal = (appeal: AppealDto) => {
    setSelectedId(appeal.id);
    setSelectedSnapshot(appeal);
  };
  const closeAppeal = () => {
    setSelectedId(null);
    setSelectedSnapshot(null);
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{copy.title}</h1>
          <p className="text-sm text-slate-500 mt-1">{copy.subtitle}</p>
        </div>
        {role === 'EVENT_OWNER' && (
          <Link to="/owner/restrictions" className="shrink-0">
            <Button variant="outline" size="sm" icon={<ShieldOff className="w-4 h-4" />}>
              Gỡ chế tài thủ công
            </Button>
          </Link>
        )}
      </div>

      <div className="mb-4 flex items-center gap-3">
        <label htmlFor="appeal-status-filter" className="text-sm font-medium text-slate-600">
          Trạng thái
        </label>
        <select
          id="appeal-status-filter"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as AppealStatus | 'ALL');
            setPage(0);
          }}
          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm cursor-pointer"
        >
          {STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-sm text-slate-500">
          Đang tải danh sách đơn...
        </div>
      ) : error ? (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-2xl p-6 text-sm flex items-center justify-between gap-4">
          <p>Không thể tải danh sách đơn khiếu nại.</p>
          <Button variant="outline" size="sm" onClick={() => refetch()} icon={<RefreshCw className="w-3.5 h-3.5" />}>
            Thử lại
          </Button>
        </div>
      ) : appeals.length === 0 ? (
        <EmptyState icon={<Inbox className="w-6 h-6" />} title={copy.empty} description="Danh sách sẽ cập nhật khi có đơn mới." />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <ul className="divide-y divide-slate-100">
            {appeals.map((appeal) => (
              <li key={appeal.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <p className="font-semibold text-slate-900">
                    {appeal.student?.fullName ?? 'Sinh viên'}
                    {appeal.student?.studentCode && (
                      <span className="text-slate-500 font-normal"> · {appeal.student.studentCode}</span>
                    )}
                  </p>
                  <p className="text-sm text-slate-600 truncate">{appeal.eventTitle}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2 py-0.5 rounded-full border border-slate-200 bg-slate-50 text-slate-700">
                      Vòng {appeal.round}
                    </span>
                    <span className="px-2 py-0.5 rounded-full border border-slate-200 bg-slate-50 text-slate-700">
                      {CATEGORY_LABELS[appeal.category]}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full border font-medium ${STATUS_TONE[appeal.status]}`}>
                      {STATUS_LABEL[appeal.status]}
                    </span>
                    <span className="text-slate-500">
                      Gửi {formatDateTime(appeal.createdAt)}
                      {appeal.status === 'PENDING' && ` · đã chờ ${formatElapsed(appeal.createdAt, now)}`}
                    </span>
                  </div>
                </div>
                <Button
                  variant={appeal.status === 'PENDING' ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => openAppeal(appeal)}
                  className="shrink-0"
                >
                  {appeal.status === 'PENDING' ? 'Xem & quyết định' : 'Xem chi tiết'}
                </Button>
              </li>
            ))}
          </ul>

          {totalPages > 1 && (
            <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>
                Trang {page + 1} / {totalPages}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)} icon={<ChevronLeft className="w-3.5 h-3.5" />}>
                  Trước
                </Button>
                <Button variant="outline" size="sm" disabled={page >= totalPages - 1} onClick={() => setPage((p) => p + 1)} icon={<ChevronRight className="w-3.5 h-3.5" />}>
                  Sau
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {selected && <AppealDecisionPanel key={selected.id} role={role} appeal={selected} onClose={closeAppeal} />}
    </div>
  );
};
