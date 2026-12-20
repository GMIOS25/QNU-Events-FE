import React, { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Lock,
  LockOpen,
  RotateCcw,
  Search,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { fetchAdminUsers, grantUserRole, lockUser, revokeUserRole, unlockUser } from '../../api/admin';
import { useAuth } from '../auth/AuthContext';
import { Button } from '../../components/Button';
import type { ButtonProps } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Field } from '../../components/Field';
import { StatusBadge } from '../../components/StatusBadge';
import { useToast } from '../../components/Toast';
import { formatDateTime } from '../../lib/time';
import { describeApiError } from './assignmentUtils';
import {
  ADMIN_ROLES,
  ADMIN_ROLE_LABELS,
  ADMIN_USER_CHANGE_ACTION_LABELS,
  ADMIN_USER_STATUSES,
  ADMIN_USER_STATUS_LABELS,
  adminRoleOf,
  adminStatusOf,
  describeUserChange,
} from './userUtils';
import { CredentialLinkDialog } from './CredentialLinkDialog';
import { UserActionDialog } from './UserActionDialog';
import type { UserActionInput, UserActionKind, UserActionRequest } from './userUtils';
import type {
  AdminRole,
  AdminUser,
  AdminUserChangeResponse,
  AdminUserPage,
  AdminUserQuery,
  AdminUserStatus,
} from './types';

const PAGE_SIZE = 20;
const FIRST_PAGE = 0;
const PAGE_STEP = 1;
const PAGE_NUMBER_OFFSET = 1;
const FILTERS_IN_QUERY_KEY = 1;
const MINIMUM_ROLES = 1;
const EMPTY_CELL = '—';
const NO_FILTER = '';
const LIST_ERROR_MESSAGE = 'Không thể tải danh sách tài khoản.';
const ACTION_FAILED_MESSAGE = 'Không thực hiện được thao tác.';
const ONLY_ROLE_NOTE = 'Tài khoản phải giữ ít nhất một vai trò.';
const EVERY_ROLE_NOTE = 'Tài khoản đã có đủ mọi vai trò.';
const AUDIT_LOG_PATH = '/admin/audit-logs';
const AUDIT_USER_TARGET = 'USER';
const USERS_QUERY_KEY = 'admin-users';
const SELECT_CLASS =
  'w-full px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:border-blue-500 focus:ring-blue-200';
const ROLE_BADGE_CLASS =
  'inline-flex items-center whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700';
const CELL_CLASS = 'px-3 py-3';
const NO_WRAP_CLASS = 'whitespace-nowrap';
const LOADING_TABLE_CLASS = ' opacity-60';

interface FilterDraft {
  readonly keyword: string;
  readonly role: AdminRole | typeof NO_FILTER;
  readonly status: AdminUserStatus | typeof NO_FILTER;
}

const EMPTY_DRAFT: FilterDraft = { keyword: NO_FILTER, role: NO_FILTER, status: NO_FILTER };

type AdminUserFilters = Pick<AdminUserQuery, 'q' | 'role' | 'status'>;

// Chỉ giữ bộ lọc có giá trị: server trả 400 với giá trị ngoài danh mục.
function filtersOf(draft: FilterDraft): AdminUserFilters {
  return {
    ...(draft.keyword.trim() ? { q: draft.keyword.trim() } : {}),
    ...(draft.role ? { role: draft.role } : {}),
    ...(draft.status ? { status: draft.status } : {}),
  };
}

// Mỗi thao tác gọi đúng một endpoint của hợp đồng QE-35; thân request chỉ mang các trường của endpoint đó.
function sendUserChange(userId: string, input: UserActionInput): Promise<AdminUserChangeResponse> {
  if (input.kind === 'grant') {
    return input.unitId
      ? grantUserRole(userId, { role: input.role, unitId: input.unitId, reason: input.reason })
      : grantUserRole(userId, { role: input.role, reason: input.reason });
  }
  if (input.kind === 'revoke') {
    return revokeUserRole(userId, { role: input.role, reason: input.reason });
  }
  if (input.kind === 'lock') return lockUser(userId, { reason: input.reason });
  return unlockUser(userId, { reason: input.reason });
}

