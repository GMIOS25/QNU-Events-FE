import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { router } from '../app/router';
import { Layout } from '../app/Layout';
import { RequireRole } from '../features/auth/AuthContext';
import { AdminUsersPage } from '../features/admin/AdminUsersPage';
import type { UserInfo, UserRole } from '../features/auth/types';

const auth = vi.hoisted(() => ({ roles: ['STUDENT'] as UserRole[] }));

vi.mock('../features/auth/AuthContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/auth/AuthContext')>();
  const user: UserInfo = { id: 'user-1', loginId: 'sysadmin', fullName: 'Quản trị viên', roles: [] };
  return {
    ...actual,
    useAuth: () => ({
      user: { ...user, roles: auth.roles },
      isLoading: false,
      logout: vi.fn(),
      logoutAll: vi.fn(),
      hasRole: (role: UserRole) => auth.roles.includes(role),
    }),
  };
});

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

function renderLayout(initialEntry: string): void {
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route path="events" element={<div>Trang sự kiện</div>} />
          <Route path="admin/users" element={<div>Trang tài khoản</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe('/admin/users: route và mục menu [QE-35]', () => {
  beforeEach(() => {
    auth.roles = ['STUDENT'];
  });

  it('renders the account page behind a SYSTEM_ADMIN role guard', () => {
    const route = findLayoutChild('admin/users');

    expect(route?.element?.type).toBe(RequireRole);
    expect(route?.element?.props.roles).toEqual(['SYSTEM_ADMIN']);
    expect(route?.element?.props.children?.type).toBe(AdminUsersPage);
  });

  it('gives a system admin the menu link, marked active on that page', () => {
    auth.roles = ['SYSTEM_ADMIN'];

    renderLayout('/admin/users');

    const link = screen.getByRole('link', { name: 'Tài khoản & quyền' });
    expect(link).toHaveAttribute('href', '/admin/users');
    expect(link.className).toContain('bg-[#E5F4FC]');
    const mobileNav = screen.getByRole('navigation', { name: 'Điều hướng di động' });
    expect(within(mobileNav).getByRole('link', { name: 'Tài khoản' })).toHaveAttribute(
      'href',
      '/admin/users'
    );
  });

  it('hides the menu link from roles other than system admin', () => {
    auth.roles = ['EVENT_OWNER', 'CVHT'];

    renderLayout('/events');

    expect(screen.queryByRole('link', { name: 'Tài khoản & quyền' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Tài khoản' })).not.toBeInTheDocument();
  });
});
