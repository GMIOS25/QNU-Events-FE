import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Lock, RefreshCw, RotateCcw, Search } from 'lucide-react';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ApiErrorException } from '../../api/client';
import { fetchAuditActions, searchAuditLogs } from '../../api/audit';
import { formatDateTime, vnLocalInputToUtcIso } from '../../lib/time';
import { AuditLogDetail } from './AuditLogDetail';
import { AUDIT_PAGE_SIZES, type AuditLogDto, type AuditLogQuery, type AuditOutcome } from './types';

export const ROLE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'STUDENT', label: 'Sinh viên' },
  { value: 'CLASS_REPRESENTATIVE', label: 'Ban cán sự' },
  { value: 'CVHT', label: 'Cố vấn học tập' },
  { value: 'EVENT_OWNER', label: 'Ban tổ chức' },
  { value: 'SYSTEM_ADMIN', label: 'Quản trị hệ thống' },
  { value: 'SYSTEM', label: 'Hệ thống' },
];

export const OUTCOME_LABELS: Record<AuditOutcome, string> = {
  SUCCESS: 'Thành công',
  REJECTED: 'Bị từ chối',
  DENIED: 'Không có quyền',
};

const OUTCOME_TONE: Record<AuditOutcome, string> = {
  SUCCESS: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  REJECTED: 'bg-amber-50 text-amber-800 border-amber-200',
  DENIED: 'bg-red-50 text-red-800 border-red-200',
};

interface FilterDraft {
  action: string;
  actorLoginId: string;
  actorRole: string;
  targetType: string;
  targetId: string;
  outcome: string;
  requestId: string;
  from: string; // datetime-local, giờ Việt Nam
  to: string;
}

const EMPTY_DRAFT: FilterDraft = {
  action: '',
  actorLoginId: '',
  actorRole: '',
  targetType: '',
  targetId: '',
  outcome: '',
  requestId: '',
  from: '',
  to: '',
};

/** QE-35: liên kết sâu từ màn "Tài khoản & quyền" mang sẵn bộ lọc đối tượng trên URL. */
function targetFilterFromUrl(): Pick<FilterDraft, 'targetType' | 'targetId'> {
  const params = new URLSearchParams(window.location.search);
  return { targetType: params.get('targetType') ?? '', targetId: params.get('targetId') ?? '' };
}

/** Chuyển form → tham số API; trả lỗi tiếng Việt nếu khoảng thời gian không hợp lệ (BE: from < to). */
export function buildAuditFilter(draft: FilterDraft): { filter?: AuditLogQuery; error?: string } {
  const from = vnLocalInputToUtcIso(draft.from);
  const to = vnLocalInputToUtcIso(draft.to);
  if (draft.from && !from) return { error: 'Thời gian "Từ" không hợp lệ.' };
  if (draft.to && !to) return { error: 'Thời gian "Đến" không hợp lệ.' };
  if (from && to && new Date(from) >= new Date(to)) {
    return { error: 'Thời gian "Từ" phải trước thời gian "Đến".' };
  }
  const trimmed = (v: string) => v.trim() || undefined;
  return {
    filter: {
      action: trimmed(draft.action),
      actorLoginId: trimmed(draft.actorLoginId),
      actorRole: trimmed(draft.actorRole),
      targetType: trimmed(draft.targetType),
      targetId: trimmed(draft.targetId),
      outcome: (trimmed(draft.outcome) as AuditOutcome | undefined),
      requestId: trimmed(draft.requestId),
      from: from ?? undefined,
      to: to ?? undefined,
    },
  };
}

export function auditErrorMessage(err: unknown): string {
  if (err instanceof ApiErrorException) {
    if (err.status === 403) return 'Bạn không có quyền xem nhật ký kiểm toán.';
    if (err.status === 400) {
      const fields = err.apiError.details?.fields as Record<string, string> | undefined;
      return (fields && Object.values(fields)[0]) || err.apiError.message || 'Bộ lọc không hợp lệ.';
    }
    return err.apiError.message || 'Không thể tải nhật ký kiểm toán.';
  }
  return 'Không thể kết nối máy chủ. Vui lòng thử lại.';
}

