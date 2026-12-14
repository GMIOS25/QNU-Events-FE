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

function renderLayout(initialEntry = '/events') {
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route path="events" element={<div>Trang sự kiện</div>} />
          <Route path="admin/assignments" element={<div>Trang phân công</div>} />
          <Route path="admin/imports" element={<div>Trang nhập dữ liệu</div>} />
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

  it('shows the assignment and import links and admin workspace title to a system admin', () => {
    setUserRoles(['SYSTEM_ADMIN']);
    renderLayout('/admin/imports');

    const assignmentLink = screen.getByRole('link', { name: 'Phân công BCS / CVHT' });
    expect(assignmentLink).toHaveAttribute('href', '/admin/assignments');
    const importLink = screen.getByRole('link', { name: 'Nhập dữ liệu' });
    expect(importLink).toHaveAttribute('href', '/admin/imports');
    expect(importLink.className).toContain('bg-[#E5F4FC]');
    expect(screen.getByText('Không gian quản trị hệ thống')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Sự kiện/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /QNU Events/i })).toHaveAttribute('href', '/admin/assignments');
  });

  it('hides the assignment and import links from students', () => {
    renderLayout();

    expect(screen.queryByRole('link', { name: /Phân công BCS/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Nhập dữ liệu' })).not.toBeInTheDocument();
    expect(screen.getByText('Không gian sinh viên')).toBeInTheDocument();
  });

  it('keeps the owner workspace title and hides admin links for event owners', () => {
    setUserRoles(['EVENT_OWNER']);
    renderLayout();

    expect(screen.queryByRole('link', { name: /Phân công BCS/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Nhập dữ liệu' })).not.toBeInTheDocument();
    expect(screen.getByText('Không gian tổ chức sự kiện')).toBeInTheDocument();
  });

  it('keeps the CVHT workspace title and icon while showing admin links when the user is also an admin', () => {
    setUserRoles(['CVHT', 'SYSTEM_ADMIN']);
    renderLayout();

    expect(screen.getByText('Không gian cố vấn học tập')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Phân công BCS / CVHT' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Nhập dữ liệu' })).toBeInTheDocument();
    expect(document.querySelector('.lucide-graduation-cap')).toBeInTheDocument();
    expect(document.querySelector('.lucide-shield-check')).not.toBeInTheDocument();
  });

  it('[QE-159] gives a dual CVHT + EVENT_OWNER account separate mobile links to both appeal queues', () => {
    setUserRoles(['CVHT', 'EVENT_OWNER']);
    renderLayout();

    const mobileNav = screen.getByRole('navigation', { name: 'Điều hướng di động' });
    const hrefs = Array.from(mobileNav.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/advisor/appeals');
    expect(hrefs).toContain('/owner/appeals');
    expect(mobileNav).toHaveTextContent('KN vòng 1');
    expect(mobileNav).toHaveTextContent('Phúc khảo');
  });

  it('[QE-159] shows a single appeals link for a CVHT-only account', () => {
    setUserRoles(['CVHT']);
    renderLayout();

    const mobileNav = screen.getByRole('navigation', { name: 'Điều hướng di động' });
    const hrefs = Array.from(mobileNav.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/advisor/appeals');
    expect(hrefs).not.toContain('/owner/appeals');
    expect(screen.getByRole('link', { name: /QNU Events/i })).toHaveAttribute('href', '/advisor/appeals');
  });

  it('[QE-208] shows the audit-log link only to SYSTEM_ADMIN', () => {
    setUserRoles(['SYSTEM_ADMIN']);
    renderLayout();
    expect(screen.getByRole('link', { name: 'Nhật ký kiểm toán' })).toHaveAttribute('href', '/admin/audit-logs');
  });

  it.each([['STUDENT'], ['CLASS_REPRESENTATIVE'], ['CVHT'], ['EVENT_OWNER']])(
    '[QE-208] hides the audit-log link from %s',
    (role) => {
      setUserRoles([role as never]);
      renderLayout();
      expect(screen.queryByRole('link', { name: 'Nhật ký kiểm toán' })).not.toBeInTheDocument();
    }
  );

  it('[QE-101] renders NotificationBell and SYSTEM_ADMIN mobile navigation links', () => {
    setUserRoles(['SYSTEM_ADMIN']);
    renderLayout('/admin/assignments');

    expect(screen.getByRole('button', { name: 'Thông báo' })).toBeInTheDocument();

    const mobileNav = screen.getByRole('navigation', { name: 'Điều hướng di động' });
    const hrefs = Array.from(mobileNav.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/admin/assignments');
    expect(hrefs).toContain('/admin/imports');
    expect(hrefs).toContain('/admin/audit-logs');
  });
});
