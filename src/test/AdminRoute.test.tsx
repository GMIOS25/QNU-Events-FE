import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from '../app/router';
import { AuthProvider, RequireRole } from '../features/auth/AuthContext';
import { ClassAssignmentsPage } from '../features/admin/ClassAssignmentsPage';
import { AdminImporterPage } from '../features/importer/AdminImporterPage';
import { AdminExportPage } from '../features/events/AdminExportPage';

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

function renderProtectedAdminRoute(
  initialEntry: '/admin/imports' | '/admin/exports',
  userInfo: {
    id: string;
    loginId: string;
    fullName: string;
    roles: string[];
  } | null
) {
  sessionStorage.clear();
  if (userInfo) {
    sessionStorage.setItem('qnu_events_access_token', 'test-token');
    sessionStorage.setItem('qnu_events_user_info', JSON.stringify(userInfo));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(userInfo), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
  }

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AuthProvider>
          <Routes>
            <Route
              path="/admin/imports"
              element={
                <RequireRole roles={['SYSTEM_ADMIN']}>
                  <div data-testid="admin-imports-content">Admin Imports</div>
                </RequireRole>
              }
            />
            <Route
              path="/admin/exports"
              element={
                <RequireRole roles={['SYSTEM_ADMIN']}>
                  <div data-testid="admin-exports-content">Admin Exports</div>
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

describe('admin routes & RBAC guards', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('renders the assignments page behind a SYSTEM_ADMIN role guard', () => {
    const route = findLayoutChild('admin/assignments');

    expect(route?.element?.type).toBe(RequireRole);
    expect(route?.element?.props.roles).toEqual(['SYSTEM_ADMIN']);
    expect(route?.element?.props.children?.type).toBe(ClassAssignmentsPage);
  });

  it('renders the admin importer page at /admin/imports behind a SYSTEM_ADMIN role guard', () => {
    const route = findLayoutChild('admin/imports');

    expect(route?.element?.type).toBe(RequireRole);
    expect(route?.element?.props.roles).toEqual(['SYSTEM_ADMIN']);
    expect(route?.element?.props.children?.type).toBe(AdminImporterPage);
  });

  it('renders the admin export page at /admin/exports behind a SYSTEM_ADMIN role guard', () => {
    const route = findLayoutChild('admin/exports');

    expect(route?.element?.type).toBe(RequireRole);
    expect(route?.element?.props.roles).toEqual(['SYSTEM_ADMIN']);
    expect(route?.element?.props.children?.type).toBe(AdminExportPage);
  });

  it('keeps the unauthorized page reachable inside the layout', () => {
    expect(findLayoutChild('unauthorized')).toBeDefined();
  });

  it('redirects unauthenticated visitors on /admin/imports to /login', async () => {
    renderProtectedAdminRoute('/admin/imports', null);
    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
  });

  it('redirects unauthenticated visitors on /admin/exports to /login', async () => {
    renderProtectedAdminRoute('/admin/exports', null);
    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
  });

  it('redirects non-SYSTEM_ADMIN roles on /admin/imports to /unauthorized', async () => {
    renderProtectedAdminRoute('/admin/imports', {
      id: 'owner-1',
      loginId: 'owner01',
      fullName: 'Event Owner',
      roles: ['EVENT_OWNER'],
    });
    expect(await screen.findByTestId('unauthorized-page')).toBeInTheDocument();
  });

  it.each([['STUDENT'], ['CLASS_REPRESENTATIVE'], ['CVHT'], ['EVENT_OWNER']])(
    'redirects %s on /admin/exports to /unauthorized',
    async (role) => {
      renderProtectedAdminRoute('/admin/exports', {
        id: 'user-1',
        loginId: 'user01',
        fullName: 'Non Admin',
        roles: [role],
      });
      expect(await screen.findByTestId('unauthorized-page')).toBeInTheDocument();
    }
  );

  it('allows SYSTEM_ADMIN to access /admin/imports', async () => {
    renderProtectedAdminRoute('/admin/imports', {
      id: 'admin-1',
      loginId: 'sysadmin',
      fullName: 'System Admin',
      roles: ['SYSTEM_ADMIN'],
    });
    expect(await screen.findByTestId('admin-imports-content')).toBeInTheDocument();
  });

  it('allows SYSTEM_ADMIN to access /admin/exports', async () => {
    renderProtectedAdminRoute('/admin/exports', {
      id: 'admin-1',
      loginId: 'sysadmin',
      fullName: 'System Admin',
      roles: ['SYSTEM_ADMIN'],
    });
    expect(await screen.findByTestId('admin-exports-content')).toBeInTheDocument();
  });
});
