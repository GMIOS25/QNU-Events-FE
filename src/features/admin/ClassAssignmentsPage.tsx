import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Filter,
  RotateCcw,
  UserX,
} from 'lucide-react';
import { fetchClassAssignments, revokeClassAssignment } from '../../api/admin';
import { fetchClasses } from '../../api/events';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState } from '../../components/EmptyState';
import { ErrorBanner } from '../../components/ErrorBanner';
import { useToast } from '../../components/Toast';
import { formatDateTime } from '../../lib/time';
import type { OrgClass } from '../events/types';
import { ClassAssignmentForm } from './ClassAssignmentForm';
import { CLASS_ASSIGNMENT_TYPE_LABELS, describeApiError, shortenId } from './assignmentUtils';
import type { ClassAssignment, ClassAssignmentType } from './types';

const PAGE_SIZE = 10;
const ASSIGNMENT_TYPES: ClassAssignmentType[] = ['BCS', 'ADVISOR'];
const TAB_IDS: Record<ClassAssignmentType, string> = {
  BCS: 'assignment-tab-bcs',
  ADVISOR: 'assignment-tab-advisor',
};
const FILTER_ALL = 'ALL';
const SELECT_CLASS =
  'w-full pl-3 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 cursor-pointer';

export const ClassAssignmentsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { success, error } = useToast();
  const [type, setType] = useState<ClassAssignmentType>('BCS');
  const [classFilter, setClassFilter] = useState(FILTER_ALL);
  const [requestedPage, setRequestedPage] = useState(0);
  const [revokeTarget, setRevokeTarget] = useState<ClassAssignment | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const classesQuery = useQuery({ queryKey: ['classes'], queryFn: fetchClasses });
  const classes: OrgClass[] = classesQuery.data ?? [];

  const assignmentsQuery = useQuery({
    queryKey: ['class-assignments', type, classFilter, requestedPage],
    queryFn: async () => {
      const params = {
        type,
        classId: classFilter === FILTER_ALL ? undefined : classFilter,
        size: PAGE_SIZE,
      };
      const result = await fetchClassAssignments({ ...params, page: requestedPage });
      // Danh sách có thể ngắn đi (thu hồi từ máy khác) khiến trang đang xem hết dữ liệu.
      if (requestedPage > 0 && requestedPage >= result.totalPages) {
        return fetchClassAssignments({ ...params, page: Math.max(result.totalPages - 1, 0) });
      }
      return result;
    },
  });

  const assignments = assignmentsQuery.data?.content ?? [];
  const totalPages = assignmentsQuery.data?.totalPages ?? 0;
  const totalElements = assignmentsQuery.data?.totalElements ?? 0;
  // Trang đang hiển thị do máy chủ quyết định, có thể khác trang đã yêu cầu.
  const page = assignmentsQuery.data?.number ?? requestedPage;
  const label = CLASS_ASSIGNMENT_TYPE_LABELS[type];

  const refreshList = () => queryClient.invalidateQueries({ queryKey: ['class-assignments'] });

  const revokeMutation = useMutation({
    mutationFn: (assignment: ClassAssignment) => revokeClassAssignment(type, assignment.id),
    onSuccess: () => {
      setRevokeTarget(null);
      setActionError(null);
      success(`Đã thu hồi phân công ${label}.`);
      refreshList();
    },
    onError: (err: unknown) => {
      const message = describeApiError(err, 'Không thể thu hồi phân công.');
      setRevokeTarget(null);
      setActionError(message);
      error(message);
      refreshList();
    },
  });

  const selectType = (nextType: ClassAssignmentType) => {
    setType(nextType);
    setRequestedPage(0);
    setRevokeTarget(null);
    setActionError(null);
  };

  const classLabel = (classId: string) => {
    const orgClass = classes.find((item) => item.id === classId);
    return orgClass ? `${orgClass.code} (${orgClass.name})` : shortenId(classId);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Phân công BCS / CVHT theo lớp</h1>
        <p className="text-sm text-slate-500 mt-1">
          Gán và thu hồi Ban cán sự lớp, Cố vấn học tập cho từng lớp.
        </p>
      </div>

      {actionError && (
        <div className="mb-6">
          <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />
        </div>
      )}

      {classesQuery.isError && (
        <div className="mb-6 bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <ErrorBanner message="Không tải được danh sách lớp." />
          <div className="mt-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => classesQuery.refetch()}
              icon={<RotateCcw className="w-3.5 h-3.5" />}
            >
              Thử lại
            </Button>
          </div>
        </div>
      )}

      <div
        role="tablist"
        aria-label="Loại phân công"
        className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200 mb-6"
      >
        {ASSIGNMENT_TYPES.map((assignmentType) => (
          <button
            key={assignmentType}
            id={TAB_IDS[assignmentType]}
            type="button"
            role="tab"
            aria-selected={type === assignmentType}
            aria-controls="assignment-panel"
            onClick={() => selectType(assignmentType)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              type === assignmentType
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {CLASS_ASSIGNMENT_TYPE_LABELS[assignmentType]}
          </button>
        ))}
      </div>

      <div id="assignment-panel" role="tabpanel" aria-labelledby={TAB_IDS[type]}>
        <ClassAssignmentForm
          key={type}
          type={type}
          classes={classes}
          onAssigned={() => {
            setRequestedPage(0);
            refreshList();
          }}
        />

        <div className="mb-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="relative min-w-[200px]">
            <label htmlFor="filter-class" className="sr-only">
              Lọc theo lớp
            </label>
            <select
              id="filter-class"
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setRequestedPage(0);
              }}
              className={SELECT_CLASS}
            >
              <option value={FILTER_ALL}>Tất cả các lớp</option>
              {classes.map((orgClass) => (
                <option key={orgClass.id} value={orgClass.id}>
                  {orgClass.code} ({orgClass.name})
                </option>
              ))}
            </select>
          </div>

          {classFilter !== FILTER_ALL && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setClassFilter(FILTER_ALL);
                setRequestedPage(0);
              }}
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              className="shrink-0 text-slate-600 hover:text-slate-900"
            >
              Đặt lại
            </Button>
          )}
        </div>

        {assignmentsQuery.isLoading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500 text-sm shadow-xs">
            Đang tải danh sách phân công...
          </div>
        ) : assignmentsQuery.isError ? (
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
            <ErrorBanner message="Không thể tải danh sách phân công." />
            <div className="mt-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => assignmentsQuery.refetch()}
                icon={<RotateCcw className="w-3.5 h-3.5" />}
              >
                Thử lại
              </Button>
            </div>
          </div>
        ) : assignments.length > 0 ? (
          <>
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Danh sách phân công {label}</caption>
                <thead>
                  <tr className="text-left text-xs text-slate-500 uppercase tracking-wider border-b border-slate-200">
                    <th scope="col" className="px-5 py-3">
                      Người dùng
                    </th>
                    <th scope="col" className="px-5 py-3">
                      Lớp
                    </th>
                    <th scope="col" className="px-5 py-3">
                      Ngày gán
                    </th>
                    <th scope="col" className="px-5 py-3 text-right">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {assignments.map((assignment) => (
                    <tr
                      key={assignment.id}
                      className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50/60"
                    >
                      <td className="px-5 py-3 font-mono text-xs text-slate-700" title={assignment.userId}>
                        {shortenId(assignment.userId)}
                      </td>
                      <td className="px-5 py-3 text-slate-700">{classLabel(assignment.classId)}</td>
                      <td className="px-5 py-3 text-slate-500">
                        {formatDateTime(assignment.assignedAt)}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => setRevokeTarget(assignment)}
                          icon={<UserX className="w-3.5 h-3.5" />}
                        >
                          Thu hồi
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="mt-6 px-6 py-4 bg-white rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between gap-4">
                <p className="text-xs text-slate-500">
                  Trang <span className="font-semibold text-slate-700">{page + 1}</span> /{' '}
                  <span className="font-semibold text-slate-700">{totalPages}</span> ({totalElements} phân công)
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page === 0}
                    onClick={() => setRequestedPage(page - 1)}
                    icon={<ChevronLeft className="w-3.5 h-3.5" />}
                  >
                    Trước
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= totalPages - 1}
                    onClick={() => setRequestedPage(page + 1)}
                    icon={<ChevronRight className="w-3.5 h-3.5" />}
                  >
                    Sau
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : classFilter !== FILTER_ALL ? (
          <EmptyState
            icon={<Filter className="w-6 h-6" />}
            title="Không có phân công nào của lớp này"
            description="Không có phân công nào còn hiệu lực của lớp được chọn."
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setClassFilter(FILTER_ALL);
                  setRequestedPage(0);
                }}
              >
                Đặt lại bộ lọc
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<ClipboardList className="w-6 h-6" />}
            title="Chưa có phân công nào"
            description={`Chưa có ${label.toLowerCase()} nào được gán cho lớp. Hãy dùng biểu mẫu ở trên để gán.`}
          />
        )}
      </div>

      <ConfirmDialog
        open={revokeTarget !== null}
        title="Thu hồi phân công"
        description={
          revokeTarget
            ? `Thu hồi phân công ${label.toLowerCase()} của người dùng ${shortenId(
                revokeTarget.userId
              )} với lớp ${classLabel(revokeTarget.classId)}? Người dùng này sẽ không còn quyền theo phân công đó.`
            : ''
        }
        confirmLabel="Thu hồi"
        cancelLabel="Hủy"
        variant="danger"
        loading={revokeMutation.isPending}
        onConfirm={() => {
          if (revokeTarget) revokeMutation.mutate(revokeTarget);
        }}
        onCancel={() => setRevokeTarget(null)}
      />
    </div>
  );
};