const RoleBadges: React.FC<{ readonly user: AdminUser }> = ({ user }) => (
  <>
    {user.roles.map((role) => (
      <span key={role} className="block">
        <span className={ROLE_BADGE_CLASS}>{ADMIN_ROLE_LABELS[role]}</span>
        {role === 'EVENT_OWNER' && user.unitName && (
          <span className="block text-xs text-slate-500">{user.unitName}</span>
        )}
      </span>
    ))}
  </>
);

const LastChangeText: React.FC<{ readonly user: AdminUser }> = ({ user }) => {
  if (!user.lastChange) return <span className="text-slate-400">{EMPTY_CELL}</span>;
  return (
    <p className="text-xs text-slate-600">
      <span className={`block ${NO_WRAP_CLASS}`}>
        {ADMIN_USER_CHANGE_ACTION_LABELS[user.lastChange.action]}
      </span>
      <span className="block text-slate-500">{user.lastChange.actorFullName}</span>
      <span className={`block text-slate-500 ${NO_WRAP_CLASS}`}>
        {formatDateTime(user.lastChange.at)}
      </span>
    </p>
  );
};

interface ExplainedButtonProps extends ButtonProps {
  // Lý do nút bị vô hiệu: hiện khi rê chuột và cho trình đọc màn hình.
  readonly note?: string;
}

const ExplainedButton: React.FC<ExplainedButtonProps> = ({ note, disabled = false, ...props }) => {
  const noteId = useId();
  if (!note) return <Button {...props} disabled={disabled} />;
  return (
    <span className="inline-flex" title={note}>
      <Button {...props} disabled aria-describedby={noteId} />
      <span id={noteId} className="sr-only">
        {note}
      </span>
    </span>
  );
};

// Server trả 403 SELF_LOCK khi admin tự khóa mình, nên dòng của chính mình không có nút khóa.
function lockControlFor(
  user: AdminUser,
  isSignedInUser: boolean,
  onAction: (kind: UserActionKind) => void
): React.ReactNode {
  if (user.status === 'LOCKED') {
    return (
      <Button
        variant="outline"
        size="sm"
        className={NO_WRAP_CLASS}
        onClick={() => onAction('unlock')}
        icon={<LockOpen className="w-3.5 h-3.5" aria-hidden="true" />}
      >
        Mở khóa
      </Button>
    );
  }
  if (isSignedInUser) return null;
  return (
    <Button
      variant="danger"
      size="sm"
      className={NO_WRAP_CLASS}
      onClick={() => onAction('lock')}
      icon={<Lock className="w-3.5 h-3.5" aria-hidden="true" />}
    >
      Khóa
    </Button>
  );
}

// Firefox và Safari không tự đặt focus vào nút được bấm bằng chuột; hộp thoại trả focus về nút đã mở nó
// nên nút phải tự giữ focus trước khi mở.
const focusThen =
  (open: () => void) =>
  (event: React.MouseEvent<HTMLButtonElement>): void => {
    event.currentTarget.focus();
    open();
  };

const AccountActions: React.FC<{
  readonly user: AdminUser;
  readonly isSignedInUser: boolean;
  readonly onAction: (kind: UserActionKind) => void;
  readonly onIssueLink: () => void;
}> = ({ user, isSignedInUser, onAction, onIssueLink }) => {
  const hasEveryRole = ADMIN_ROLES.every((role) => user.roles.includes(role));
  const keepsOnlyRole = user.roles.length === MINIMUM_ROLES;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <ExplainedButton
        variant="primary"
        size="sm"
        className={NO_WRAP_CLASS}
        note={hasEveryRole ? EVERY_ROLE_NOTE : undefined}
        onClick={() => onAction('grant')}
        icon={<UserPlus className="w-3.5 h-3.5" aria-hidden="true" />}
      >
        Cấp vai trò
      </ExplainedButton>
      <ExplainedButton
        variant="outline"
        size="sm"
        className={NO_WRAP_CLASS}
        note={keepsOnlyRole ? ONLY_ROLE_NOTE : undefined}
        onClick={() => onAction('revoke')}
        icon={<UserMinus className="w-3.5 h-3.5" aria-hidden="true" />}
      >
        Gỡ vai trò
      </ExplainedButton>
      {lockControlFor(user, isSignedInUser, onAction)}
      {user.status !== 'LOCKED' && (
        <Button
          variant="outline"
          size="sm"
          className={NO_WRAP_CLASS}
          onClick={focusThen(onIssueLink)}
          icon={<KeyRound className="w-3.5 h-3.5" aria-hidden="true" />}
        >
          Phát liên kết
        </Button>
      )}
      <Link
        to={`${AUDIT_LOG_PATH}?targetType=${AUDIT_USER_TARGET}&targetId=${user.id}`}
        className={`text-xs text-blue-600 hover:underline ${NO_WRAP_CLASS}`}
      >
        Lịch sử
      </Link>
    </div>
  );
};

