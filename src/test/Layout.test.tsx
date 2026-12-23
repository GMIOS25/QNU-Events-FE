import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Layout } from '../app/Layout';
import type { UserInfo, UserRole } from '../features/auth/types';

const ACTIVE_LINK_CLASS = 'bg-[#E5F4FC]';
// Thanh bên desktop và ngăn kéo di động cùng dựng SidebarContent.
const SIDEBAR_AND_DRAWER = 2;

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
          <Route path="calendar" element={<div>Trang lịch</div>} />
          <Route path="review" element={<div>Trang duyệt minh chứng</div>} />
          <Route path="admin/assignments" element={<div>Trang phân công</div>} />
          <Route path="admin/imports" element={<div>Trang nhập dữ liệu</div>} />
          <Route path="admin/exports" element={<div>Trang xuất báo cáo</div>} />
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

  it.each<[UserRole]>([['STUDENT'], ['CLASS_REPRESENTATIVE'], ['CVHT'], ['EVENT_OWNER']])(
    '[QE-208] hides the audit-log link from %s',
    (role) => {
      setUserRoles([role]);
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
    expect(hrefs).toContain('/admin/exports');
  });

  it('[QE-63] shows the admin export link only to SYSTEM_ADMIN in sidebar and mobile navigation', () => {
    setUserRoles(['SYSTEM_ADMIN']);
    renderLayout('/admin/exports');

    const exportLink = screen.getByRole('link', { name: 'Xuất điểm danh' });
    expect(exportLink).toHaveAttribute('href', '/admin/exports');
    expect(exportLink.className).toContain(ACTIVE_LINK_CLASS);

    const mobileNav = screen.getByRole('navigation', { name: 'Điều hướng di động' });
    expect(within(mobileNav).getByRole('link', { name: 'Xuất báo cáo' })).toHaveAttribute(
      'href',
      '/admin/exports'
    );
  });

  it.each<[UserRole]>([['STUDENT'], ['CLASS_REPRESENTATIVE'], ['CVHT'], ['EVENT_OWNER']])(
    '[QE-63] hides the admin export link from %s',
    (role) => {
      setUserRoles([role]);
      renderLayout();

      expect(screen.queryByRole('link', { name: 'Xuất điểm danh' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Xuất báo cáo' })).not.toBeInTheDocument();
    }
  );

  it.each<[UserRole]>([['STUDENT'], ['EVENT_OWNER'], ['CVHT']])(
    '[QE-105] shows the calendar link to %s and marks it while the calendar is open',
    (role) => {
      setUserRoles([role]);
      renderLayout('/calendar');

      const calendarLink = screen.getByRole('link', { name: 'Lịch sự kiện' });
      expect(calendarLink).toHaveAttribute('href', '/calendar');
      const mainNav = screen.getByRole('navigation', { name: 'Điều hướng chính' });
      const activeLinks = within(mainNav)
        .getAllByRole('link')
        .filter((link) => link.className.includes(ACTIVE_LINK_CLASS));
      expect(activeLinks).toEqual([calendarLink]);
    }
  );

  it('[QE-105] shows both the events link and the calendar link to an event owner', () => {
    setUserRoles(['EVENT_OWNER']);
    renderLayout('/events');

    expect(screen.getByRole('link', { name: 'Sự kiện của tôi' })).toHaveAttribute('href', '/events');
    expect(screen.getByRole('link', { name: 'Lịch sự kiện' }).className).not.toContain(ACTIVE_LINK_CLASS);
  });

  it.each<[UserRole]>([['CLASS_REPRESENTATIVE'], ['SYSTEM_ADMIN']])(
    '[QE-105] hides the calendar link from %s because the server answers 403',
    (role) => {
      setUserRoles([role]);
      renderLayout();

      expect(screen.queryByRole('link', { name: 'Lịch sự kiện' })).not.toBeInTheDocument();
    }
  );

  it('[QE-105] reaches the calendar from the mobile drawer and leaves the bottom bar as it is', () => {
    setUserRoles(['STUDENT']);
    renderLayout('/events');

    const bottomBar = screen.getByRole('navigation', { name: 'Điều hướng di động' });
    expect(within(bottomBar).queryByRole('link', { name: 'Lịch sự kiện' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Mở menu điều hướng' }));

    expect(screen.getAllByRole('link', { name: 'Lịch sự kiện' })).toHaveLength(SIDEBAR_AND_DRAWER);
  });

  it('[QE-219] hides /events links from pure CVHT in sidebar and mobile bar while keeping calendar and appeals', () => {
    setUserRoles(['CVHT']);
    renderLayout('/calendar');

    const mainNav = screen.getByRole('navigation', { name: 'Điều hướng chính' });
    const mobileNav = screen.getByRole('navigation', { name: 'Điều hướng di động' });

    expect(within(mainNav).queryByRole('link', { name: /^Sự kiện/ })).not.toBeInTheDocument();
    expect(within(mainNav).getByRole('link', { name: 'Lịch sự kiện' })).toHaveAttribute('href', '/calendar');
    expect(within(mainNav).getByRole('link', { name: 'Khiếu nại vòng 1' })).toHaveAttribute('href', '/advisor/appeals');
    expect(within(mobileNav).queryByRole('link', { name: /^Sự kiện/ })).not.toBeInTheDocument();
    expect(within(mobileNav).getByRole('link', { name: 'Khiếu nại' })).toHaveAttribute('href', '/advisor/appeals');
  });

  it('[QE-219] hides the SỰ KIỆN group and /events links from pure CLASS_REPRESENTATIVE', () => {
    setUserRoles(['CLASS_REPRESENTATIVE']);
    renderLayout('/review');

    const mainNav = screen.getByRole('navigation', { name: 'Điều hướng chính' });
    const mobileNav = screen.getByRole('navigation', { name: 'Điều hướng di động' });

    expect(within(mainNav).queryByText('SỰ KIỆN')).not.toBeInTheDocument();
    expect(within(mainNav).queryByRole('link', { name: /^Sự kiện/ })).not.toBeInTheDocument();
    expect(within(mainNav).getByRole('link', { name: 'Duyệt minh chứng' })).toHaveAttribute('href', '/review');
    expect(within(mobileNav).queryByRole('link', { name: /^Sự kiện/ })).not.toBeInTheDocument();
    expect(within(mobileNav).getByRole('link', { name: 'Duyệt' })).toHaveAttribute('href', '/review');
  });

  it.each<[UserRole[]]>([
    [['STUDENT', 'CLASS_REPRESENTATIVE']],
    [['CVHT', 'EVENT_OWNER']],
  ])('[QE-219] keeps /events links visible for dual-role account %j', (roles) => {
    setUserRoles(roles);
    renderLayout('/events');

    const mainNav = screen.getByRole('navigation', { name: 'Điều hướng chính' });
    const mobileNav = screen.getByRole('navigation', { name: 'Điều hướng di động' });

    expect(within(mainNav).getByRole('link', { name: /^Sự kiện/ })).toHaveAttribute('href', '/events');
    expect(within(mobileNav).getByRole('link', { name: 'Sự kiện' })).toHaveAttribute('href', '/events');
  });
});
