import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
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

// Ngăn kéo di động chỉ được dựng sau khi bấm "Mở menu điều hướng".
const SIDEBAR_ONLY = 1;
const SIDEBAR_AND_OPEN_DRAWER = 2;

function renderLayout(): void {
  render(
    <MemoryRouter initialEntries={['/events']}>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route path="events" element={<div>Trang sự kiện</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe('Layout: mục Đổi mật khẩu [QE-73]', () => {
  it('offers the change password page in the sidebar', () => {
    renderLayout();

    const links = screen.getAllByRole('link', { name: 'Đổi mật khẩu' });

    expect(links).toHaveLength(SIDEBAR_ONLY);
    links.forEach((link) => expect(link).toHaveAttribute('href', '/change-password'));
  });

  it('also offers it in the drawer that opens from the mobile menu button', () => {
    renderLayout();

    fireEvent.click(screen.getByRole('button', { name: 'Mở menu điều hướng' }));

    const links = screen.getAllByRole('link', { name: 'Đổi mật khẩu' });

    expect(links).toHaveLength(SIDEBAR_AND_OPEN_DRAWER);
    links.forEach((link) => expect(link).toHaveAttribute('href', '/change-password'));
  });
});
