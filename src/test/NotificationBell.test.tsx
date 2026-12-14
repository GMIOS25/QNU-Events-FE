import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NotificationBell } from '../features/notifications/NotificationBell';
import * as notificationsApi from '../api/notifications';
import type { UserInfo } from '../features/auth/types';

const authState = vi.hoisted(() => ({
  user: {
    id: 'user-1',
    loginId: 'sv001',
    fullName: 'Sinh viên A',
    roles: ['STUDENT'],
  } as UserInfo | null,
  token: 'test-token' as string | null,
}));

vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: authState.user,
    token: authState.token,
  }),
}));

describe('NotificationBell (QE-101)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    authState.user = {
      id: 'user-1',
      loginId: 'sv001',
      fullName: 'Sinh viên A',
      roles: ['STUDENT'],
    };
    authState.token = 'test-token';
  });

  it('hiển thị huy hiệu số thông báo chưa đọc và đánh dấu từng mục / tất cả đã đọc', async () => {
    const fetchSpy = vi
      .spyOn(notificationsApi, 'fetchMyNotifications')
      .mockResolvedValue({
        content: [
          {
            id: 'notif-1',
            type: 'APPEAL_DECIDED',
            title: 'Khiếu nại đã được duyệt',
            body: 'Khiếu nại vòng 1 của bạn đã được chấp nhận.',
            readAt: null,
            createdAt: '2026-12-14T05:00:00Z',
          },
          {
            id: 'notif-2',
            type: 'EVENT_CANCELLED',
            title: 'Sự kiện đã hủy',
            body: 'Hội thảo A bị hoãn lịch.',
            readAt: '2026-12-14T04:00:00Z',
            createdAt: '2026-12-14T03:00:00Z',
          },
        ],
        totalElements: 2,
        totalPages: 1,
        size: 10,
        number: 0,
        unreadCount: 1,
      });

    const markOneSpy = vi
      .spyOn(notificationsApi, 'markNotificationRead')
      .mockResolvedValue({
        id: 'notif-1',
        type: 'APPEAL_DECIDED',
        title: 'Khiếu nại đã được duyệt',
        body: 'Khiếu nại vòng 1 của bạn đã được chấp nhận.',
        readAt: '2026-12-14T05:05:00Z',
        createdAt: '2026-12-14T05:00:00Z',
      });

    render(<NotificationBell />);

    await waitFor(() => {
      expect(screen.getByTestId('notification-unread-badge')).toHaveTextContent('1');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Thông báo' }));

    expect(screen.getByRole('dialog', { name: 'Danh sách thông báo' })).toBeInTheDocument();
    expect(screen.getByText('Khiếu nại đã được duyệt')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Khiếu nại đã được duyệt'));

    await waitFor(() => {
      expect(markOneSpy).toHaveBeenCalledWith('notif-1');
    });
    expect(screen.queryByTestId('notification-unread-badge')).not.toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalled();
  });

  it('cho phép đánh dấu tất cả đã đọc và không tự động gọi API khi thiếu token', async () => {
    authState.token = null;
    const fetchSpy = vi.spyOn(notificationsApi, 'fetchMyNotifications');

    const { rerender } = render(<NotificationBell />);
    expect(fetchSpy).not.toHaveBeenCalled();

    authState.token = 'restored-token';
    fetchSpy.mockResolvedValue({
      content: [
        {
          id: 'notif-10',
          type: 'EVENT_CANCELLED',
          title: 'Thông báo mới',
          body: 'Nội dung mới.',
          readAt: null,
          createdAt: '2026-12-14T05:10:00Z',
        },
      ],
      totalElements: 1,
      totalPages: 1,
      size: 10,
      number: 0,
      unreadCount: 3,
    });
    const markAllSpy = vi
      .spyOn(notificationsApi, 'markAllNotificationsRead')
      .mockResolvedValue({ updatedCount: 3 });

    rerender(<NotificationBell />);

    await waitFor(() => {
      expect(screen.getByTestId('notification-unread-badge')).toHaveTextContent('3');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Thông báo' }));
    fireEvent.click(screen.getByRole('button', { name: /Đánh dấu tất cả đã đọc/i }));

    await waitFor(() => {
      expect(markAllSpy).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByTestId('notification-unread-badge')).not.toBeInTheDocument();
  });
});
