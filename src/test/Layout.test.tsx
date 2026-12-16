import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Layout } from '../app/Layout';
import type { UserInfo } from '../features/auth/types';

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
    // Tên liên kết bắt đầu bằng "Sự kiện": khớp "Sự kiện", "Sự kiện của tôi"; không khớp "Lịch sự kiện".
    // https://regex101.com/?flavor=javascript&regex=%5ES%E1%BB%B1%20ki%E1%BB%87n&flags=m&testString=S%E1%BB%B1%20ki%E1%BB%87n%0AS%E1%BB%B1%20ki%E1%BB%87n%20c%E1%BB%A7a%20t%C3%B4i%0AL%E1%BB%8Bch%20s%E1%BB%B1%20ki%E1%BB%87n
    expect(screen.queryByRole('link', { name: /^Sự kiện/ })).not.toBeInTheDocument();
    // Chứa "QNU Events" không phân biệt hoa thường: khớp "QNU Events Quản lý sự kiện & điểm danh", "qnu events"; không khớp "QNU Sự kiện".
    // https://regex101.com/?flavor=javascript&regex=QNU%20Events&flags=i&testString=QNU%20Events%20Qu%E1%BA%A3n%20l%C3%BD%20s%E1%BB%B1%20ki%E1%BB%87n%20%26%20%C4%91i%E1%BB%83m%20danh%0Aqnu%20events%0AQNU%20S%E1%BB%B1%20ki%E1%BB%87n
    expect(screen.getByRole('link', { name: /QNU Events/i })).toHaveAttribute('href', '/admin/assignments');
  });

  it('hides the assignment and import links from students', () => {
    renderLayout();

    // Chứa "Phân công BCS": khớp "Phân công BCS / CVHT"; không khớp "Nhập dữ liệu".
    // https://regex101.com/?flavor=javascript&regex=Ph%C3%A2n%20c%C3%B4ng%20BCS&flags=&testString=Ph%C3%A2n%20c%C3%B4ng%20BCS%20%2F%20CVHT%0ANh%E1%BA%ADp%20d%E1%BB%AF%20li%E1%BB%87u
    expect(screen.queryByRole('link', { name: /Phân công BCS/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Nhập dữ liệu' })).not.toBeInTheDocument();
    expect(screen.getByText('Không gian sinh viên')).toBeInTheDocument();
  });

  it('keeps the owner workspace title and hides admin links for event owners', () => {
    setUserRoles(['EVENT_OWNER']);
    renderLayout();

    // Chứa "Phân công BCS": khớp "Phân công BCS / CVHT"; không khớp "Nhập dữ liệu".
    // https://regex101.com/?flavor=javascript&regex=Ph%C3%A2n%20c%C3%B4ng%20BCS&flags=&testString=Ph%C3%A2n%20c%C3%B4ng%20BCS%20%2F%20CVHT%0ANh%E1%BA%ADp%20d%E1%BB%AF%20li%E1%BB%87u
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

  it.each<[UserInfo['roles'], string]>([
    [['CLASS_REPRESENTATIVE'], 'Không gian ban cán sự'],
    [['STUDENT', 'CLASS_REPRESENTATIVE'], 'Không gian ban cán sự'],
    [['CLASS_REPRESENTATIVE', 'SYSTEM_ADMIN'], 'Không gian ban cán sự'],
    [['STUDENT', 'EVENT_OWNER'], 'Không gian tổ chức sự kiện'],
  ])('names the workspace of an account with roles %s "%s"', (roles, title) => {
    setUserRoles(roles);
    renderLayout();

    expect(screen.getByText(title)).toBeInTheDocument();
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
    // Chứa "QNU Events" không phân biệt hoa thường: khớp "QNU Events Quản lý sự kiện & điểm danh", "qnu events"; không khớp "QNU Sự kiện".
    // https://regex101.com/?flavor=javascript&regex=QNU%20Events&flags=i&testString=QNU%20Events%20Qu%E1%BA%A3n%20l%C3%BD%20s%E1%BB%B1%20ki%E1%BB%87n%20%26%20%C4%91i%E1%BB%83m%20danh%0Aqnu%20events%0AQNU%20S%E1%BB%B1%20ki%E1%BB%87n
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

  it.each([['STUDENT'], ['EVENT_OWNER'], ['CVHT']])(
    '[QE-105] shows the calendar link to %s and marks it while the calendar is open',
    (role) => {
      setUserRoles([role as never]);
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

  it.each([['CLASS_REPRESENTATIVE'], ['SYSTEM_ADMIN']])(
    '[QE-105] hides the calendar link from %s because the server answers 403',
    (role) => {
      setUserRoles([role as never]);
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
});
