import { beforeEach, describe, expect, it, vi } from 'vitest';
import { activateAccount, changePassword, forgotPassword, resetPassword } from '../api/auth';
import { ApiErrorException } from '../api/client';

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NO_CONTENT = 204;
const NEW_PASSWORD = 'Mat-khau-moi-2026';
const CURRENT_PASSWORD = 'Mat-khau-cu-2026';
const EMAIL = 'sv001@st.qnu.edu.vn';
const TOKEN = 'token-mot-lan';

interface CapturedRequest {
  url: string;
  method: string;
  body: string;
}

function stubRequest(status: number, body?: unknown): CapturedRequest {
  const request: CapturedRequest = { url: '', method: '', body: '' };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    request.url = typeof input === 'string' ? input : input.toString();
    request.method = init?.method ?? 'GET';
    request.body = typeof init?.body === 'string' ? init.body : '';
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    });
  });
  return request;
}

const pathOf = (request: CapturedRequest): string => new URL(request.url, 'http://localhost').pathname;

describe('mật khẩu: hàm gọi API [QE-73]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('đổi mật khẩu chỉ với mật khẩu mới khi tài khoản đang bị buộc đổi', async () => {
    const request = stubRequest(HTTP_NO_CONTENT);

    const result = await changePassword({ newPassword: NEW_PASSWORD });

    expect(pathOf(request)).toBe('/api/v1/auth/change-password');
    expect(request.method).toBe('POST');
    expect(JSON.parse(request.body)).toEqual({ newPassword: NEW_PASSWORD });
    expect(result).toBeUndefined();
  });

  it('đổi mật khẩu kèm mật khẩu hiện tại khi tài khoản đã có mật khẩu', async () => {
    const request = stubRequest(HTTP_NO_CONTENT);

    await changePassword({ currentPassword: CURRENT_PASSWORD, newPassword: NEW_PASSWORD });

    expect(JSON.parse(request.body)).toEqual({ currentPassword: CURRENT_PASSWORD, newPassword: NEW_PASSWORD });
  });

  it('quên mật khẩu: gửi email và trả về nguyên câu thông báo của server', async () => {
    const message = 'Nếu email tồn tại, hệ thống đã gửi hướng dẫn đặt lại mật khẩu.';
    const request = stubRequest(HTTP_OK, { message });

    const result = await forgotPassword(EMAIL);

    expect(pathOf(request)).toBe('/api/v1/auth/forgot-password');
    expect(request.method).toBe('POST');
    expect(JSON.parse(request.body)).toEqual({ email: EMAIL });
    expect(result).toEqual({ message });
  });

  it('đặt lại mật khẩu: gửi token và mật khẩu mới', async () => {
    const request = stubRequest(HTTP_NO_CONTENT);

    await resetPassword(TOKEN, NEW_PASSWORD);

    expect(pathOf(request)).toBe('/api/v1/auth/reset-password');
    expect(JSON.parse(request.body)).toEqual({ token: TOKEN, newPassword: NEW_PASSWORD });
  });

  it('kích hoạt tài khoản: gửi token và mật khẩu mới', async () => {
    const request = stubRequest(HTTP_NO_CONTENT);

    await activateAccount(TOKEN, NEW_PASSWORD);

    expect(pathOf(request)).toBe('/api/v1/auth/activate');
    expect(JSON.parse(request.body)).toEqual({ token: TOKEN, newPassword: NEW_PASSWORD });
  });

  it('giữ nguyên lỗi của server kèm trường bị báo sai', async () => {
    stubRequest(HTTP_BAD_REQUEST, {
      code: 'VALIDATION_FAILED',
      message: 'Mật khẩu hiện tại không đúng.',
      details: { fields: { currentPassword: 'Mật khẩu hiện tại không đúng.' } },
    });

    const attempt = changePassword({ currentPassword: 'sai', newPassword: NEW_PASSWORD });

    await expect(attempt).rejects.toMatchObject({
      name: 'ApiErrorException',
      status: HTTP_BAD_REQUEST,
      apiError: {
        code: 'VALIDATION_FAILED',
        message: 'Mật khẩu hiện tại không đúng.',
        details: { fields: { currentPassword: 'Mật khẩu hiện tại không đúng.' } },
      },
    } satisfies Partial<ApiErrorException>);
  });
});
