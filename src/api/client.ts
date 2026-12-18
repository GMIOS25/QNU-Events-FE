import type { LoginResponse } from '../features/auth/types';

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  traceId?: string;
  timestamp?: string;
}

export class ApiErrorException extends Error {
  public readonly apiError: ApiError;
  public readonly status: number;

  constructor(status: number, apiError: ApiError) {
    super(apiError.message || `Lỗi máy chủ (${status})`);
    this.name = 'ApiErrorException';
    this.status = status;
    this.apiError = apiError;
  }
}

type UnauthorizedHandler = (reasonCode?: string) => void;
type TokenRefreshedHandler = (response: LoginResponse) => void;

let tokenProvider: (() => string | null) | null = null;
let onUnauthorizedHandler: UnauthorizedHandler | null = null;
let onTokenRefreshedHandler: TokenRefreshedHandler | null = null;
let inflightRefreshPromise: Promise<LoginResponse | null> | null = null;

export function setTokenProvider(provider: () => string | null) {
  tokenProvider = provider;
}

export function setOnUnauthorizedHandler(handler: UnauthorizedHandler) {
  onUnauthorizedHandler = handler;
}

export function setOnTokenRefreshedHandler(handler: TokenRefreshedHandler | null) {
  onTokenRefreshedHandler = handler;
}

export function getCookie(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) {
    return null;
  }
  const cookies = document.cookie.split(';');
  for (const part of cookies) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const cookieName = trimmed.slice(0, eqIdx);
    if (cookieName === name) {
      try {
        return decodeURIComponent(trimmed.slice(eqIdx + 1));
      } catch {
        return trimmed.slice(eqIdx + 1);
      }
    }
  }
  return null;
}

export function resolveApiUrl(
  endpoint: string,
  rawBaseUrl: string = import.meta.env.VITE_API_URL ?? ''
): string {
  if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
    return endpoint;
  }

  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const base = rawBaseUrl.trim().replace(/\/+$/, '');
  if (!base) {
    return normalizedEndpoint;
  }

  if (base.startsWith('/')) {
    if (normalizedEndpoint === base || normalizedEndpoint.startsWith(`${base}/`)) {
      return normalizedEndpoint;
    }
    return `${base}${normalizedEndpoint}`;
  }

  try {
    const parsedBase = new URL(base);
    const basePath = parsedBase.pathname.replace(/\/+$/, '');
    if (basePath && (normalizedEndpoint === basePath || normalizedEndpoint.startsWith(`${basePath}/`))) {
      return `${base}${normalizedEndpoint.slice(basePath.length)}`;
    }
    return `${base}${normalizedEndpoint}`;
  } catch {
    return `${base}${normalizedEndpoint}`;
  }
}

