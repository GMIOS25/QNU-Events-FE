import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from '../app/router';
import { AuthProvider, RequireRole } from '../features/auth/AuthContext';

interface RouteNode {
  path?: string;
  element?: ReactElement<{ roles?: string[]; children?: ReactElement }>;
  children?: RouteNode[];
}

function findLayoutChild(path: string): RouteNode | undefined {
  const routes = router.routes as unknown as RouteNode[];
  const layout = routes.find((route) => route.path === '/');
  return layout?.children?.find((route) => route.path === path);
}

const userOf = (roles: string[]) => ({ id: 'user-1', loginId: 'u1', fullName: 'Người thử', roles });

function openRouteAs(routePath: 'events' | 'events/:id', initialEntry: string, roles: string[]) {
  const userInfo = userOf(roles);
  sessionStorage.clear();
  sessionStorage.setItem('qnu_events_access_token', 'test-token');
  sessionStorage.setItem('qnu_events_user_info', JSON.stringify(userInfo));
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    const body = url.includes('/auth/me')
      ? userInfo
      : { content: [], totalElements: 0, totalPages: 0, size: 20, number: 0 };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  const targetRoute = findLayoutChild(routePath);
  const guardRoles = targetRoute?.element?.props.roles ?? [];
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AuthProvider>
          <Routes>
            <Route
              path={routePath === 'events' ? '/events' : '/events/:id'}
              element={
                <RequireRole roles={guardRoles as never}>
                  <div data-testid="allowed-page">Allowed</div>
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

describe('events routes [QE-219 / A-QE214-01]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it.each(['events', 'events/:id'] as const)(
    'restricts /%s to STUDENT and EVENT_OWNER matching BE A-QE214-01',
    (routePath) => {
      const route = findLayoutChild(routePath);

      expect(route?.element?.type).toBe(RequireRole);
      expect(route?.element?.props.roles).toEqual(['STUDENT', 'EVENT_OWNER']);
    }
  );

  it.each([
    ['events', '/events', ['CLASS_REPRESENTATIVE']],
    ['events', '/events', ['CVHT']],
    ['events', '/events', ['SYSTEM_ADMIN']],
    ['events/:id', '/events/evt-1', ['CLASS_REPRESENTATIVE']],
    ['events/:id', '/events/evt-1', ['CVHT']],
  ] as const)(
    'redirects %s (%s) for role %j to /unauthorized',
    async (routePath, entry, roles) => {
      openRouteAs(routePath, entry, [...roles]);

      expect(await screen.findByTestId('unauthorized-page')).toBeInTheDocument();
    }
  );

  it.each([
    ['events', '/events', ['STUDENT']],
    ['events', '/events', ['EVENT_OWNER']],
    ['events', '/events', ['STUDENT', 'CLASS_REPRESENTATIVE']],
    ['events/:id', '/events/evt-1', ['CVHT', 'EVENT_OWNER']],
  ] as const)(
    'allows %s (%s) for role %j',
    async (routePath, entry, roles) => {
      openRouteAs(routePath, entry, [...roles]);

      expect(await screen.findByTestId('allowed-page')).toBeInTheDocument();
    }
  );
});
