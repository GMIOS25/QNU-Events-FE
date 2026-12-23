import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../features/auth/AuthContext';
import type { UserInfo } from '../features/auth/types';

const TOKEN_KEY = 'qnu_events_access_token';
const USER_KEY = 'qnu_events_user_info';
const HTTP_OK = 200;

const userInfo: UserInfo = {
  id: 'u-1',
  loginId: 'sv001',
  fullName: 'Trần Sinh Viên 1',
  roles: ['STUDENT'],
  mustChangePassword: false,
};

function AuthProbe(): React.JSX.Element {
  const { user, clearSession } = useAuth();
  return (
    <div>
      <p>Người dùng: {user?.fullName ?? 'chưa đăng nhập'}</p>
      <button type="button" onClick={clearSession}>
        Xóa phiên
      </button>
    </div>
  );
}

function renderProvider(): void {
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AuthProvider>
          <AuthProbe />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('AuthContext.clearSession [QE-73]', () => {
  beforeEach(() => {
    sessionStorage.clear();
    sessionStorage.setItem(TOKEN_KEY, 'token-cu');
    sessionStorage.setItem(USER_KEY, JSON.stringify(userInfo));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(userInfo), {
        status: HTTP_OK,
        headers: { 'Content-Type': 'application/json' },
      })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('is offered by useAuth and removes the signed-in person from the page and from storage', async () => {
    renderProvider();

    expect(await screen.findByText('Người dùng: Trần Sinh Viên 1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Xóa phiên' }));

    expect(await screen.findByText('Người dùng: chưa đăng nhập')).toBeInTheDocument();
    expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(sessionStorage.getItem(USER_KEY)).toBeNull();
    await waitFor(() => expect(screen.queryByText('Trần Sinh Viên 1')).not.toBeInTheDocument());
  });
});
