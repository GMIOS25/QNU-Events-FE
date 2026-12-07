import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, RequireRole, useAuth } from '../features/auth/AuthContext';
import { apiClient } from '../api/client';

function LogoutButton() {
  const { logout, isLoading } = useAuth();
  if (isLoading) return null;
  return <button onClick={() => logout()}>Đăng xuất</button>;
}

function LoginAndImmediateFetchButton({ remember = false }: { remember?: boolean }) {
  const { login } = useAuth();
  const handleClick = async () => {
    await login('sv001', 'Demo@12345', remember);
    // Ngay sau khi login() resolve, request kế tiếp phải gắn Bearer token đồng bộ (BUG-18)
    await apiClient('/api/v1/events');
  };
  return <button onClick={handleClick}>Đăng nhập ngay</button>;
}

function SessionNoticeViewer() {
  const { sessionNotice, user } = useAuth();
  return (
    <div>
      <span data-testid="user-state">{user ? user.loginId : 'ANONYMOUS'}</span>
      {sessionNotice && <span data-testid="session-notice">{`${sessionNotice.code}:${sessionNotice.message}`}</span>}
    </div>
  );
}

describe('AuthProvider session cleanup & token sync', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('clears cached query data on logout so the next user cannot see it', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // Dữ liệu lịch sử của người dùng trước còn nằm trong cache
    queryClient.setQueryData(['history', 'summary'], { content: [{ eventId: 'evt-of-previous-user' }] });

    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <LogoutButton />
        </AuthProvider>
      </QueryClientProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() => {
      expect(queryClient.getQueryData(['history', 'summary'])).toBeUndefined();
    });
  });

  it('updates tokenProvider synchronously during login before follow-up API calls (BUG-18)', async () => {
    const capturedAuthHeaders: Array<string | null> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      if (url.endsWith('/api/v1/auth/login')) {
        return new Response(
          JSON.stringify({
            accessToken: 'fresh_jwt_token_123',
            expiresAt: '2026-11-25T00:00:00Z',
            user: { id: 'std-1', loginId: 'sv001', fullName: 'SV 1', roles: ['STUDENT'] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      capturedAuthHeaders.push(headers.get('Authorization'));
      return new Response(JSON.stringify({ content: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <LoginAndImmediateFetchButton />
        </AuthProvider>
      </QueryClientProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Đăng nhập ngay' }));

    await waitFor(() => {
      expect(capturedAuthHeaders).toContain('Bearer fresh_jwt_token_123');
    });
  });

  it('stores token only in sessionStorage and keeps localStorage free of raw JWT even when remember=true', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/v1/auth/login')) {
        return new Response(
          JSON.stringify({
            accessToken: 'fresh_jwt_token_123',
            expiresAt: '2026-11-25T00:00:00Z',
            user: { id: 'std-1', loginId: 'sv001', fullName: 'SV 1', roles: ['STUDENT'] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ content: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <LoginAndImmediateFetchButton remember={true} />
        </AuthProvider>
      </QueryClientProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Đăng nhập ngay' }));

    await waitFor(() => {
      expect(sessionStorage.getItem('qnu_events_access_token')).toBe('fresh_jwt_token_123');
    });
    expect(localStorage.getItem('qnu_events_access_token')).toBeNull();
    expect(localStorage.getItem('qnu_events_user_info')).toBeNull();
  });

  it('propagates SESSION_EXPIRED notice when authenticated session fails with 401', async () => {
    sessionStorage.setItem('qnu_events_access_token', 'stale_jwt_token');
    sessionStorage.setItem(
      'qnu_events_user_info',
      JSON.stringify({ id: 'std-1', loginId: 'sv001', fullName: 'SV 1', roles: ['STUDENT'] })
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ code: 'SESSION_EXPIRED', message: 'Phiên đăng nhập đã hết hạn.' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <SessionNoticeViewer />
        </AuthProvider>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('user-state')).toHaveTextContent('ANONYMOUS');
    });
    expect(screen.getByTestId('session-notice')).toHaveTextContent('SESSION_EXPIRED');
    expect(sessionStorage.getItem('qnu_events_access_token')).toBeNull();
  });

  it('forwards rememberMe in login payload and supports logoutAll across devices', async () => {
    let loginPayload: Record<string, unknown> | null = null;
    let calledLogoutAll = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/v1/auth/login')) {
        loginPayload = JSON.parse(String(init?.body ?? '{}'));
        return new Response(
          JSON.stringify({
            accessToken: 'jwt-remember-me',
            expiresAt: '2026-12-03T00:00:00Z',
            user: { id: 'std-1', loginId: 'sv001', fullName: 'SV 1', roles: ['STUDENT'] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/api/v1/auth/logout-all')) {
        calledLogoutAll = true;
        return new Response(null, { status: 204 });
      }
      return new Response(JSON.stringify({ content: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    function AuthActions() {
      const { login, logoutAll, user } = useAuth();
      return (
        <div>
          <span data-testid="auth-user">{user ? user.loginId : 'NONE'}</span>
          <button onClick={() => login('sv001', 'Demo@12345', true)}>Login Remember</button>
          <button onClick={() => logoutAll()}>Logout All</button>
        </div>
      );
    }

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AuthActions />
        </AuthProvider>
      </QueryClientProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Login Remember' }));
    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('sv001');
    });
    expect(loginPayload).toEqual({ loginId: 'sv001', password: 'Demo@12345', rememberMe: true });

    fireEvent.click(screen.getByRole('button', { name: 'Logout All' }));
    await waitFor(() => {
      expect(calledLogoutAll).toBe(true);
      expect(screen.getByTestId('auth-user')).toHaveTextContent('NONE');
    });
  });

  it('redirects authenticated user lacking required role to /unauthorized', async () => {
    sessionStorage.setItem('qnu_events_access_token', 'valid_token');
    sessionStorage.setItem(
      'qnu_events_user_info',
      JSON.stringify({ id: 'std-1', loginId: 'sv001', fullName: 'SV 1', roles: ['STUDENT'] })
    );
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ id: 'std-1', loginId: 'sv001', fullName: 'SV 1', roles: ['STUDENT'] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/events/new']}>
          <AuthProvider>
            <Routes>
              <Route
                path="/events/new"
                element={
                  <RequireRole roles={['EVENT_OWNER']}>
                    <div>Secret Owner Page</div>
                  </RequireRole>
                }
              />
              <Route path="/unauthorized" element={<div data-testid="unauth-page">403</div>} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByTestId('unauth-page')).toHaveTextContent('403');
  });

  it('silently refreshes and revokes session on BE when logout or logoutAll runs with an expired access token (P1-1)', async () => {
    document.cookie = 'XSRF-TOKEN=logout-xsrf-123; path=/';
    sessionStorage.setItem('qnu_events_access_token', 'expired_jwt');
    sessionStorage.setItem(
      'qnu_events_user_info',
      JSON.stringify({ id: 'std-1', loginId: 'sv001', fullName: 'SV 1', roles: ['STUDENT'] })
    );

    const logoutAuthHeaders: Array<{ url: string; auth: string | null }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({ id: 'std-1', loginId: 'sv001', fullName: 'SV 1', roles: ['STUDENT'] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        return new Response(
          JSON.stringify({
            accessToken: 'fresh_for_logout',
            expiresAt: '2026-12-08T01:00:00Z',
            user: { id: 'std-1', loginId: 'sv001', fullName: 'SV 1', roles: ['STUDENT'] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/api/v1/auth/logout') || url.endsWith('/api/v1/auth/logout-all')) {
        const auth = headers.get('Authorization');
        logoutAuthHeaders.push({ url, auth });
        if (auth === 'Bearer expired_jwt') {
          return new Response(
            JSON.stringify({ code: 'SESSION_EXPIRED', message: 'Phiên đăng nhập đã hết hạn.' }),
            { status: 401, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(null, { status: 204 });
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    function Actions() {
      const { logout, sessionNotice, user } = useAuth();
      return (
        <div>
          <span data-testid="state">{user ? user.loginId : 'LOGGED_OUT'}</span>
          <span data-testid="notice">{sessionNotice ? sessionNotice.code : 'NONE'}</span>
          <button onClick={() => logout()}>Đăng xuất ngay</button>
        </div>
      );
    }

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Actions />
        </AuthProvider>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('sv001'));
    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất ngay' }));

    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('LOGGED_OUT'));
    expect(screen.getByTestId('notice')).toHaveTextContent('NONE');
    expect(logoutAuthHeaders).toEqual([
      { url: '/api/v1/auth/logout', auth: 'Bearer expired_jwt' },
      { url: '/api/v1/auth/logout', auth: 'Bearer fresh_for_logout' },
    ]);
    document.cookie = 'XSRF-TOKEN=; max-age=0; path=/';
  });
});