const AccountRow: React.FC<{
  readonly user: AdminUser;
  readonly isSignedInUser: boolean;
  readonly onAction: (kind: UserActionKind, user: AdminUser) => void;
  readonly onIssueLink: (user: AdminUser) => void;
}> = ({ user, isSignedInUser, onAction, onIssueLink }) => (
  <tr className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50/60">
    <td className={CELL_CLASS}>
      <span className="block font-medium text-slate-900">
        {user.fullName}
        {isSignedInUser && <span className="ml-2 text-xs text-blue-700">(Bạn)</span>}
      </span>
      <span className="block text-xs text-slate-500">
        {user.loginId}
        {user.studentCode && ` · ${user.studentCode}`}
      </span>
      <span className="block text-xs text-slate-500 break-all">{user.email ?? EMPTY_CELL}</span>
    </td>
    <td className={`${CELL_CLASS} text-slate-700`}>{user.className ?? EMPTY_CELL}</td>
    <td className={CELL_CLASS}>
      <RoleBadges user={user} />
    </td>
    <td className={`${CELL_CLASS} ${NO_WRAP_CLASS}`}>
      <StatusBadge status={user.status} />
    </td>
    <td className={CELL_CLASS}>
      <LastChangeText user={user} />
    </td>
    <td className={CELL_CLASS}>
      <AccountActions
        user={user}
        isSignedInUser={isSignedInUser}
        onAction={(kind) => onAction(kind, user)}
        onIssueLink={() => onIssueLink(user)}
      />
    </td>
  </tr>
);

interface UsersBoardProps {
  readonly users: readonly AdminUser[];
  readonly signedInUserId: string | undefined;
  readonly totalElements: number;
  readonly totalPages: number;
  // Trang đang hiển thị do máy chủ quyết định, có thể khác trang đã yêu cầu.
  readonly page: number;
  // Trang khác của cùng bộ lọc đang tải về phía sau trang đang hiện.
  readonly loadingAnotherPage: boolean;
  readonly onPageStep: (direction: number) => void;
  readonly onAction: (kind: UserActionKind, user: AdminUser) => void;
  readonly onIssueLink: (user: AdminUser) => void;
}

// Vùng cuộn này là ngữ cảnh định vị để chú thích `sr-only` (định vị tuyệt đối) không thoát ra ngoài và kéo giãn trang.
const UsersBoard: React.FC<UsersBoardProps> = ({
  users,
  signedInUserId,
  totalElements,
  totalPages,
  page,
  loadingAnotherPage,
  onPageStep,
  onAction,
  onIssueLink,
}) => (
  <>
    <div className="relative bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-x-auto">
      <table
        aria-busy={loadingAnotherPage || undefined}
        className={`w-full text-sm${loadingAnotherPage ? LOADING_TABLE_CLASS : NO_FILTER}`}
      >
        <caption className="sr-only">Danh sách tài khoản</caption>
        <thead>
          <tr className="text-left text-xs text-slate-500 uppercase tracking-wider border-b border-slate-200">
            <th scope="col" className={CELL_CLASS}>
              Tài khoản
            </th>
            <th scope="col" className={CELL_CLASS}>
              Lớp
            </th>
            <th scope="col" className={CELL_CLASS}>
              Vai trò
            </th>
            <th scope="col" className={CELL_CLASS}>
              Trạng thái
            </th>
            <th scope="col" className={CELL_CLASS}>
              Thao tác gần nhất
            </th>
            <th scope="col" className={`${CELL_CLASS} text-right`}>
              Thao tác
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {users.map((user) => (
            <AccountRow
              key={user.id}
              user={user}
              isSignedInUser={user.id === signedInUserId}
              onAction={onAction}
              onIssueLink={onIssueLink}
            />
          ))}
        </tbody>
      </table>
    </div>

    <div className="mt-6 px-6 py-4 bg-white rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between gap-4">
      <p className="text-xs text-slate-500">
        {totalElements} tài khoản · Trang {page + PAGE_NUMBER_OFFSET} /{' '}
        {Math.max(totalPages, PAGE_NUMBER_OFFSET)}
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={page === FIRST_PAGE}
          onClick={() => onPageStep(-PAGE_STEP)}
          icon={<ChevronLeft className="w-3.5 h-3.5" />}
        >
          Trước
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= totalPages - PAGE_STEP}
          onClick={() => onPageStep(PAGE_STEP)}
          icon={<ChevronRight className="w-3.5 h-3.5" />}
        >
          Sau
        </Button>
      </div>
    </div>
  </>
);

