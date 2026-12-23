import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from '../app/router';
import { AuthProvider, RequireRole } from '../features/auth/AuthContext';
import { AuditLogPage } from '../features/audit/AuditLogPage';
import * as auditApi from '../api/audit';

vi.mock('../api/audit', () => ({
  searchAuditLogs: vi.fn(),
  fetchAuditActions: vi.fn(),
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

function renderAuditRoute(roles: string[] | null) {
  sessionStorage.clear();
  if (roles) {
    const user = { id: 'u-1', loginId: 'user01', fullName: 'Người dùng', roles };
    sessionStorage.setItem('qnu_events_access_token', 'test-token');
    sessionStorage.setItem('qnu_events_user_info', JSON.stringify(user));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(user), { status: 200, headers: { 'Content-Type': 'application/json' } })
    );
  }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/admin/audit-logs']}>
        <AuthProvider>
          <Routes>
            <Route
              path="/admin/audit-logs"
              element={
                <RequireRole roles={['SYSTEM_ADMIN']}>
                  <AuditLogPage />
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

describe('/admin/audit-logs negative authz [QE-208]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(auditApi.searchAuditLogs).mockReset().mockResolvedValue({
      content: [],
      totalElements: 0,
      totalPages: 0,
      size: 20,
      number: 0,
    });
    vi.mocked(auditApi.fetchAuditActions).mockReset().mockResolvedValue([]);
  });

  it('is declared in the router behind a SYSTEM_ADMIN-only guard', () => {
    const route = findLayoutChild('admin/audit-logs');
    expect(route?.element?.type).toBe(RequireRole);
    expect(route?.element?.props.roles).toEqual(['SYSTEM_ADMIN']);
    expect(route?.element?.props.children?.type).toBe(AuditLogPage);
  });

  it('redirects anonymous visitors to /login without calling the audit API', async () => {
    renderAuditRoute(null);
    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
    expect(auditApi.searchAuditLogs).not.toHaveBeenCalled();
    expect(auditApi.fetchAuditActions).not.toHaveBeenCalled();
  });

  it.each([['STUDENT'], ['CLASS_REPRESENTATIVE'], ['CVHT'], ['EVENT_OWNER'], ['STUDENT', 'CLASS_REPRESENTATIVE']])(
    'redirects %s to /unauthorized without calling the audit API',
    async (...roles) => {
      renderAuditRoute(roles);
      expect(await screen.findByTestId('unauthorized-page')).toBeInTheDocument();
      expect(auditApi.searchAuditLogs).not.toHaveBeenCalled();
      expect(auditApi.fetchAuditActions).not.toHaveBeenCalled();
    }
  );

  it('lets SYSTEM_ADMIN in (also when combined with another role)', async () => {
    renderAuditRoute(['CVHT', 'SYSTEM_ADMIN']);
    expect(await screen.findByRole('heading', { name: 'Nhật ký kiểm toán' })).toBeInTheDocument();
    expect(auditApi.searchAuditLogs).toHaveBeenCalledWith({ page: 0, size: 20 });
  });
});