/** QE-208 (UC028 / REQ-DATA-017): SYSTEM_ADMIN tra cứu audit_logs — chỉ đọc. */
export const AuditLogPage: React.FC = () => {
  const [draft, setDraft] = useState<FilterDraft>(() => ({ ...EMPTY_DRAFT, ...targetFilterFromUrl() }));
  const [applied, setApplied] = useState<AuditLogQuery>(() => buildAuditFilter(draft).filter ?? {});
  const [page, setPage] = useState(0);
  const [size, setSize] = useState<number>(AUDIT_PAGE_SIZES[0]);
  const [formError, setFormError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AuditLogDto | null>(null);

  const query: AuditLogQuery = { ...applied, page, size };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['audit-logs', query],
    queryFn: () => searchAuditLogs(query),
    // Mỗi lần gọi BE ghi AUDIT_LOG_SEARCHED: không tự retry / không refetch ngầm
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: (previous) => previous,
  });
  const actionsQuery = useQuery({
    queryKey: ['audit-log-actions'],
    queryFn: fetchAuditActions,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const logs = data?.content ?? [];
  const totalPages = data?.totalPages ?? 0;
  const totalElements = data?.totalElements ?? 0;

  const setField = (field: keyof FilterDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDraft((prev) => ({ ...prev, [field]: e.target.value }));

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const { filter, error: validationError } = buildAuditFilter(draft);
    setFormError(validationError ?? null);
    if (!filter) return;
    setApplied(filter);
    setPage(0);
  };

  const handleReset = () => {
    setDraft(EMPTY_DRAFT);
    setFormError(null);
    setApplied({});
    setPage(0);
  };

  const inputClass =
    'w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Nhật ký kiểm toán</h1>
        <p className="text-sm text-slate-500 mt-1 flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          Nhật ký chỉ đọc: không thể sửa hoặc xóa. Mỗi lần tra cứu cũng được ghi lại.
        </p>
      </div>

      <form onSubmit={handleSearch} className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 mb-6" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="audit-action" className="block text-xs font-medium text-slate-600 mb-1">Hành động</label>
            <select id="audit-action" value={draft.action} onChange={setField('action')} className={inputClass}>
              <option value="">Tất cả</option>
              {(actionsQuery.data ?? []).map((action) => (
                <option key={action} value={action}>
                  {action}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="audit-actor-login" className="block text-xs font-medium text-slate-600 mb-1">Tên đăng nhập người thực hiện</label>
            <input id="audit-actor-login" value={draft.actorLoginId} onChange={setField('actorLoginId')} className={inputClass} />
          </div>
          <div>
            <label htmlFor="audit-actor-role" className="block text-xs font-medium text-slate-600 mb-1">Vai trò</label>
            <select id="audit-actor-role" value={draft.actorRole} onChange={setField('actorRole')} className={inputClass}>
              <option value="">Tất cả</option>
              {ROLE_OPTIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="audit-outcome" className="block text-xs font-medium text-slate-600 mb-1">Kết quả</label>
            <select id="audit-outcome" value={draft.outcome} onChange={setField('outcome')} className={inputClass}>
              <option value="">Tất cả</option>
              {(Object.keys(OUTCOME_LABELS) as AuditOutcome[]).map((o) => (
                <option key={o} value={o}>
                  {OUTCOME_LABELS[o]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="audit-target-type" className="block text-xs font-medium text-slate-600 mb-1">Loại đối tượng</label>
            <input id="audit-target-type" placeholder="VD: EVENT, APPEAL" value={draft.targetType} onChange={setField('targetType')} className={inputClass} />
          </div>
          <div>
            <label htmlFor="audit-target-id" className="block text-xs font-medium text-slate-600 mb-1">ID đối tượng</label>
            <input id="audit-target-id" value={draft.targetId} onChange={setField('targetId')} className={inputClass} />
          </div>
          <div>
            <label htmlFor="audit-from" className="block text-xs font-medium text-slate-600 mb-1">Từ (giờ Việt Nam)</label>
            <input id="audit-from" type="datetime-local" value={draft.from} onChange={setField('from')} className={inputClass} />
          </div>
          <div>
            <label htmlFor="audit-to" className="block text-xs font-medium text-slate-600 mb-1">Đến (giờ Việt Nam, không tính mốc)</label>
            <input id="audit-to" type="datetime-local" value={draft.to} onChange={setField('to')} className={inputClass} />
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="audit-request-id" className="block text-xs font-medium text-slate-600 mb-1">Request ID</label>
            <input id="audit-request-id" value={draft.requestId} onChange={setField('requestId')} className={inputClass} />
          </div>
        </div>
        {formError && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {formError}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleReset} icon={<RotateCcw className="w-3.5 h-3.5" />}>
            Đặt lại
          </Button>
          <Button type="submit" size="sm" icon={<Search className="w-3.5 h-3.5" />} loading={isFetching}>
            Tìm
          </Button>
        </div>
      </form>

      {isLoading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-sm text-slate-500">
          Đang tải nhật ký kiểm toán...
        </div>
      ) : error ? (
        <div role="alert" className="bg-red-50 border border-red-200 text-red-700 rounded-2xl p-6 text-sm flex items-center justify-between gap-4">
          <p>{auditErrorMessage(error)}</p>
          {!(error instanceof ApiErrorException && (error.status === 403 || error.status === 400)) && (
            <Button variant="outline" size="sm" onClick={() => refetch()} icon={<RefreshCw className="w-3.5 h-3.5" />}>
              Thử lại
            </Button>
          )}
        </div>
      ) : logs.length === 0 ? (
        <EmptyState icon={<Search className="w-6 h-6" />} title="Không có bản ghi phù hợp" description="Thử nới rộng bộ lọc hoặc khoảng thời gian." />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">Thời điểm</th>
                <th scope="col" className="px-4 py-3">Người thực hiện</th>
                <th scope="col" className="px-4 py-3">Hành động</th>
                <th scope="col" className="px-4 py-3">Đối tượng</th>
                <th scope="col" className="px-4 py-3">Kết quả</th>
                <th scope="col" className="px-4 py-3"><span className="sr-only">Chi tiết</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-3 whitespace-nowrap">{formatDateTime(log.occurredAt)}</td>
                  <td className="px-4 py-3">
                    {log.actorId ? (
                      <>
                        <span className="font-medium text-slate-900">{log.actorFullName ?? log.actorLoginId}</span>
                        <span className="block text-xs text-slate-500">
                          {log.actorLoginId}
                          {log.actorRole ? ` · ${log.actorRole}` : ''}
                        </span>
                      </>
                    ) : (
                      <span className="text-slate-500 italic">Hệ thống</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{log.action}</td>
                  <td className="px-4 py-3 text-xs">
                    {log.targetType}
                    {log.targetId && <span className="block text-slate-500 truncate max-w-[14rem]">{log.targetId}</span>}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full border text-xs font-medium ${OUTCOME_TONE[log.outcome]}`}>
                      {OUTCOME_LABELS[log.outcome]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="ghost" size="sm" onClick={() => setSelected(log)}>
                      Chi tiết
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="px-4 py-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
            <span>
              {totalElements} bản ghi · Trang {page + 1} / {Math.max(totalPages, 1)}
            </span>
            <div className="flex items-center gap-2">
              <label htmlFor="audit-page-size">Số dòng</label>
              <select
                id="audit-page-size"
                value={size}
                onChange={(e) => {
                  setSize(Number(e.target.value));
                  setPage(0);
                }}
                className="px-2 py-1 border border-slate-200 rounded-lg"
              >
                {AUDIT_PAGE_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)} icon={<ChevronLeft className="w-3.5 h-3.5" />}>
                Trước
              </Button>
              <Button variant="outline" size="sm" disabled={page >= totalPages - 1} onClick={() => setPage((p) => p + 1)} icon={<ChevronRight className="w-3.5 h-3.5" />}>
                Sau
              </Button>
            </div>
          </div>
        </div>
      )}

      {selected && <AuditLogDetail log={selected} onClose={() => setSelected(null)} />}
    </div>
  );
};
