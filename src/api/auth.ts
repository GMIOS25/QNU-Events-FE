import { apiClient } from './client';

const AUTH_URL = '/api/v1/auth';

export interface ForgotPasswordResponse {
  // Server trả cùng một câu cho mọi địa chỉ email để không tiết lộ email nào có tài khoản.
  readonly message: string;
}

export interface ChangePasswordInput {
  // Bắt buộc khi tài khoản đã có mật khẩu; tài khoản đang bị buộc đổi mật khẩu thì không cần.
  readonly currentPassword?: string;
  readonly newPassword: string;
}

// Thành công trả 204; server thu hồi mọi phiên của tài khoản nên phía client phải xóa phiên sau lời gọi này.
export async function changePassword(input: ChangePasswordInput): Promise<void> {
  await apiClient<void>(`${AUTH_URL}/change-password`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function forgotPassword(email: string): Promise<ForgotPasswordResponse> {
  return apiClient<ForgotPasswordResponse>(`${AUTH_URL}/forgot-password`, {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  await apiClient<void>(`${AUTH_URL}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ token, newPassword }),
  });
}

export async function activateAccount(token: string, newPassword: string): Promise<void> {
  await apiClient<void>(`${AUTH_URL}/activate`, {
    method: 'POST',
    body: JSON.stringify({ token, newPassword }),
  });
}
