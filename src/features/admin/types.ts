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
  // Mã đơn vị giúp phân biệt các đơn vị trùng tên.
  readonly code: string;
  readonly name: string;
}

export interface AdminDepartmentDto {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly parentId: string | null;
  readonly isAcademicFaculty: boolean;
}

export type AdminCredentialPurpose = 'ACTIVATION' | 'PASSWORD_RESET';

export interface AdminCredentialLinkResponse {
  readonly userId: string;
  readonly purpose: AdminCredentialPurpose;
  // Liên kết còn hiệu lực là một bí mật: chỉ trả một lần ở phản hồi này.
  readonly link: string;
  readonly expiresAt: string;
  // null khi tài khoản không có email; lúc đó không có thư nào được gửi.
  readonly email: string | null;
}
