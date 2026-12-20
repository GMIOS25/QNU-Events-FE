import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchAdminUnits, issueActivationLink, issueResetLink } from '../api/admin';
import type { AdminCredentialLinkResponse, AdminDepartmentDto } from '../features/admin/types';

const HTTP_OK = 200;
const USER_ID = 'u-1';
const USERS_PATH = '/api/v1/admin/users';
const DEPARTMENTS_PATH = '/api/v1/admin/departments';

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

const activationLink: AdminCredentialLinkResponse = {
  userId: USER_ID,
  purpose: 'ACTIVATION',
  link: 'http://localhost:5173/set-password?token=abc&purpose=ACTIVATION',
  expiresAt: '2026-12-23T00:00:00Z',
  email: null,
};

const departments: AdminDepartmentDto[] = [
  {
    id: 'dep-2',
    code: 'K_QT',
    name: 'Khoa Kinh tế',
    parentId: null,
    isAcademicFaculty: true,
  },
  {
    id: 'dep-1',
    code: 'K_CNTT',
    name: 'Khoa Công nghệ thông tin',
    parentId: null,
    isAcademicFaculty: true,
  },
];

describe('admin phát liên kết và danh sách đơn vị: hàm gọi API [QE-73]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('phát liên kết kích hoạt cho một tài khoản, không gửi thân request', async () => {
    const request = stubRequest(HTTP_OK, activationLink);

    const result = await issueActivationLink(USER_ID);

    expect(pathOf(request)).toBe(`${USERS_PATH}/${USER_ID}/activation-link`);
    expect(request.method).toBe('POST');
    expect(request.body).toBe('');
    expect(result).toEqual(activationLink);
  });

  it('phát liên kết đặt lại mật khẩu cho một tài khoản', async () => {
    const resetLink: AdminCredentialLinkResponse = { ...activationLink, purpose: 'PASSWORD_RESET' };
    const request = stubRequest(HTTP_OK, resetLink);

    const result = await issueResetLink(USER_ID);

    expect(pathOf(request)).toBe(`${USERS_PATH}/${USER_ID}/reset-link`);
    expect(request.method).toBe('POST');
    expect(result).toEqual(resetLink);
  });

  it('lấy danh sách đơn vị từ endpoint của quản trị và giữ nguyên thứ tự mã', async () => {
    const request = stubRequest(HTTP_OK, departments);

    const result = await fetchAdminUnits();

    expect(pathOf(request)).toBe(DEPARTMENTS_PATH);
    expect(request.method).toBe('GET');
    expect(result).toEqual([
      { id: 'dep-2', code: 'K_QT', name: 'Khoa Kinh tế' },
      { id: 'dep-1', code: 'K_CNTT', name: 'Khoa Công nghệ thông tin' },
    ]);
  });
});
