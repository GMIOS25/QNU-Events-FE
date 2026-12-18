import type { UserRole } from '../auth/types';
import type { Page } from '../events/types';

export type ClassAssignmentType = 'BCS' | 'ADVISOR';

export interface ClassAssignment {
  id: string;
  userId: string;
  classId: string;
  assignedAt: string;
}

export interface ClassAssignmentQueryParams {
  type: ClassAssignmentType;
  userId?: string;
  classId?: string;
  page?: number;
  size?: number;
}

// Quản trị tài khoản (QE-35). Vai trò dùng chung bộ giá trị với phiên đăng nhập.
export type AdminRole = UserRole;
export type AdminUserStatus = 'ACTIVE' | 'LOCKED';
export type AdminUserChangeAction = 'GRANT_ROLE' | 'REVOKE_ROLE' | 'LOCK' | 'UNLOCK';

export interface AdminUserChange {
  readonly action: AdminUserChangeAction;
  readonly at: string;
  readonly actorId: string;
  readonly actorLoginId: string;
  readonly actorFullName: string;
}

export interface AdminUser {
  readonly id: string;
  readonly loginId: string;
  readonly fullName: string;
  readonly studentCode: string | null;
  readonly email: string | null;
  readonly classId: string | null;
  readonly className: string | null;
  readonly roles: readonly AdminRole[];
  readonly status: AdminUserStatus;
  // Phạm vi đơn vị, chỉ có khi tài khoản là EVENT_OWNER.
  readonly unitId: string | null;
  readonly unitName: string | null;
  readonly updatedAt: string;
  // Thao tác quản trị thành công gần nhất; null khi chưa có.
  readonly lastChange: AdminUserChange | null;
}

export type AdminUserPage = Page<AdminUser>;

export interface AdminUserChangeResponse {
  readonly user: AdminUser;
  // false khi tài khoản đã ở đúng trạng thái đó rồi.
  readonly changed: boolean;
  readonly revokedSessions: number;
}

export interface AdminUserQuery {
  readonly q?: string;
  readonly role?: AdminRole;
  readonly status?: AdminUserStatus;
  readonly page: number;
  readonly size: number;
}

export interface AdminUnit {
  readonly id: string;
  readonly name: string;
}
