import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from '../app/router';
import { Layout } from '../app/Layout';
import { AuthProvider, RequireRole } from '../features/auth/AuthContext';
import { OwnerRestrictionLiftPage } from '../features/restrictions/OwnerRestrictionLiftPage';
import * as restrictionsApi from '../api/restrictions';

vi.mock('../api/restrictions', () => ({
  fetchOwnerRestrictions: vi.fn(),
  liftRestriction: vi.fn(),
}));

interface RouteNode {
  path?: string;
  element?: ReactElement<{ roles?: string[]; children?: ReactElement }>;
  children?: RouteNode[];
}

function findLayoutChild(path: string): RouteNode | undefined {
  const routes = router.routes as unknown as RouteNode[];
  return routes.find((r) => r.path === '/')?.children?.find((r) => r.path === path);
}

function renderOwnerRestrictionsRoute(roles: string[] | null) {
  sessionStorage.clear();
  if (roles) {
    const user = { id: 'u-1', loginId: 'user01', fullName: 'Người dùng', roles };
    sessionStorage.setItem('qnu_events_access_token', 'test-token');
    sessionStorage.setItem('qnu_events_user_info', JSON.stringify(user));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(user), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
  }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/owner/restrictions']}>
        <AuthProvider>
          <Routes>
            <Route
              path="/owner/restrictions"
              element={
                <RequireRole roles={['EVENT_OWNER']}>
                  <OwnerRestrictionLiftPage />
                </RequireRole>
              }
            />
            <Route path="/login" element={<div data-testid="login-page">Login</div>} />
            <Route path="/unauthorized" element={<div data-testid="unauthorized-page">403</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function renderLayoutWithRoles(roles: string[]) {
  sessionStorage.clear();
  const user = { id: 'u-1', loginId: 'user01', fullName: 'Người dùng', roles };
  sessionStorage.setItem('qnu_events_access_token', 'test-token');
  sessionStorage.setItem('qnu_events_user_info', JSON.stringify(user));
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/api/v1/me/notifications')) {
      return new Response(
        JSON.stringify({ content: [], totalElements: 0, totalPages: 0, size: 10, number: 0, unreadCount: 0 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify(user), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/events']}>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<Layout />}>
              <Route path="events" element={<div>Events</div>} />
              <Route path="owner/restrictions" element={<div>Restrictions</div>} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('/owner/restrictions authorization & navigation [QE-14]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(restrictionsApi.fetchOwnerRestrictions).mockReset();
    vi.mocked(restrictionsApi.fetchOwnerRestrictions).mockResolvedValue({
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: 20,
      number: 0,
    });
    vi.mocked(restrictionsApi.liftRestriction).mockReset();
  });

  it('is declared in the router behind an EVENT_OWNER-only guard', () => {
    const route = findLayoutChild('owner/restrictions');
    expect(route?.element?.type).toBe(RequireRole);
    expect(route?.element?.props.roles).toEqual(['EVENT_OWNER']);
    expect(route?.element?.props.children?.type).toBe(OwnerRestrictionLiftPage);
  });

  it('redirects anonymous visitors to /login without calling restriction APIs', async () => {
    renderOwnerRestrictionsRoute(null);
    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
    expect(restrictionsApi.liftRestriction).not.toHaveBeenCalled();
    expect(restrictionsApi.fetchOwnerRestrictions).not.toHaveBeenCalled();
  });

  it.each([
    ['STUDENT'],
    ['CLASS_REPRESENTATIVE'],
    ['CVHT'],
    ['SYSTEM_ADMIN'],
    ['STUDENT', 'CLASS_REPRESENTATIVE'],
  ])('redirects %s to /unauthorized without calling restriction APIs', async (...roles) => {
    renderOwnerRestrictionsRoute(roles);
    expect(await screen.findByTestId('unauthorized-page')).toBeInTheDocument();
    expect(restrictionsApi.liftRestriction).not.toHaveBeenCalled();
    expect(restrictionsApi.fetchOwnerRestrictions).not.toHaveBeenCalled();
  });

  it.each([['EVENT_OWNER'], ['EVENT_OWNER', 'STUDENT']])(
    'allows %s to access the manual restriction lift page',
    async (...roles) => {
      renderOwnerRestrictionsRoute(roles);
      expect(
        await screen.findByRole('heading', { name: 'Gỡ chế tài hạn chế đăng ký (No-show)' })
      ).toBeInTheDocument();
    }
  );

  it('shows the Gỡ chế tài no-show sidebar link to EVENT_OWNER and hides it from other roles', async () => {
    renderLayoutWithRoles(['EVENT_OWNER']);
    const link = await screen.findByRole('link', { name: 'Gỡ chế tài no-show' });
    expect(link).toHaveAttribute('href', '/owner/restrictions');
  });

  it.each([['STUDENT'], ['CLASS_REPRESENTATIVE'], ['CVHT'], ['SYSTEM_ADMIN']])(
    'hides the Gỡ chế tài no-show sidebar link from %s',
    async (role) => {
      renderLayoutWithRoles([role]);
      await screen.findByRole('button', { name: 'Thông báo' });
      expect(screen.queryByRole('link', { name: 'Gỡ chế tài no-show' })).not.toBeInTheDocument();
    }
  );
});