type UsersView =
  | { readonly state: 'error' }
  | { readonly state: 'loading' }
  | { readonly state: 'empty' }
  | ({ readonly state: 'ready' } & UsersBoardProps);

interface UsersQueryState {
  readonly isError: boolean;
  readonly isLoading: boolean;
  readonly isPlaceholderData: boolean;
  readonly data: AdminUserPage | undefined;
}

function viewOf(
  query: UsersQueryState,
  board: Pick<UsersBoardProps, 'onPageStep' | 'onAction' | 'onIssueLink' | 'signedInUserId'>
): UsersView {
  if (query.isError) return { state: 'error' };
  if (query.isLoading || !query.data) return { state: 'loading' };
  if (query.data.content.length === 0) return { state: 'empty' };
  return {
    state: 'ready',
    ...board,
    users: query.data.content,
    totalElements: query.data.totalElements,
    totalPages: query.data.totalPages,
    page: query.data.number,
    loadingAnotherPage: query.isPlaceholderData,
  };
}

// Mỗi trạng thái của danh sách hiển thị theo một nhánh trở về sớm.
function usersResult(view: UsersView, onRetry: () => void): React.ReactNode {
  if (view.state === 'error') {
    return (
      <div role="alert" className="bg-white p-4 rounded-2xl border border-slate-200">
        <p className="text-sm text-red-700">{LIST_ERROR_MESSAGE}</p>
        <div className="mt-3">
          <Button
            variant="outline"
            size="sm"
            onClick={onRetry}
            icon={<RotateCcw className="w-3.5 h-3.5" />}
          >
            Thử lại
          </Button>
        </div>
      </div>
    );
  }
  if (view.state === 'loading') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500 text-sm">
        Đang tải danh sách tài khoản...
      </div>
    );
  }
  if (view.state === 'empty') {
    return (
      <EmptyState
        icon={<Users className="w-6 h-6" />}
        title="Không tìm thấy tài khoản nào"
        description="Thử đổi từ khóa hoặc bỏ bớt bộ lọc."
      />
    );
  }
  return (
    <UsersBoard
      users={view.users}
      signedInUserId={view.signedInUserId}
      totalElements={view.totalElements}
      totalPages={view.totalPages}
      page={view.page}
      loadingAnotherPage={view.loadingAnotherPage}
      onPageStep={view.onPageStep}
      onAction={view.onAction}
      onIssueLink={view.onIssueLink}
    />
  );
}

