import React, { useEffect, useId, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Copy, KeyRound } from 'lucide-react';
import { issueActivationLink, issueResetLink } from '../../api/admin';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { formatDateTime } from '../../lib/time';
import { useDialogFocus } from './useDialogFocus';
import type { AdminCredentialLinkResponse, AdminCredentialPurpose, AdminUser } from './types';

const FIRST_FIELD_SELECTOR = 'input[type="radio"]';
const LINK_FAILED_MESSAGE = 'Không phát được liên kết. Vui lòng thử lại.';
const COPY_TEXT = 'Sao chép';
const COPIED_TEXT = 'Đã sao chép';
const EXPIRY_PREFIX = 'Hiệu lực tới ';
const NO_EMAIL_NOTE = 'Tài khoản không có email nên liên kết chỉ hiện ở đây.';
const NO_EMAIL_GUIDE = 'Hãy sao chép liên kết và gửi cho người dùng qua kênh khác.';
const LINK_INPUT_CLASS =
  'w-full px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:border-blue-500 focus:ring-blue-200';
const CHOICE_CLASS = 'flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors';
const CHOICE_IDLE_CLASS = 'border-slate-200 hover:bg-slate-50';
const CHOICE_PICKED_CLASS = 'border-blue-400 bg-blue-50/60';

type CredentialLinkView =
  | { readonly state: 'choose' }
  | { readonly state: 'error' }
  | { readonly state: 'result'; readonly link: AdminCredentialLinkResponse };

interface CredentialLinkDialogProps {
  readonly user: AdminUser;
  readonly onClose: () => void;
}

// Mỗi loại liên kết gọi đúng một endpoint của hợp đồng QE-73.
function issueLink(userId: string, purpose: AdminCredentialPurpose): Promise<AdminCredentialLinkResponse> {
  return purpose === 'ACTIVATION' ? issueActivationLink(userId) : issueResetLink(userId);
}

// Chỉ dùng nguyên câu của server. Không mượn `describeApiError` của phân công lớp: hàm đó còn dịch
// cả mã lỗi riêng của màn hình khác (VERSION_CONFLICT) thành câu không liên quan ở đây.
function refusalMessageOf(error: unknown): string {
  const message = (error as { apiError?: { message?: unknown } } | null)?.apiError?.message;
  return typeof message === 'string' && message ? message : LINK_FAILED_MESSAGE;
}

interface LinkIssueState {
  readonly data: AdminCredentialLinkResponse | undefined;
  readonly isError: boolean;
}

// Mỗi màn của hộp thoại là một nhánh trở về sớm.
function linkViewOf(issue: LinkIssueState): CredentialLinkView {
  if (issue.data) return { state: 'result', link: issue.data };
  if (issue.isError) return { state: 'error' };
  return { state: 'choose' };
}

const TITLES: Readonly<Record<CredentialLinkView['state'], (name: string) => string>> = {
  choose: (name) => `Phát liên kết cho ${name}`,
  error: (name) => `Phát liên kết cho ${name}`,
  result: () => 'Liên kết đã được phát',
};

const DESCRIPTIONS: Readonly<Record<CredentialLinkView['state'], string>> = {
  choose:
    'Liên kết hiện một lần sau khi phát, được gửi tới email của tài khoản nếu có và được ghi vào nhật ký kiểm toán.',
  error: 'Liên kết chưa được phát.',
  result: 'Liên kết chỉ hiển thị lần này. Hãy sao chép và gửi cho người dùng trước khi đóng.',
};

interface ChoiceTexts {
  readonly label: string;
  readonly hint: string;
}

const CHOICES: Readonly<Record<AdminCredentialPurpose, ChoiceTexts>> = {
  ACTIVATION: { label: 'Kích hoạt tài khoản', hint: 'Dành cho tài khoản chưa có mật khẩu.' },
  PASSWORD_RESET: { label: 'Đặt lại mật khẩu', hint: 'Dành cho tài khoản đã có mật khẩu.' },
};

const PURPOSES: readonly AdminCredentialPurpose[] = ['ACTIVATION', 'PASSWORD_RESET'];

