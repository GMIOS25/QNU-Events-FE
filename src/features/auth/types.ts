export type UserRole = 'STUDENT' | 'EVENT_OWNER' | 'SYSTEM_ADMIN' | 'CLASS_REPRESENTATIVE' | 'CVHT';

export interface UserInfo {
  id: string;
  loginId: string;
  fullName: string;
  studentCode?: string;
  roles: UserRole[];
  classId?: string;
  mustChangePassword?: boolean;
}

export interface LoginRequest {
  loginId: string;
  password: string;
  rememberMe?: boolean;
}

export interface LoginResponse {
  accessToken: string;
  expiresAt: string;
  user: UserInfo;
}