/** QE-35 (UC002): SYSTEM_ADMIN tra cứu, cấp/gỡ vai trò, khóa/mở khóa tài khoản; QE-73: phát liên kết kích hoạt, đặt lại mật khẩu. */
export const AdminUsersPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { success, info } = useToast();
  const { user: signedInUser } = useAuth();
  const [draft, setDraft] = useState<FilterDraft>(EMPTY_DRAFT);
  const [applied, setApplied] = useState<AdminUserFilters>({});
  const [requestedPage, setRequestedPage] = useState(FIRST_PAGE);
  const [request, setRequest] = useState<UserActionRequest | null>(null);
  const [linkUser, setLinkUser] = useState<AdminUser | null>(null);

  const usersQuery = useQuery({
    queryKey: [USERS_QUERY_KEY, applied, requestedPage],
    // Chỉ đổi số trang thì giữ trang đang hiện: nút phân trang không bị tháo ra nên người dùng bàn phím không mất focus.
    // Đổi bộ lọc thì không giữ, tránh hiện dòng của bộ lọc cũ dưới bộ lọc mới.
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[FILTERS_IN_QUERY_KEY] === applied ? previousData : undefined,
    queryFn: async () => {
      const params = { ...applied, size: PAGE_SIZE };
      const result = await fetchAdminUsers({ ...params, page: requestedPage });
      // Danh sách có thể ngắn đi (từ máy khác) khiến trang đang xem hết dữ liệu.
      if (requestedPage > FIRST_PAGE && requestedPage >= result.totalPages) {
        return fetchAdminUsers({
          ...params,
          page: Math.max(result.totalPages - PAGE_STEP, FIRST_PAGE),
        });
      }
      return result;
    },
  });

  const changeMutation = useMutation({
    mutationFn: (submitted: UserActionInput & { readonly userId: string }) =>
      sendUserChange(submitted.userId, submitted),
    onSuccess: (response, submitted) => {
      const message = describeUserChange(submitted, response);
      if (response.changed) success(message);
      else info(message);
      setRequest(null);
      void queryClient.invalidateQueries({ queryKey: [USERS_QUERY_KEY] });
    },
  });

  const handleSearch = (event: React.FormEvent): void => {
    event.preventDefault();
    setApplied(filtersOf(draft));
    setRequestedPage(FIRST_PAGE);
  };

  const handleReset = (): void => {
    setDraft(EMPTY_DRAFT);
    setApplied({});
    setRequestedPage(FIRST_PAGE);
  };

  // Mỗi thao tác mở ra phải là một lần thử mới: lỗi của lần trước không được hiện lại.
  const openAction = (kind: UserActionKind, user: AdminUser): void => {
    changeMutation.reset();
    setRequest({ kind, user, isSignedInUser: user.id === signedInUser?.id });
  };
  const view = viewOf(usersQuery, {
    onPageStep: (direction) =>
      setRequestedPage((usersQuery.data?.number ?? requestedPage) + direction),
    signedInUserId: signedInUser?.id,
    onAction: openAction,
    onIssueLink: setLinkUser,
  });

  const closeLinkDialog = (): void => setLinkUser(null);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Tài khoản &amp; quyền</h1>
        <p className="text-sm text-slate-500 mt-1">
          Cấp, gỡ vai trò, khóa, mở khóa tài khoản và phát liên kết kích hoạt, đặt lại mật khẩu.
          Cấp, gỡ vai trò và khóa, mở khóa cần lý do; mọi thao tác đều được ghi vào nhật ký kiểm
          toán.
        </p>
      </div>

      <form
        onSubmit={handleSearch}
        aria-label="Tìm tài khoản"
        noValidate
        className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 mb-6"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="lg:col-span-2">
            <Field
              id="admin-users-keyword"
              label="Từ khóa"
              type="search"
              placeholder="MSSV, tên đăng nhập, họ tên hoặc email"
              value={draft.keyword}
              onChange={(event) =>
                setDraft((current) => ({ ...current, keyword: event.target.value }))
              }
              autoComplete="off"
            />
          </div>
          <div>
            <label
              htmlFor="admin-users-role"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              Vai trò
            </label>
            <select
              id="admin-users-role"
              value={draft.role}
              onChange={(event) =>
                setDraft((current) => ({ ...current, role: adminRoleOf(event.target.value) }))
              }
              className={SELECT_CLASS}
            >
              <option value={NO_FILTER}>Tất cả</option>
              {ADMIN_ROLES.map((role) => (
                <option key={role} value={role}>
                  {ADMIN_ROLE_LABELS[role]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="admin-users-status"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              Trạng thái
            </label>
            <select
              id="admin-users-status"
              value={draft.status}
              onChange={(event) =>
                setDraft((current) => ({ ...current, status: adminStatusOf(event.target.value) }))
              }
              className={SELECT_CLASS}
            >
              <option value={NO_FILTER}>Tất cả</option>
              {ADMIN_USER_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {ADMIN_USER_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleReset}
            icon={<RotateCcw className="w-3.5 h-3.5" />}
          >
            Đặt lại
          </Button>
          <Button type="submit" size="sm" icon={<Search className="w-3.5 h-3.5" />}>
            Tìm
          </Button>
        </div>
      </form>

      {usersResult(view, () => usersQuery.refetch())}

      {request && (
        <UserActionDialog
          key={`${request.kind}-${request.user.id}`}
          request={request}
          pending={changeMutation.isPending}
          error={changeMutation.isError ? describeApiError(changeMutation.error, ACTION_FAILED_MESSAGE) : null}
          onSubmit={(input) => changeMutation.mutate({ ...input, userId: request.user.id })}
          onClose={() => setRequest(null)}
        />
      )}

      {linkUser && (
        <CredentialLinkDialog key={linkUser.id} user={linkUser} onClose={closeLinkDialog} />
      )}
    </div>
  );
};
