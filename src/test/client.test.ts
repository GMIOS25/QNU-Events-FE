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
});
