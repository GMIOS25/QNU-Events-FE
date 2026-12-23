import { z } from 'zod';
import { ApiErrorException } from '../../api/client';

// Giới hạn mật khẩu của hợp đồng QE-73: 8–64 ký tự ở mọi endpoint (REQ-AUTH-014).
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;
export const PASSWORD_TOO_SHORT_MESSAGE = 'Mật khẩu phải có ít nhất 8 ký tự.';
export const PASSWORD_TOO_LONG_MESSAGE = 'Mật khẩu không được vượt quá 64 ký tự.';
export const PASSWORD_REQUIRED_MESSAGE = 'Vui lòng nhập mật khẩu.';
export const PASSWORD_MISMATCH_MESSAGE = 'Mật khẩu nhập lại chưa khớp.';
export const PASSWORD_UNCHANGED_MESSAGE = 'Mật khẩu mới phải khác mật khẩu hiện tại.';
export const CURRENT_PASSWORD_REQUIRED_MESSAGE = 'Vui lòng nhập mật khẩu hiện tại.';
export const NETWORK_ERROR_MESSAGE =
  'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng.';
export const EMAIL_REQUIRED_MESSAGE = 'Vui lòng nhập email.';
export const EMAIL_FORMAT_MESSAGE = 'Email chưa đúng định dạng.';
export const PASSWORD_CHANGE_NOTICE = 'Đổi mật khẩu thành công. Hãy đăng nhập bằng mật khẩu mới.';
// Sau khi đổi mật khẩu, RequireRole mới là nơi đưa người về trang đăng nhập và lần chuyển hướng ấy không mang theo
// state của trang cũ, nên thông báo được để lại ở sessionStorage cho trang đăng nhập đọc.
const PASSWORD_CHANGE_NOTICE_KEY = 'qnu_events_password_change_notice';

export function leavePasswordChangeNotice(): void {
  sessionStorage.setItem(PASSWORD_CHANGE_NOTICE_KEY, PASSWORD_CHANGE_NOTICE);
}

// Chỉ đọc, không xóa: StrictMode gọi hai lần phần khởi tạo state của trang đăng nhập.
export function passwordChangeNotice(): string | null {
  return sessionStorage.getItem(PASSWORD_CHANGE_NOTICE_KEY);
}

export function forgetPasswordChangeNotice(): void {
  sessionStorage.removeItem(PASSWORD_CHANGE_NOTICE_KEY);
}

const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, PASSWORD_TOO_SHORT_MESSAGE)
  .max(PASSWORD_MAX_LENGTH, PASSWORD_TOO_LONG_MESSAGE);

export const forgotPasswordSchema = z.object({
  email: z.string().trim().min(1, EMAIL_REQUIRED_MESSAGE).pipe(z.email(EMAIL_FORMAT_MESSAGE)),
});
export type ForgotPasswordFormData = z.infer<typeof forgotPasswordSchema>;

const passwordPairShape = {
  newPassword: passwordSchema,
  confirmPassword: z.string().min(1, PASSWORD_REQUIRED_MESSAGE),
};

const passwordsMatch = (data: { newPassword: string; confirmPassword: string }): boolean =>
  data.confirmPassword === data.newPassword;

export const setPasswordSchema = z
  .object(passwordPairShape)
  .refine(passwordsMatch, { message: PASSWORD_MISMATCH_MESSAGE, path: ['confirmPassword'] });
export type SetPasswordFormData = z.infer<typeof setPasswordSchema>;

// Tài khoản đang bị buộc đổi mật khẩu chỉ cần mật khẩu mới; tài khoản đã có mật khẩu phải nhập đúng mật khẩu hiện tại.
export function changePasswordSchema(requireCurrentPassword: boolean) {
  return z
    .object({
      ...passwordPairShape,
      currentPassword: requireCurrentPassword
        ? z.string().min(1, CURRENT_PASSWORD_REQUIRED_MESSAGE)
        : z.string().optional(),
    })
    .refine(passwordsMatch, { message: PASSWORD_MISMATCH_MESSAGE, path: ['confirmPassword'] });
}
export type ChangePasswordFormData = z.infer<ReturnType<typeof changePasswordSchema>>;

export interface PasswordServerErrors {
  // Thông điệp của server cho từng trường (`details.fields`).
  readonly fields: Readonly<Record<string, string>>;
  // `details.reason` khi server trả mã lý do riêng, vd `PASSWORD_UNCHANGED`.
  readonly reason: string | undefined;
}

const hasStringValues = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Đổi lỗi của server thành thông điệp theo trường; `null` khi không phải lỗi API hoặc không có `details`.
export function passwordServerErrorsOf(error: unknown): PasswordServerErrors | null {
  if (!(error instanceof ApiErrorException)) return null;
  const details = error.apiError.details ?? {};
  const rawFields = hasStringValues(details.fields) ? details.fields : {};
  const fields = Object.fromEntries(
    Object.entries(rawFields).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  );
  return { fields, reason: typeof details.reason === 'string' ? details.reason : undefined };
}
