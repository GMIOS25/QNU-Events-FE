import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from '../app/router';
import { AuthProvider, RequireRole } from '../features/auth/AuthContext';
import { CalendarPage } from '../features/events/CalendarPage';

const HTTP_OK = 200;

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

function openCalendarAs(roles: string[]) {
  const userInfo = userOf(roles);
  sessionStorage.clear();
  sessionStorage.setItem('qnu_events_access_token', 'test-token');
  sessionStorage.setItem('qnu_events_user_info', JSON.stringify(userInfo));
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    const body = url.includes('/auth/me') ? userInfo : [];
    return new Response(JSON.stringify(body), {
      status: HTTP_OK,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  const calendarRoute = findLayoutChild('calendar');
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/calendar']}>
        <AuthProvider>
          <Routes>
            <Route path="/calendar" element={calendarRoute?.element} />
            <Route path="/login" element={<div data-testid="login-page">Login</div>} />
            <Route path="/unauthorized" element={<div data-testid="unauthorized-page">403</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('calendar route [QE-105]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('renders the calendar page at /calendar for exactly the roles the server answers', () => {
    const route = findLayoutChild('calendar');

    expect(route?.element?.type).toBe(RequireRole);
    expect(route?.element?.props.roles).toEqual(['STUDENT', 'CVHT', 'EVENT_OWNER']);
    expect(route?.element?.props.children?.type).toBe(CalendarPage);
  });

  it.each([['STUDENT'], ['CVHT'], ['EVENT_OWNER'], ['STUDENT', 'CLASS_REPRESENTATIVE']].map((roles) => [roles]))(
    'opens the calendar for %s',
    async (roles) => {
      openCalendarAs(roles);

      expect(await screen.findByRole('heading', { level: 1, name: 'Lịch sự kiện' })).toBeInTheDocument();
    }
  );

  it.each([['CLASS_REPRESENTATIVE'], ['SYSTEM_ADMIN']].map((roles) => [roles]))(
    'sends an account that is only %s to the unauthorized page, as the server would answer 403',
    async (roles) => {
      openCalendarAs(roles);

      expect(await screen.findByTestId('unauthorized-page')).toBeInTheDocument();
    }
  );
});