// Hộp thoại phát liên kết kích hoạt hoặc đặt lại mật khẩu cho một tài khoản; trang chỉ dựng nó khi có tài khoản đang chọn.
export const CredentialLinkDialog: React.FC<CredentialLinkDialogProps> = ({ user, onClose }) => {
  const titleId = useId();
  const descriptionId = useId();
  const linkId = useId();
  const choiceId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const [purpose, setPurpose] = useState<AdminCredentialPurpose | null>(null);
  const [copied, setCopied] = useState(false);

  const issueMutation = useMutation({
    mutationFn: (chosen: AdminCredentialPurpose) => issueLink(user.id, chosen),
  });

  // Liên kết chỉ hiện một lần: khi đã có liên kết, chỉ nút "Đóng" mới đóng được hộp thoại.
  const locked = issueMutation.isPending || Boolean(issueMutation.data);
  const view = linkViewOf(issueMutation);

  useDialogFocus(panelRef, { firstFieldSelector: FIRST_FIELD_SELECTOR, locked, onClose });

  // Đổi màn thì nút vừa bấm bị tháo ra, nên đưa focus vào phần tử đầu của màn mới.
  useEffect(() => {
    if (view.state === 'result') linkInputRef.current?.focus();
    else if (view.state === 'choose') {
      panelRef.current?.querySelector<HTMLElement>(FIRST_FIELD_SELECTOR)?.focus();
    }
  }, [view.state, panelRef]);

  const handleIssue = (): void => {
    if (purpose) issueMutation.mutate(purpose);
  };

  const handleRetry = (): void => {
    setPurpose(null);
    issueMutation.reset();
  };

  const copyLink = async (): Promise<void> => {
    const link = issueMutation.data?.link;
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Trình duyệt không cho ghi clipboard: chọn sẵn liên kết để admin tự nhấn Ctrl+C.
      linkInputRef.current?.focus();
      linkInputRef.current?.select();
    }
  };

  const renderBody = (): React.ReactNode => {
    if (view.state === 'result') {
      const { link } = view;
      return (
        <>
          <label htmlFor={linkId} className="block text-sm font-medium text-slate-700">
            Liên kết
          </label>
          <input
            ref={linkInputRef}
            id={linkId}
            readOnly
            value={link.link}
            onFocus={(event) => event.target.select()}
            className={`${LINK_INPUT_CLASS} mt-1 font-mono break-all`}
          />
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-live="polite"
              onClick={() => void copyLink()}
              icon={<Copy className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              {copied ? COPIED_TEXT : COPY_TEXT}
            </Button>
            <p className="text-xs text-slate-600">
              {EXPIRY_PREFIX}
              {formatDateTime(link.expiresAt)}
            </p>
          </div>
          <p className="mt-3 text-sm text-slate-600">
            {link.email ? `Liên kết cũng đã được gửi tới ${link.email}.` : NO_EMAIL_NOTE}
          </p>
          {!link.email && <p className="text-xs text-slate-500">{NO_EMAIL_GUIDE}</p>}
          <div className="mt-6 flex justify-end">
            <Button type="button" onClick={onClose}>
              Đóng
            </Button>
          </div>
        </>
      );
    }
    if (view.state === 'error') {
      return (
        <>
          <ErrorBanner message={refusalMessageOf(issueMutation.error)} className="mb-4" />
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose}>
              Đóng
            </Button>
            <Button type="button" onClick={handleRetry}>
              Chọn lại
            </Button>
          </div>
        </>
      );
    }
    return (
      <>
        <fieldset className="mb-6">
          <legend className="text-sm font-medium text-slate-700 mb-2">Loại liên kết</legend>
          <div className="space-y-2">
            {PURPOSES.map((candidate) => {
              const texts = CHOICES[candidate];
              return (
                <label
                  key={candidate}
                  className={`${CHOICE_CLASS} ${
                    purpose === candidate ? CHOICE_PICKED_CLASS : CHOICE_IDLE_CLASS
                  }`}
                >
                  <input
                    type="radio"
                    name={choiceId}
                    value={candidate}
                    checked={purpose === candidate}
                    onChange={() => setPurpose(candidate)}
                    aria-labelledby={`${choiceId}-${candidate}-label`}
                    aria-describedby={`${choiceId}-${candidate}-hint`}
                    className="mt-0.5 h-4 w-4 text-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    <span
                      id={`${choiceId}-${candidate}-label`}
                      className="block text-sm font-medium text-slate-900"
                    >
                      {texts.label}
                    </span>
                    <span
                      id={`${choiceId}-${candidate}-hint`}
                      className="block text-xs text-slate-500"
                    >
                      {texts.hint}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={issueMutation.isPending}>
            Hủy
          </Button>
          <Button
            type="button"
            disabled={purpose === null || issueMutation.isPending}
            loading={issueMutation.isPending}
            onClick={handleIssue}
          >
            Phát liên kết
          </Button>
        </div>
      </>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClick={(event) => {
        if (event.target === event.currentTarget && !locked) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs"
    >
      <div className="w-full max-w-md bg-white rounded-2xl p-6 shadow-xl border border-slate-200">
        <div ref={panelRef} tabIndex={-1} className="focus:outline-none">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-full flex items-center justify-center bg-blue-100 text-blue-600">
              <KeyRound className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 id={titleId} className="text-lg font-semibold text-slate-900">
              {TITLES[view.state](user.fullName)}
            </h3>
          </div>
          <p id={descriptionId} className="text-sm text-slate-600 mb-6">
            {DESCRIPTIONS[view.state]}
          </p>
          {renderBody()}
        </div>
      </div>
    </div>
  );
};
