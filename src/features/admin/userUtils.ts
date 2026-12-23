import type {
  AdminRole,
  AdminUser,
  AdminUserChangeAction,
  AdminUserChangeResponse,
  AdminUserStatus,
} from './types';

// Chữ của vai trò dùng chung với màn nhật ký kiểm toán.
export const ADMIN_ROLE_LABELS: Readonly<Record<AdminRole, string>> = {
  STUDENT: 'Sinh viên',
  CLASS_REPRESENTATIVE: 'Ban cán sự',
  CVHT: 'Cố vấn học tập',
  EVENT_OWNER: 'Ban tổ chức',
  SYSTEM_ADMIN: 'Quản trị hệ thống',
};

export const ADMIN_USER_STATUS_LABELS: Readonly<Record<AdminUserStatus, string>> = {
  ACTIVE: 'Hoạt động',
  LOCKED: 'Đã khóa',
};

export const ADMIN_USER_CHANGE_ACTION_LABELS: Readonly<Record<AdminUserChangeAction, string>> = {
  GRANT_ROLE: 'Cấp vai trò',
  REVOKE_ROLE: 'Gỡ vai trò',
  LOCK: 'Khóa tài khoản',
  UNLOCK: 'Mở khóa',
};

// Áp từ khóa của bảng nhãn: hai bảng trên là Record đủ trên đúng kiểu tương ứng nên khóa của nó là các giá trị hợp lệ.
export const ADMIN_ROLES = Object.keys(ADMIN_ROLE_LABELS) as readonly AdminRole[];
export const ADMIN_USER_STATUSES = Object.keys(
  ADMIN_USER_STATUS_LABELS
) as readonly AdminUserStatus[];

const NO_SELECTION = '';
const NO_ROLE_LABEL = '';
const NO_NOTE = '';

// Ô chọn về "chưa chọn" khi giá trị không nằm trong danh mục.
export function adminRoleOf(value: string): AdminRole | typeof NO_SELECTION {
  return ADMIN_ROLES.find((role) => role === value) ?? NO_SELECTION;
}

export function adminStatusOf(value: string): AdminUserStatus | typeof NO_SELECTION {
  return ADMIN_USER_STATUSES.find((status) => status === value) ?? NO_SELECTION;
}

export type UserActionKind = 'grant' | 'revoke' | 'lock' | 'unlock';

export type UserActionInput =
  | { readonly kind: 'grant'; readonly role: AdminRole; readonly unitId?: string; readonly reason: string }
  | { readonly kind: 'revoke'; readonly role: AdminRole; readonly reason: string }
  | { readonly kind: 'lock' | 'unlock'; readonly reason: string };

export interface UserActionRequest {
  readonly kind: UserActionKind;
  readonly user: AdminUser;
  // Dòng của admin đang đăng nhập: đổi vai trò của chính mình là tự đăng xuất mình khỏi mọi thiết bị.
  readonly isSignedInUser: boolean;
}

type ChangeText = (name: string, roleLabel: string) => string;

const DONE_TEXTS: Readonly<Record<UserActionKind, ChangeText>> = {
  grant: (name, roleLabel) => `Đã cấp vai trò ${roleLabel} cho ${name}.`,
  revoke: (name, roleLabel) => `Đã gỡ vai trò ${roleLabel} của ${name}.`,
  lock: (name) => `Đã khóa tài khoản ${name}.`,
  unlock: (name) => `Đã mở khóa tài khoản ${name}.`,
};

const UNCHANGED_TEXTS: Readonly<Record<UserActionKind, ChangeText>> = {
  grant: (name, roleLabel) => `Không có thay đổi: ${name} đã có vai trò ${roleLabel} này.`,
  revoke: (name, roleLabel) => `Không có thay đổi: ${name} không có vai trò ${roleLabel}.`,
  lock: (name) => `Không có thay đổi: ${name} đã bị khóa trước đó.`,
  unlock: (name) => `Không có thay đổi: ${name} chưa bị khóa.`,
};

// Server trả 200 cả khi không đổi gì (`changed = false`) nên thông báo phải khác với thông báo thành công.
export function describeUserChange(
  input: UserActionInput,
  response: AdminUserChangeResponse
): string {
  const roleLabel = 'role' in input ? ADMIN_ROLE_LABELS[input.role] : NO_ROLE_LABEL;
  const text = (response.changed ? DONE_TEXTS : UNCHANGED_TEXTS)[input.kind];
  const revokedNote =
    response.changed && response.revokedSessions > 0
      ? ` Đã thu hồi ${response.revokedSessions} phiên.`
      : NO_NOTE;
  return `${text(response.user.fullName, roleLabel)}${revokedNote}`;
}
