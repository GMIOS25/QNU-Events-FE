import React, { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { AdminUnitsUnavailableError, fetchAdminUnits } from '../../api/admin';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { ADMIN_ROLES, ADMIN_ROLE_LABELS, adminRoleOf } from './userUtils';
import type { UserActionInput, UserActionKind, UserActionRequest } from './userUtils';
import type { AdminRole, AdminUnit } from './types';

const REASON_MAX_LENGTH = 500;
const NO_SELECTION = '';
const NO_NOTE = '';
const UNITS_UNAVAILABLE_MESSAGE =
  'Chưa thể chọn đơn vị: danh sách khoa/đơn vị chưa được cung cấp. Vui lòng quay lại sau.';
const UNITS_LOAD_ERROR_MESSAGE = 'Không tải được danh sách đơn vị.';
const UNITS_EMPTY_MESSAGE =
  'Chưa có khoa/đơn vị nào. Hãy nhập dữ liệu khoa/đơn vị ở màn Nhập dữ liệu trước.';
const UNITS_LOADING_TEXT = 'Đang tải danh sách đơn vị…';
const SESSION_WARNING =
  'Thao tác này thu hồi mọi phiên đăng nhập của tài khoản; người dùng phải đăng nhập lại.';
const OWN_ACCOUNT_WARNING =
  'Bạn đang đổi vai trò của chính mình: mọi phiên đăng nhập của bạn bị thu hồi và bạn phải đăng nhập lại.';
const UNLOCK_NOTE = 'Các phiên đăng nhập đã thu hồi trước đó không được khôi phục.';
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const FIRST_FIELD_SELECTOR = 'select:not([disabled]), textarea:not([disabled])';
const FIELD_CLASS =
  'w-full px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:border-blue-500 focus:ring-blue-200';
const REQUIRED_MARK = (
  <span className="text-red-500" aria-hidden="true">
    *
  </span>
);

const TITLES: Readonly<Record<UserActionKind, (name: string) => string>> = {
  grant: (name) => `Cấp vai trò cho ${name}`,
  revoke: (name) => `Gỡ vai trò của ${name}`,
  lock: (name) => `Khóa tài khoản ${name}`,
  unlock: (name) => `Mở khóa tài khoản ${name}`,
};

const CONFIRM_LABELS: Readonly<Record<UserActionKind, string>> = {
  grant: 'Cấp vai trò',
  revoke: 'Gỡ vai trò',
  lock: 'Khóa tài khoản',
  unlock: 'Mở khóa tài khoản',
};

// Cấp và gỡ vai trò phải chọn vai trò; khóa và mở khóa thì không.
const NEEDS_ROLE: Readonly<Record<UserActionKind, boolean>> = {
  grant: true,
  revoke: true,
  lock: false,
  unlock: false,
};

const DANGER: Readonly<Record<UserActionKind, boolean>> = {
  grant: false,
  revoke: true,
  lock: true,
  unlock: false,
};

// Chỉ "Ban tổ chức" thuộc về một đơn vị; đơn vị đã chọn phải bị bỏ khi admin đổi sang vai trò khác.
const ROLE_WITH_UNIT: AdminRole = 'EVENT_OWNER';

// `undefined` khi biểu mẫu còn thiếu dữ liệu bắt buộc.
function inputFor(
  kind: UserActionKind,
  role: AdminRole | typeof NO_SELECTION,
  unitId: string,
  reason: string
): UserActionInput | undefined {
  if (kind === 'grant') {
    if (!role) return undefined;
    const unit = role === ROLE_WITH_UNIT && unitId ? { unitId } : {};
    return { kind, role, ...unit, reason };
  }
  if (kind === 'revoke') return role ? { kind, role, reason } : undefined;
  return { kind, reason };
}

function descriptionOf(kind: UserActionKind, isSignedInUser: boolean): string {
  if (kind === 'unlock') return UNLOCK_NOTE;
  if (isSignedInUser) return OWN_ACCOUNT_WARNING;
  return SESSION_WARNING;
}

interface UserActionDialogProps {
  readonly request: UserActionRequest;
  readonly pending: boolean;
  readonly error: string | null;
  readonly onSubmit: (input: UserActionInput) => void;
  readonly onClose: () => void;
}

// Hộp thoại biểu mẫu cho một thao tác trên một tài khoản; trang chỉ dựng nó khi có thao tác đang mở.
export const UserActionDialog: React.FC<UserActionDialogProps> = ({
  request,
  pending,
  error,
  onSubmit,
  onClose,
}) => {
  const { kind, user, isSignedInUser } = request;
  const titleId = useId();
  const descriptionId = useId();
  const roleId = useId();
  const unitFieldId = useId();
  const reasonId = useId();
  const reasonCountId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [role, setRole] = useState<AdminRole | typeof NO_SELECTION>(NO_SELECTION);
  const [unitId, setUnitId] = useState(NO_SELECTION);
  const [reason, setReason] = useState(NO_NOTE);

  const needsRole = NEEDS_ROLE[kind];
  const needsUnit = kind === 'grant' && role === ROLE_WITH_UNIT;
  const unitsQuery = useQuery({
    queryKey: ['admin-units'],
    queryFn: fetchAdminUnits,
    enabled: needsUnit,
    retry: false,
    staleTime: Infinity,
  });

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.querySelector<HTMLElement>(FIRST_FIELD_SELECTOR)?.focus();
    return () => {
      // Nút vừa mở hộp thoại có thể đã bị thay đổi sau khi tải lại danh sách, nên chỉ trả focus khi nó còn nối vào trang.
      const previous = previousFocusRef.current;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !pending) {
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const focusables = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusables.length === 0) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panelRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pending, onClose]);

  const roleOptions = kind === 'grant'
    ? ADMIN_ROLES.filter((candidate) => !user.roles.includes(candidate))
    : user.roles;

  const selectedUnitExists = Boolean((unitsQuery.data ?? []).some((unit) => unit.id === unitId));
  const canSubmit = Boolean(
    !pending && reason.trim() && (!needsRole || role) && (!needsUnit || selectedUnitExists)
  );

  const handleSubmit = (event: React.FormEvent): void => {
    event.preventDefault();
    const input = inputFor(kind, role, unitId, reason.trim());
    if (input) onSubmit(input);
  };

  const renderUnitField = (): React.ReactNode => {
    if (unitsQuery.isPending) {
      return <p className="mb-4 text-xs text-slate-500">{UNITS_LOADING_TEXT}</p>;
    }
    if (unitsQuery.error instanceof AdminUnitsUnavailableError) {
      return (
        <p role="alert" className="mb-4 text-xs text-amber-700">
          {UNITS_UNAVAILABLE_MESSAGE}
        </p>
      );
    }
    if (unitsQuery.error) {
      return (
        <div role="alert" className="mb-4 text-xs text-red-700">
          <p>{UNITS_LOAD_ERROR_MESSAGE}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => unitsQuery.refetch()}>
            Thử lại
          </Button>
        </div>
      );
    }
    const units: readonly AdminUnit[] = unitsQuery.data ?? [];
    if (units.length === 0) {
      return (
        <p role="alert" className="mb-4 text-xs text-amber-700">
          {UNITS_EMPTY_MESSAGE}
        </p>
      );
    }
    return (
      <div className="mb-4">
        <label htmlFor={unitFieldId} className="block text-sm font-medium text-slate-700">
          Đơn vị {REQUIRED_MARK}
        </label>
        <select
          id={unitFieldId}
          value={unitId}
          required
          onChange={(event) => setUnitId(event.target.value)}
          className={FIELD_CLASS}
        >
          <option value={NO_SELECTION}>Chọn đơn vị…</option>
          {units.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unit.name}
            </option>
          ))}
        </select>
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClick={(event) => {
        if (event.target === event.currentTarget && !pending) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs"
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="w-full max-w-md bg-white rounded-2xl p-6 shadow-xl border border-slate-200"
      >
        <div ref={panelRef} tabIndex={-1} className="focus:outline-none">
          <div className="flex items-center gap-3 mb-3">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center ${
                DANGER[kind] ? 'bg-red-100 text-red-600' : 'bg-blue-100 text-blue-600'
              }`}
            >
              <AlertCircle className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 id={titleId} className="text-lg font-semibold text-slate-900">
              {TITLES[kind](user.fullName)}
            </h3>
          </div>
          <p id={descriptionId} className="text-sm text-slate-600 mb-6">
            {descriptionOf(kind, isSignedInUser)}
          </p>

          {needsRole && (
            <div className="mb-4">
              <label htmlFor={roleId} className="block text-sm font-medium text-slate-700">
                Vai trò {REQUIRED_MARK}
              </label>
              <select
                id={roleId}
                value={role}
                required
                onChange={(event) => setRole(adminRoleOf(event.target.value))}
                className={FIELD_CLASS}
              >
                <option value={NO_SELECTION}>Chọn vai trò…</option>
                {roleOptions.map((option) => (
                  <option key={option} value={option}>
                    {ADMIN_ROLE_LABELS[option]}
                  </option>
                ))}
              </select>
            </div>
          )}

          {needsUnit && renderUnitField()}

          <div className="mb-4">
            <label htmlFor={reasonId} className="block text-sm font-medium text-slate-700">
              Lý do {REQUIRED_MARK}
            </label>
            <textarea
              id={reasonId}
              rows={3}
              required
              maxLength={REASON_MAX_LENGTH}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              aria-describedby={reasonCountId}
              className={FIELD_CLASS}
            />
            <div className="flex justify-end mt-1 text-xs">
              <span id={reasonCountId} className="text-slate-500">
                {reason.length}/{REASON_MAX_LENGTH}
              </span>
            </div>
          </div>

          {error && <ErrorBanner message={error} className="mb-4" />}

          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Hủy
            </Button>
            <Button
              type="submit"
              variant={DANGER[kind] ? 'danger' : 'primary'}
              disabled={!canSubmit}
              loading={pending}
            >
              {CONFIRM_LABELS[kind]}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
};
