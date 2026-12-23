import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { changePassword } from '../../api/auth';
import { ApiErrorException } from '../../api/client';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { useAuth } from './AuthContext';
import { AUTH_FIELD_CLASS, AUTH_PRIMARY_BUTTON_CLASS, AuthPageShell } from './AuthPageShell';
import {
  NETWORK_ERROR_MESSAGE,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_UNCHANGED_MESSAGE,
  changePasswordSchema,
  leavePasswordChangeNotice,
  passwordServerErrorsOf,
} from './passwordForm';
import type { ChangePasswordFormData } from './passwordForm';

// Thông báo hiện ở trang đổi mật khẩu khi tài khoản chưa có mật khẩu do người dùng đặt.
const FORCED_NOTICE =
  'Tài khoản của bạn cần đổi mật khẩu trước khi tiếp tục sử dụng. Sau khi đổi, bạn phải đăng nhập lại.';
const HOME_PATH = '/';
const UNCHANGED_REASON = 'PASSWORD_UNCHANGED';
const PASSWORD_HINT = `Từ ${PASSWORD_MIN_LENGTH} đến ${PASSWORD_MAX_LENGTH} ký tự.`;
const NOTICE_CLASS = 'p-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm';
const ALERT_CLASS = 'p-4 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm';
const TEXT_LINK_CLASS = 'text-sm font-medium text-[#0789B7] hover:underline';

export const ChangePasswordPage: React.FC = () => {
  const { user, clearSession, logout } = useAuth();
  const mustChangePassword = Boolean(user?.mustChangePassword);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordFormData>({
    resolver: zodResolver(changePasswordSchema(!mustChangePassword)),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const onSubmit = async (data: ChangePasswordFormData): Promise<void> => {
    setServerError(null);
    const input = mustChangePassword
      ? { newPassword: data.newPassword }
      : { currentPassword: data.currentPassword ?? '', newPassword: data.newPassword };
    try {
      await changePassword(input);
      // Server đã thu hồi mọi phiên của tài khoản. Xóa phiên phía client: RequireRole đưa người về trang đăng nhập
      // và để lại thông báo ở đó, vì lần chuyển hướng ấy không mang theo state của trang này.
      // Không gọi logout bằng token cũ vì nó trả 401 và kích hoạt nhánh "hết phiên".
      leavePasswordChangeNotice();
      clearSession();
    } catch (err) {
      // Sai mật khẩu hiện tại là lỗi 400 (không phải 401): báo dưới ô và giữ nguyên phiên.
      const server = passwordServerErrorsOf(err);
      if (server?.fields.currentPassword) {
        setError('currentPassword', { type: 'server', message: server.fields.currentPassword });
        return;
      }
      const newPasswordMessage =
        server?.reason === UNCHANGED_REASON ? PASSWORD_UNCHANGED_MESSAGE : server?.fields.newPassword;
      if (newPasswordMessage) {
        setError('newPassword', { type: 'server', message: newPasswordMessage });
        return;
      }
      setServerError(err instanceof ApiErrorException ? err.message : NETWORK_ERROR_MESSAGE);
    }
  };

  return (
    <AuthPageShell
      title="Đổi mật khẩu"
      description="Sau khi đổi mật khẩu, mọi thiết bị của tài khoản phải đăng nhập lại."
    >
      {mustChangePassword && (
        <div role="status" className={`${NOTICE_CLASS} mb-4`}>
          {FORCED_NOTICE}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError && (
          <div role="alert" className={ALERT_CLASS}>
            <p className="font-medium text-red-900">{serverError}</p>
          </div>
        )}

        {!mustChangePassword && (
          <Field
            label="Mật khẩu hiện tại"
            type="password"
            autoComplete="current-password"
            error={errors.currentPassword?.message}
            className={errors.currentPassword ? undefined : AUTH_FIELD_CLASS}
            {...register('currentPassword')}
          />
        )}

        <Field
          label="Mật khẩu mới"
          type="password"
          autoComplete="new-password"
          hint={PASSWORD_HINT}
          error={errors.newPassword?.message}
          className={errors.newPassword ? undefined : AUTH_FIELD_CLASS}
          {...register('newPassword')}
        />

        <Field
          label="Nhập lại mật khẩu mới"
          type="password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          className={errors.confirmPassword ? undefined : AUTH_FIELD_CLASS}
          {...register('confirmPassword')}
        />

        <div className="pt-1 space-y-3">
          <Button
            type="submit"
            variant="primary"
            loading={isSubmitting}
            className={AUTH_PRIMARY_BUTTON_CLASS}
          >
            Đổi mật khẩu
          </Button>
          {mustChangePassword ? (
            <Button type="button" variant="outline" className="w-full" onClick={() => void logout()}>
              Đăng xuất
            </Button>
          ) : (
            <div className="text-center">
              <Link to={HOME_PATH} className={TEXT_LINK_CLASS}>
                Quay lại
              </Link>
            </div>
          )}
        </div>
      </form>
    </AuthPageShell>
  );
};
