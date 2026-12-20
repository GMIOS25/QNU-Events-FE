import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { activateAccount, resetPassword } from '../../api/auth';
import { ApiErrorException } from '../../api/client';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { Field } from '../../components/Field';
import { AUTH_FIELD_CLASS, AUTH_PRIMARY_BUTTON_CLASS, AuthPageShell } from './AuthPageShell';
import {
  NETWORK_ERROR_MESSAGE,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordServerErrorsOf,
  setPasswordSchema,
} from './passwordForm';
import type { SetPasswordFormData } from './passwordForm';

// Liên kết trong email có dạng /set-password?token=…&purpose=ACTIVATION | PASSWORD_RESET (A-QE73-02).
const PURPOSES = ['ACTIVATION', 'PASSWORD_RESET'] as const;
type SetPasswordPurpose = (typeof PURPOSES)[number];

const purposeOf = (value: string | null): SetPasswordPurpose | null =>
  PURPOSES.find((purpose) => purpose === value) ?? null;

interface PurposeTexts {
  readonly title: string;
  readonly description: string;
  readonly submit: string;
  readonly done: string;
}

const TEXTS: Readonly<Record<SetPasswordPurpose, PurposeTexts>> = {
  ACTIVATION: {
    title: 'Kích hoạt tài khoản',
    description: 'Chọn mật khẩu cho tài khoản của bạn.',
    submit: 'Kích hoạt tài khoản',
    done: 'Tài khoản đã được kích hoạt. Hãy đăng nhập bằng mật khẩu vừa đặt.',
  },
  PASSWORD_RESET: {
    title: 'Đặt lại mật khẩu',
    description: 'Chọn mật khẩu mới cho tài khoản của bạn.',
    submit: 'Đặt lại mật khẩu',
    done: 'Mật khẩu đã được đặt lại. Hãy đăng nhập bằng mật khẩu mới.',
  },
};

const INVALID_LINK_TITLE = 'Không thể đặt mật khẩu';
const INVALID_LINK_MESSAGE = 'Liên kết không hợp lệ hoặc bị cắt bớt.';
const INVALID_LINK_DESCRIPTION = 'Liên kết thiếu thông tin nên không thể đặt mật khẩu bằng liên kết này.';
const ACTIVATION_UNUSABLE_HINT = 'Nếu liên kết đã hết hạn, hãy liên hệ quản trị hệ thống để được cấp liên kết mới.';
const FORGOT_PAGE_PATH = '/forgot-password';
const LOGIN = 'Đăng nhập';
const BACK_TO_LOGIN = 'Quay lại đăng nhập';
const PASSWORD_HINT = `Từ ${PASSWORD_MIN_LENGTH} đến ${PASSWORD_MAX_LENGTH} ký tự.`;
// Theo hợp đồng, chỉ 400 mới là phán quyết của server về liên kết; mọi trạng thái khác không nói gì về liên kết.
const HTTP_BAD_REQUEST = 400;
const STATUS_CLASS = 'p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm';
const ALERT_CLASS = 'p-4 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm';
const LINK_BUTTON_CLASS =
  'block w-full text-center px-4 py-2 rounded-lg bg-[#0789B7] hover:bg-[#087DB4] text-white text-sm font-semibold';
const TEXT_LINK_CLASS = 'font-medium text-[#0789B7] hover:underline';

// Token chỉ dùng được một lần và mỗi purpose nhận một endpoint riêng.
const setPassword = (purpose: SetPasswordPurpose, token: string, newPassword: string): Promise<void> =>
  purpose === 'ACTIVATION' ? activateAccount(token, newPassword) : resetPassword(token, newPassword);

interface ServerRefusal {
  readonly message: string;
  // true khi server trả 400 không nhắm vào ô nhập: liên kết không còn dùng được (sai, hết hạn, đã dùng).
  readonly linkUnusable: boolean;
}

type BackLabel = typeof LOGIN | typeof BACK_TO_LOGIN;

