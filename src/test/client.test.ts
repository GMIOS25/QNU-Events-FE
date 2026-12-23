import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  apiClient,
  apiClientBlob,
  apiClientBlobWithMeta,
  ApiErrorException,
  refreshAuthSession,
  setOnTokenRefreshedHandler,
  setOnUnauthorizedHandler,
  setTokenProvider,
} from '../api/client';

describe('apiClient request URL normalization & 401 reason handling', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    setTokenProvider(() => null);
    setOnUnauthorizedHandler(() => {});
  });

  afterEach(() => {
    document.cookie = 'XSRF-TOKEN=; max-age=0; path=/';
    vi.unstubAllEnvs();
  });

  it('does NOT invoke onUnauthorizedHandler when POST /api/v1/auth/login returns 401 INVALID_CREDENTIALS', async () => {
    const onUnauthorized = vi.fn();
    setOnUnauthorizedHandler(onUnauthorized);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          code: 'INVALID_CREDENTIALS',
          message: 'Thông tin đăng nhập không chính xác.',
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(
      apiClient('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ loginId: 'sv001', password: 'wrong' }),
      })
    ).rejects.toBeInstanceOf(ApiErrorException);

    await expect(
      apiClient('/api/v1/auth/login/', {
        method: 'POST',
        body: JSON.stringify({ loginId: 'sv001', password: 'wrong' }),
      })
    ).rejects.toBeInstanceOf(ApiErrorException);

    await expect(
      apiClient('/api/v1/auth/google', {
        method: 'POST',
        body: JSON.stringify({ idToken: 'bad-google-token' }),
      })
    ).rejects.toBeInstanceOf(ApiErrorException);

    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('forwards SESSION_EXPIRED and SESSION_REVOKED reason codes to onUnauthorizedHandler on protected 401', async () => {
    const receivedReasons: Array<string | undefined> = [];
    setOnUnauthorizedHandler((reasonCode) => {
      receivedReasons.push(reasonCode);
    });

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ code: 'SESSION_EXPIRED', message: 'Phiên đăng nhập đã hết hạn.' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ code: 'SESSION_REVOKED', message: 'Phiên đăng nhập đã bị thu hồi.' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        )
      );

    await expect(apiClient('/api/v1/events')).rejects.toMatchObject({
      status: 401,
      apiError: { code: 'SESSION_EXPIRED' },
    });
    await expect(apiClient('/api/v1/me/history')).rejects.toMatchObject({
      status: 401,
      apiError: { code: 'SESSION_REVOKED' },
    });

    expect(receivedReasons).toEqual(['SESSION_EXPIRED', 'SESSION_REVOKED']);
  });

  it('normalizes VITE_API_URL cleanly without duplicating /api/v1 prefixes', async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      requestedUrls.push(typeof input === 'string' ? input : input.toString());
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.stubEnv('VITE_API_URL', '/api/v1');
    await apiClient('/api/v1/events');

    vi.stubEnv('VITE_API_URL', 'https://api.example.com/api/v1/');
    await apiClient('/api/v1/events');

    vi.stubEnv('VITE_API_URL', 'https://api.example.com/');
    await apiClient('/api/v1/events');

    vi.stubEnv('VITE_API_URL', '');
    await apiClient('api/v1/events');

    expect(requestedUrls).toEqual([
      '/api/v1/events',
      'https://api.example.com/api/v1/events',
      'https://api.example.com/api/v1/events',
      '/api/v1/events',
    ]);
  });

  it('sends credentials: include and performs single-flight refresh with X-XSRF-TOKEN on 401 before retrying once', async () => {
    let currentToken = 'expired-token';
    setTokenProvider(() => currentToken);
    document.cookie = 'XSRF-TOKEN=csrf-secret-123; path=/';

    const calls: Array<{ url: string; credentials?: RequestCredentials; xsrf?: string | null; auth?: string | null }> = [];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        credentials: init?.credentials,
        xsrf: headers.get('X-XSRF-TOKEN'),
        auth: headers.get('Authorization'),
      });

      if (url.endsWith('/api/v1/auth/refresh')) {
        currentToken = 'fresh-rotated-token';
        return new Response(
          JSON.stringify({
            accessToken: currentToken,
            expiresAt: '2026-12-03T00:00:00Z',
            user: { id: 'std-1', loginId: 'sv001', fullName: 'SV 1', roles: ['STUDENT'] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (headers.get('Authorization') === 'Bearer expired-token') {
        return new Response(
          JSON.stringify({ code: 'SESSION_EXPIRED', message: 'Phiên đăng nhập đã hết hạn.' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const data = await apiClient<{ ok: boolean }>('/api/v1/events');
    expect(data.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(calls[0].credentials).toBe('include');
    expect(calls[1].url).toBe('/api/v1/auth/refresh');
    expect(calls[1].xsrf).toBe('csrf-secret-123');
    expect(calls[2].auth).toBe('Bearer fresh-rotated-token');
  });

  it('omits Content-Type header when request body is FormData so browser sets multipart boundary (QE-42)', async () => {
    let sentContentType: string | null = 'unset';
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_input, init) => {
      const headers = new Headers(init?.headers);
      sentContentType = headers.get('Content-Type');
      return new Response(JSON.stringify({ attendanceId: 'a1', evidenceId: 'e1', status: 'PENDING' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const formData = new FormData();
    formData.append('file', new File([new Uint8Array([0xff, 0xd8, 0xff])], 'a.jpg', { type: 'image/jpeg' }));
    const res = await apiClient<{ status: string }>('/api/v1/events/1/attendance/evidence', {
      method: 'POST',
      idempotencyKey: 'idem-form-1',
      body: formData,
    });

    expect(res.status).toBe('PENDING');
    expect(sentContentType).toBeNull();
  });

  it('apiClientBlob sends Bearer token with credentials include and cache no-store, and retries once after 401 refresh (QE-43)', async () => {
    let currentToken = 'expired-blob-token';
    setTokenProvider(() => currentToken);
    document.cookie = 'XSRF-TOKEN=blob-xsrf-123; path=/';

    const calls: Array<{ url: string; cache?: RequestCache; credentials?: RequestCredentials; auth?: string | null }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        cache: init?.cache,
        credentials: init?.credentials,
        auth: headers.get('Authorization'),
      });

      if (url.endsWith('/api/v1/auth/refresh')) {
        currentToken = 'fresh-blob-token';
        return new Response(
          JSON.stringify({
            accessToken: currentToken,
            expiresAt: '2026-12-06T00:00:00Z',
            user: { id: 'bcs-1', loginId: 'bcs01', fullName: 'BCS 1', roles: ['CLASS_REPRESENTATIVE'] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (headers.get('Authorization') === 'Bearer expired-blob-token') {
        return new Response(
          JSON.stringify({ code: 'SESSION_EXPIRED', message: 'Phiên đăng nhập đã hết hạn.' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(new Uint8Array([137, 80, 78, 71]), {
        status: 200,
        headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' },
      });
    });

    const blob = await apiClientBlob('/api/v1/review/evidences/ev-1/file');
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBe(4);
    expect(calls[0]).toMatchObject({
      url: '/api/v1/review/evidences/ev-1/file',
      cache: 'no-store',
      credentials: 'include',
      auth: 'Bearer expired-blob-token',
    });
    expect(calls[1].url).toBe('/api/v1/auth/refresh');
    expect(calls[2].auth).toBe('Bearer fresh-blob-token');
  });

  it('apiClientBlob throws ApiErrorException on 403/404 without triggering onUnauthorizedHandler (QE-43)', async () => {
    const onUnauthorized = vi.fn();
    setOnUnauthorizedHandler(onUnauthorized);
    setTokenProvider(() => 'valid-token');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Không tìm thấy tệp minh chứng.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await expect(apiClientBlob('/api/v1/review/evidences/ev-missing/file')).rejects.toMatchObject({
      status: 404,
      apiError: { code: 'NOT_FOUND' },
    });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('does NOT invoke onUnauthorizedHandler when logout or logout-all returns 401 (P1-1)', async () => {
    const onUnauthorized = vi.fn();
    setOnUnauthorizedHandler(onUnauthorized);
    setTokenProvider(() => 'expired-token');

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ code: 'SESSION_EXPIRED', message: 'Phiên đăng nhập đã hết hạn.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await expect(apiClient('/api/v1/auth/logout', { method: 'POST' })).rejects.toBeInstanceOf(ApiErrorException);
    await expect(apiClient('/api/v1/auth/logout-all', { method: 'POST' })).rejects.toBeInstanceOf(
      ApiErrorException
    );
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('refreshAuthSession({ notifyListener: false }) omits onTokenRefreshedHandler callback (P1-1)', async () => {
    const onRefreshed = vi.fn();
    setOnTokenRefreshedHandler(onRefreshed);
    document.cookie = 'XSRF-TOKEN=silent-xsrf; path=/';

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          accessToken: 'silent-token',
          expiresAt: '2026-12-08T00:00:00Z',
          user: { id: 'std-1', loginId: 'sv001', fullName: 'SV 1', roles: ['STUDENT'] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const res = await refreshAuthSession({ notifyListener: false });
    expect(res?.accessToken).toBe('silent-token');
    expect(onRefreshed).not.toHaveBeenCalled();
  });

  it('apiClientBlobWithMeta returns blob, Content-Disposition/X-Export-Row-Count headers, forwards signal, and retries once after 401 refresh (QE-63)', async () => {
    let currentToken = 'expired-export-token';
    setTokenProvider(() => currentToken);
    document.cookie = 'XSRF-TOKEN=export-xsrf-123; path=/';

    const controller = new AbortController();
    const capturedSignals: Array<AbortSignal | null | undefined> = [];
    const capturedAuths: Array<string | null> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      if (url.endsWith('/api/v1/auth/refresh')) {
        currentToken = 'fresh-export-token';
        return new Response(
          JSON.stringify({
            accessToken: currentToken,
            expiresAt: '2026-12-18T12:00:00Z',
            user: { id: 'owner-1', loginId: 'owner01', fullName: 'Owner', roles: ['EVENT_OWNER'] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      capturedSignals.push(init?.signal);
      capturedAuths.push(headers.get('Authorization'));

      if (headers.get('Authorization') === 'Bearer expired-export-token') {
        return new Response(
          JSON.stringify({ code: 'SESSION_EXPIRED', message: 'Phiên đăng nhập đã hết hạn.' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(new Uint8Array([0xef, 0xbb, 0xbf, 0x53, 0x54, 0x54]), {
        status: 200,
        headers: {
          'Content-Type': 'text/csv;charset=UTF-8',
          'Content-Disposition': 'attachment; filename="event-evt-1-attendance.csv"',
          'X-Export-Row-Count': '42',
        },
      });
    });

    const result = await apiClientBlobWithMeta('/api/v1/events/evt-1/export?format=csv', {
      signal: controller.signal,
    });

    expect(result.status).toBe(200);
    expect(result.blob).toBeInstanceOf(Blob);
    expect(result.headers.get('Content-Disposition')).toBe(
      'attachment; filename="event-evt-1-attendance.csv"'
    );
    expect(result.headers.get('X-Export-Row-Count')).toBe('42');
    expect(capturedAuths).toEqual(['Bearer expired-export-token', 'Bearer fresh-export-token']);
    expect(capturedSignals).toEqual([controller.signal, controller.signal]);
  });
});
