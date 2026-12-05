import { render, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Layout } from '../app/Layout';
import type { UserInfo } from '../features/auth/types';

const auth = vi.hoisted(() => ({
  user: {
    id: 'user-1',
    loginId: 'sv001',
    fullName: 'Nguyễn Văn A',
    roles: ['STUDENT'],
  } as UserInfo,
}));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: auth.user,
    isLoading: false,
    logout: vi.fn(),
    logoutAll: vi.fn(),
    hasRole: (role: string) => auth.user.roles.includes(role as never),
  }),
}));

function renderLayout() {
  render(
    <MemoryRouter initialEntries={['/events']}>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route path="events" element={<div>Trang sự kiện</div>} />
          <Route path="admin/assignments" element={<div>Trang phân công</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

function setUserRoles(roles: UserInfo['roles']) {
  auth.user = { ...auth.user, roles };
}

describe('Layout navigation', () => {
  beforeEach(() => {
    setUserRoles(['STUDENT']);
  });

  it('shows the assignment link and the admin workspace title to a system admin', () => {
    setUserRoles(['SYSTEM_ADMIN']);
    renderLayout();

    const link = screen.getByRole('link', { name: 'Phân công BCS / CVHT' });
    expect(link).toHaveAttribute('href', '/admin/assignments');
    expect(screen.getByText('Không gian quản trị hệ thống')).toBeInTheDocument();
  });

  it('hides the assignment link from students', () => {
    renderLayout();

    expect(screen.queryByRole('link', { name: /Phân công BCS/ })).not.toBeInTheDocument();
    expect(screen.getByText('Không gian sinh viên')).toBeInTheDocument();
  });

  it('keeps the owner workspace title for event owners', () => {
    setUserRoles(['EVENT_OWNER']);
    renderLayout();

    expect(screen.queryByRole('link', { name: /Phân công BCS/ })).not.toBeInTheDocument();
    expect(screen.getByText('Không gian tổ chức sự kiện')).toBeInTheDocument();
  });

  it('keeps the CVHT workspace title and icon when the user is also an admin', () => {
    setUserRoles(['CVHT', 'SYSTEM_ADMIN']);
    renderLayout();

    expect(screen.getByText('Không gian cố vấn học tập')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Phân công BCS / CVHT' })).toBeInTheDocument();
    expect(document.querySelector('.lucide-graduation-cap')).toBeInTheDocument();
    expect(document.querySelector('.lucide-shield-check')).not.toBeInTheDocument();
  });
});