// "Đăng nhập" là nút chính của màn đã đặt được mật khẩu; "Quay lại đăng nhập" là lối ra của màn không đặt được.
function backToLoginLink(label: BackLabel): React.JSX.Element {
  return (
    <div className="mt-5 text-center">
      <Link to="/login" className={label === LOGIN ? LINK_BUTTON_CLASS : TEXT_LINK_CLASS}>
        {label}
      </Link>
    </div>
  );
}

export const SetPasswordPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const purpose = purposeOf(searchParams.get('purpose'));
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<ServerRefusal | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SetPasswordFormData>({
    resolver: zodResolver(setPasswordSchema),
    defaultValues: { newPassword: '', confirmPassword: '' },
  });

  // Liên kết không có đủ thông tin: không có gì để gửi.
  if (!purpose || !token) {
    return (
      <AuthPageShell title={INVALID_LINK_TITLE} description={INVALID_LINK_DESCRIPTION}>
        <ErrorBanner message={INVALID_LINK_MESSAGE} />
        {backToLoginLink(BACK_TO_LOGIN)}
      </AuthPageShell>
    );
  }

  const texts = TEXTS[purpose];

  const onSubmit = async (data: SetPasswordFormData): Promise<void> => {
    setRefusal(null);
    try {
      await setPassword(purpose, token, data.newPassword);
      setDoneMessage(texts.done);
    } catch (err) {
      // Mật khẩu yếu không tiêu thụ token: báo dưới ô nhập để người dùng nhập lại trên cùng liên kết.
      const weakPassword = passwordServerErrorsOf(err)?.fields.newPassword;
      if (weakPassword) {
        setError('newPassword', { type: 'server', message: weakPassword });
        return;
      }
      // Lỗi mạng hay 5xx còn thử lại được nên không được nói rằng liên kết đã chết: xin liên kết mới
      // sẽ làm liên kết đang dùng mất hiệu lực.
      const isApiError = err instanceof ApiErrorException;
      setRefusal({
        message: isApiError ? err.message : NETWORK_ERROR_MESSAGE,
        linkUnusable: isApiError && err.status === HTTP_BAD_REQUEST,
      });
    }
  };

  // `withHint` chỉ dùng cho phán quyết "liên kết không còn dùng được".
  const renderRefusal = (withHint: boolean): React.ReactNode =>
    refusal && (
      <div role="alert" className={ALERT_CLASS}>
        <p className="font-medium text-red-900">{refusal.message}</p>
        {withHint && (
          <p className="mt-1">
            {purpose === 'PASSWORD_RESET' ? (
              <>
                Hãy yêu cầu liên kết mới ở trang{' '}
                <Link to={FORGOT_PAGE_PATH} className="font-medium underline">
                  Quên mật khẩu
                </Link>
                .
              </>
            ) : (
              ACTIVATION_UNUSABLE_HINT
            )}
          </p>
        )}
      </div>
    );

  // Mỗi màn của trang là một nhánh trở về sớm.
  const renderBody = (): React.ReactNode => {
    if (doneMessage) {
      return (
        <div>
          <div role="status" className={STATUS_CLASS}>
            {doneMessage}
          </div>
          {backToLoginLink(LOGIN)}
        </div>
      );
    }
    // Token đã dùng hoặc hết hạn: gửi lại ở trang này không bao giờ thành công.
    if (refusal?.linkUnusable) {
      return (
        <div>
          {renderRefusal(true)}
          {backToLoginLink(BACK_TO_LOGIN)}
        </div>
      );
    }
    return (
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {renderRefusal(false)}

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

        <div className="pt-1">
          <Button
            type="submit"
            variant="primary"
            loading={isSubmitting}
            className={AUTH_PRIMARY_BUTTON_CLASS}
          >
            {texts.submit}
          </Button>
        </div>
      </form>
    );
  };

  return (
    <AuthPageShell title={texts.title} description={texts.description}>
      {renderBody()}
    </AuthPageShell>
  );
};
