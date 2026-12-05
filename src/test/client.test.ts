import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  apiClient,
  ApiErrorException,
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
});
