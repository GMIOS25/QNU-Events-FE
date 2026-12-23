import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { forgotPassword } from '../../api/auth';
import { ApiErrorException } from '../../api/client';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { Field } from '../../components/Field';
import { AUTH_FIELD_CLASS, AUTH_PRIMARY_BUTTON_CLASS, AuthPageShell } from './AuthPageShell';
import { NETWORK_ERROR_MESSAGE, forgotPasswordSchema, passwordServerErrorsOf } from './passwordForm';
import type { ForgotPasswordFormData } from './passwordForm';

export const ForgotPasswordPage: React.FC = () => {
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordFormData>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (data: ForgotPasswordFormData): Promise<void> => {
    setServerError(null);
    try {
      // Server trả cùng một câu cho mọi email; giao diện chỉ hiện nguyên câu đó.
      const response = await forgotPassword(data.email);
      setSentMessage(response.message);
    } catch (err) {
      const emailMessage = passwordServerErrorsOf(err)?.fields.email;
      if (emailMessage) {
        setError('email', { type: 'server', message: emailMessage });
      } else {
        setServerError(err instanceof ApiErrorException ? err.message : NETWORK_ERROR_MESSAGE);
      }
    }
  };

  return (
    <AuthPageShell
      title="Quên mật khẩu"
      description="Nhập email nhà trường đã đăng ký để nhận liên kết đặt lại mật khẩu."
    >
      {sentMessage ? (
        <div role="status" className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {sentMessage}
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          {serverError && <ErrorBanner message={serverError} onDismiss={() => setServerError(null)} />}

          <Field
            label="Email"
            type="email"
            placeholder="vd: sv001@st.qnu.edu.vn"
            autoComplete="email"
            error={errors.email?.message}
            className={errors.email ? undefined : AUTH_FIELD_CLASS}
            {...register('email')}
          />

          <div className="pt-1">
            <Button
              type="submit"
              variant="primary"
              loading={isSubmitting}
              className={AUTH_PRIMARY_BUTTON_CLASS}
            >
              Gửi liên kết
            </Button>
          </div>
        </form>
      )}

      <div className="mt-5 text-center">
        <Link to="/login" className="text-sm font-medium text-[#0789B7] hover:underline">
          Quay lại đăng nhập
        </Link>
      </div>
    </AuthPageShell>
  );
};