function isLoginEndpoint(targetUrl: string): boolean {
  const pathOnly = targetUrl.split(/[?#]/)[0].replace(/\/+$/, '');
  return (
    pathOnly === '/api/v1/auth/login' ||
    pathOnly.endsWith('/auth/login') ||
    pathOnly === '/api/v1/auth/google' ||
    pathOnly.endsWith('/auth/google')
  );
}

function isLogoutEndpoint(targetUrl: string): boolean {
  const pathOnly = targetUrl.split(/[?#]/)[0].replace(/\/+$/, '');
  return (
    pathOnly === '/api/v1/auth/logout' ||
    pathOnly.endsWith('/auth/logout') ||
    pathOnly === '/api/v1/auth/logout-all' ||
    pathOnly.endsWith('/auth/logout-all')
  );
}

function isRefreshExcludedEndpoint(targetUrl: string): boolean {
  const pathOnly = targetUrl.split(/[?#]/)[0].replace(/\/+$/, '');
  return (
    isLoginEndpoint(targetUrl) ||
    isLogoutEndpoint(targetUrl) ||
    pathOnly === '/api/v1/auth/refresh' ||
    pathOnly.endsWith('/auth/refresh')
  );
}

export async function refreshAuthSession(
  options: { notifyListener?: boolean } = {}
): Promise<LoginResponse | null> {
  if (inflightRefreshPromise) {
    return inflightRefreshPromise;
  }

  const xsrfToken = getCookie('XSRF-TOKEN');
  if (!xsrfToken) {
    return null;
  }

  const shouldNotify = options.notifyListener !== false;

  inflightRefreshPromise = (async () => {
    try {
      const response = await fetch(resolveApiUrl('/api/v1/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-XSRF-TOKEN': xsrfToken,
        },
      });
      if (!response.ok) {
        return null;
      }
      const data = (await response.json()) as LoginResponse;
      if (data?.accessToken) {
        if (shouldNotify) {
          onTokenRefreshedHandler?.(data);
        }
        return data;
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightRefreshPromise = null;
    }
  })();

  return inflightRefreshPromise;
}

export async function apiClient<T>(
  endpoint: string,
  options: RequestInit & { idempotencyKey?: string; _retriedAfterRefresh?: boolean } = {}
): Promise<T> {
  const { idempotencyKey, headers: customHeaders, _retriedAfterRefresh, ...restOptions } = options;

  const isFormData = typeof FormData !== 'undefined' && restOptions.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(customHeaders as Record<string, string>),
  };

  if (!headers['Authorization']) {
    const token = tokenProvider ? tokenProvider() : null;
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }

  const url = resolveApiUrl(endpoint);

  const response = await fetch(url, {
    credentials: 'include',
    ...restOptions,
    headers,
  });

  if (response.status === 204) {
    return {} as T;
  }

  const contentType = response.headers.get('content-type');
  const isJson = contentType && contentType.includes('application/json');

  if (!response.ok) {
    let errorData: ApiError = {
      code: 'UNKNOWN_ERROR',
      message: `Yêu cầu thất bại với mã trạng thái ${response.status}`,
    };

    if (isJson) {
      try {
        errorData = await response.json();
      } catch {
        // Fallback to default errorData
      }
    }

    if (
      response.status === 401 &&
      !_retriedAfterRefresh &&
      !isRefreshExcludedEndpoint(url) &&
      getCookie('XSRF-TOKEN')
    ) {
      const refreshed = await refreshAuthSession();
      if (refreshed?.accessToken) {
        return apiClient<T>(endpoint, {
          ...options,
          _retriedAfterRefresh: true,
          headers: {
            ...(customHeaders as Record<string, string>),
            Authorization: `Bearer ${refreshed.accessToken}`,
          },
        });
      }
    }

    if (response.status === 401 && onUnauthorizedHandler && !isLoginEndpoint(url) && !isLogoutEndpoint(url)) {
      onUnauthorizedHandler(errorData?.code);
    }

    throw new ApiErrorException(response.status, errorData);
  }

  if (isJson) {
    return response.json() as Promise<T>;
  }

  return response.text() as unknown as Promise<T>;
}

export interface BlobResponse {
  blob: Blob;
  headers: Headers;
  status: number;
}

/**
 * Performs an authenticated binary fetch and returns the Blob together with response
 * headers and status (e.g., {@code Content-Disposition}, {@code X-Export-Row-Count}),
 * reusing the same token injection, silent 401 refresh, and error parsing as {@link apiClient}.
 */
export async function apiClientBlobWithMeta(
  endpoint: string,
  options: RequestInit & { _retriedAfterRefresh?: boolean } = {}
): Promise<BlobResponse> {
  const { headers: customHeaders, _retriedAfterRefresh, ...restOptions } = options;

  const headers: Record<string, string> = {
    ...(customHeaders as Record<string, string>),
  };

  if (!headers['Authorization']) {
    const token = tokenProvider ? tokenProvider() : null;
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  const url = resolveApiUrl(endpoint);
  const response = await fetch(url, {
    credentials: 'include',
    cache: 'no-store',
    ...restOptions,
    headers,
  });

  if (!response.ok) {
    const contentType = response.headers.get('content-type');
    const isJson = contentType && contentType.includes('application/json');
    let errorData: ApiError = {
      code: 'UNKNOWN_ERROR',
      message: `Yêu cầu thất bại với mã trạng thái ${response.status}`,
    };

    if (isJson) {
      try {
        errorData = await response.json();
      } catch {
        // Fallback to default errorData
      }
    }

    if (
      response.status === 401 &&
      !_retriedAfterRefresh &&
      !isRefreshExcludedEndpoint(url) &&
      getCookie('XSRF-TOKEN')
    ) {
      const refreshed = await refreshAuthSession();
      if (refreshed?.accessToken) {
        return apiClientBlobWithMeta(endpoint, {
          ...options,
          _retriedAfterRefresh: true,
          headers: {
            ...(customHeaders as Record<string, string>),
            Authorization: `Bearer ${refreshed.accessToken}`,
          },
        });
      }
    }

    if (response.status === 401 && onUnauthorizedHandler && !isLoginEndpoint(url) && !isLogoutEndpoint(url)) {
      onUnauthorizedHandler(errorData?.code);
    }

    throw new ApiErrorException(response.status, errorData);
  }

  return {
    blob: await response.blob(),
    headers: response.headers,
    status: response.status,
  };
}

/**
 * Performs an authenticated binary fetch (e.g., private evidence image streams with
 * {@code Cache-Control: private, no-store}), reusing the same token injection,
 * silent 401 refresh, and error parsing as {@link apiClient}.
 */
export async function apiClientBlob(
  endpoint: string,
  options: RequestInit & { _retriedAfterRefresh?: boolean } = {}
): Promise<Blob> {
  const { blob } = await apiClientBlobWithMeta(endpoint, options);
  return blob;
}
