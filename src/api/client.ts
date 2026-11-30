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

let tokenProvider: (() => string | null) | null = null;
let onUnauthorizedHandler: UnauthorizedHandler | null = null;

export function setTokenProvider(provider: () => string | null) {
  tokenProvider = provider;
}

export function setOnUnauthorizedHandler(handler: UnauthorizedHandler) {
  onUnauthorizedHandler = handler;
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
  return pathOnly === '/api/v1/auth/login' || pathOnly.endsWith('/auth/login');
}

export async function apiClient<T>(
  endpoint: string,
  options: RequestInit & { idempotencyKey?: string } = {}
): Promise<T> {
  const { idempotencyKey, headers: customHeaders, ...restOptions } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(customHeaders as Record<string, string>),
  };

  const token = tokenProvider ? tokenProvider() : null;
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }

  const url = resolveApiUrl(endpoint);

  const response = await fetch(url, {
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

    if (response.status === 401 && onUnauthorizedHandler && !isLoginEndpoint(url)) {
      onUnauthorizedHandler(errorData?.code);
    }

    throw new ApiErrorException(response.status, errorData);
  }

  if (isJson) {
    return response.json() as Promise<T>;
  }

  return response.text() as unknown as Promise<T>;
}

