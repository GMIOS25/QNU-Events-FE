import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  AdminUnitsUnavailableError,
  fetchAdminUnits,
  fetchAdminUsers,
  grantUserRole,
  lockUser,
  revokeUserRole,
  unlockUser,
} from '../api/admin';
import { ApiErrorException } from '../api/client';
import type { AdminUser, AdminUserChangeResponse, AdminUserPage } from '../features/admin/types';

const HTTP_OK = 200;
const HTTP_FORBIDDEN = 403;
const FIRST_PAGE = 0;
const SECOND_PAGE = 1;
const PAGE_SIZE = 20;
const USER_ID = 'u-1';
const USERS_PATH = '/api/v1/admin/users';
const UNIT_ID = 'unit-1';
const REASON = 'Phụ trách sự kiện của khoa';
const REVOKED_SESSIONS = 2;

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

function pathOf(request: CapturedRequest): string {
  return new URL(request.url, 'http://localhost').pathname;
}

function searchParamsOf(request: CapturedRequest): Record<string, string> {
  return Object.fromEntries(new URL(request.url, 'http://localhost').searchParams);
}

const adminUser: AdminUser = {
  id: USER_ID,
  loginId: 'sv001',
  fullName: 'Trần Sinh Viên 1',
  studentCode: '4901040001',
  email: 'sv001@qnu.edu.vn',
  classId: 'cls-1',
  className: 'K49 Công nghệ thông tin 1',
  roles: ['STUDENT'],
  status: 'ACTIVE',
  unitId: null,
  unitName: null,
  updatedAt: '2026-12-18T01:00:00Z',
  lastChange: null,
};

const emptyPage: AdminUserPage = {
  content: [],
  totalElements: 0,
  totalPages: 0,
  size: PAGE_SIZE,
  number: FIRST_PAGE,
};

const granted: AdminUserChangeResponse = {
  user: { ...adminUser, roles: ['EVENT_OWNER', 'STUDENT'] },
  changed: true,
  revokedSessions: REVOKED_SESSIONS,
};

describe('admin users API [QE-35]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('asks for a page of accounts when no filter is given', async () => {
    const request = stubRequest(HTTP_OK, emptyPage);

    const result = await fetchAdminUsers({ page: FIRST_PAGE, size: PAGE_SIZE });

    const url = new URL(request.url, 'http://localhost');
    expect(url.pathname).toBe(USERS_PATH);
    expect(Object.fromEntries(url.searchParams)).toEqual({ page: '0', size: '20' });
    expect(request.method).toBe('GET');
    expect(result).toEqual(emptyPage);
  });

  it('passes the trimmed keyword and the role and status filters', async () => {
    const request = stubRequest(HTTP_OK, emptyPage);

    await fetchAdminUsers({
      q: '  tran  ',
      role: 'EVENT_OWNER',
      status: 'LOCKED',
      page: SECOND_PAGE,
      size: PAGE_SIZE,
    });

    expect(searchParamsOf(request)).toEqual({
      q: 'tran',
      role: 'EVENT_OWNER',
      status: 'LOCKED',
      page: '1',
      size: '20',
    });
  });

  it('drops a keyword made only of whitespace', async () => {
    const request = stubRequest(HTTP_OK, emptyPage);

    await fetchAdminUsers({ q: '   ', page: FIRST_PAGE, size: PAGE_SIZE });

    expect(searchParamsOf(request)).toEqual({ page: '0', size: '20' });
  });

  it('grants a role together with its unit scope and the reason', async () => {
    const request = stubRequest(HTTP_OK, granted);

    const result = await grantUserRole(USER_ID, {
      role: 'EVENT_OWNER',
      unitId: UNIT_ID,
      reason: REASON,
    });

    expect(request.method).toBe('POST');
    expect(pathOf(request)).toBe(`${USERS_PATH}/${USER_ID}/grant-role`);
    expect(request.body).toBe(
      JSON.stringify({ role: 'EVENT_OWNER', unitId: UNIT_ID, reason: REASON })
    );
    expect(result).toEqual(granted);
  });

  it('leaves the unit out when granting a role that needs no unit scope', async () => {
    const request = stubRequest(HTTP_OK, granted);

    await grantUserRole(USER_ID, { role: 'CVHT', reason: REASON });

    expect(pathOf(request)).toBe(`${USERS_PATH}/${USER_ID}/grant-role`);
    expect(request.body).toBe(JSON.stringify({ role: 'CVHT', reason: REASON }));
  });

  it('revokes a role with the reason', async () => {
    const request = stubRequest(HTTP_OK, granted);

    await revokeUserRole(USER_ID, { role: 'CVHT', reason: REASON });

    expect(request.method).toBe('POST');
    expect(pathOf(request)).toBe(`${USERS_PATH}/${USER_ID}/revoke-role`);
    expect(request.body).toBe(JSON.stringify({ role: 'CVHT', reason: REASON }));
  });

  it('locks an account with the reason', async () => {
    const request = stubRequest(HTTP_OK, granted);

    await lockUser(USER_ID, { reason: REASON });

    expect(request.method).toBe('POST');
    expect(pathOf(request)).toBe(`${USERS_PATH}/${USER_ID}/lock`);
    expect(request.body).toBe(JSON.stringify({ reason: REASON }));
  });

  it('unlocks an account with the reason', async () => {
    const request = stubRequest(HTTP_OK, granted);

    await unlockUser(USER_ID, { reason: REASON });

    expect(request.method).toBe('POST');
    expect(pathOf(request)).toBe(`${USERS_PATH}/${USER_ID}/unlock`);
    expect(request.body).toBe(JSON.stringify({ reason: REASON }));
  });

  it('raises the server refusal with its details', async () => {
    const error = {
      code: 'FORBIDDEN',
      message: 'Không thể khóa tài khoản của chính bạn.',
      details: { reason: 'SELF_LOCK' },
    };
    stubRequest(HTTP_FORBIDDEN, error);

    const attempt = lockUser(USER_ID, { reason: REASON });

    await expect(attempt).rejects.toMatchObject({ status: HTTP_FORBIDDEN, apiError: error });
    await expect(attempt).rejects.toBeInstanceOf(ApiErrorException);
  });

  it('reports that the unit list is not available yet, without calling the server', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await expect(fetchAdminUnits()).rejects.toBeInstanceOf(AdminUnitsUnavailableError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
